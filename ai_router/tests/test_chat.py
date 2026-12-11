import json
import os
import tempfile
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient

from ai_router.adapters import CloudDeepSeekAdapter, LocalQwenAdapter
from ai_router.main import create_app
from ai_router.review import ReviewQueue
from ai_router.routing import is_sensitive


class ChatTests(unittest.TestCase):
    def setUp(self):
        # 隔离开发机的默认配置和密钥，所有请求均使用模拟适配器。
        clean = {key: value for key, value in os.environ.items() if not key.startswith("AI_ROUTER_")}
        env = patch.dict(os.environ, clean, clear=True)
        env.start()
        self.addCleanup(env.stop)
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.path = Path(folder.name) / "test.json"
        self.path.write_text("{}", encoding="utf-8")

    def client(self, **kwargs):
        return TestClient(create_app(self.path, **kwargs))

    def test_sensitive_patterns(self):
        for text in ("１８８－００００－０００１", "11010119900101001X", "内\u200b部资料", "API key"):
            with self.subTest(text=text):
                self.assertTrue(is_sensitive(text))
        self.assertFalse(is_sensitive("请起草公开的培训提纲，编号 20261211"))

    def test_cloud_override_cannot_export_sensitive_inputs(self):
        self.path.write_text('{"use_adapter":"cloud","workflow_version":"v2_experimental"}', encoding="utf-8")
        with self.client() as client, patch.object(CloudDeepSeekAdapter, "generate") as cloud:
            for body in ({"text": "分析内部资料"}, {"text": "分析客户名单", "restricted": True}):
                result = client.post("/chat", json=body).json()
                self.assertTrue(result["sensitive_intercepted"])
                self.assertEqual(result["model"], "qwen-local")
            cloud.assert_not_called()

    def test_default_cloud_and_task_specific_hot_reload(self):
        with self.client() as client:
            public = {"text": "列出产品发布检查项", "task_type": "quick"}
            self.assertEqual(client.post("/chat", json=public).json()["model"], "deepseek-chat")
            self.path.write_text('{"task_routes":{"quick":"local"}}', encoding="utf-8")
            self.assertEqual(client.post("/chat", json=public).json()["model"], "qwen-local")
            self.path.write_text('{"use_adapter":"bad"}', encoding="utf-8")
            self.assertEqual(client.post("/chat", json=public).json()["model"], "qwen-local")
            self.path.write_text('{"use_adapter":"cloud"}', encoding="utf-8")
            self.assertEqual(client.post("/chat", json=public).json()["model"], "deepseek-chat")

    def test_yaml_and_environment_configuration(self):
        path = self.path.with_suffix(".yaml")
        path.write_text("use_adapter: cloud\n", encoding="utf-8")
        config = {
            "AI_ROUTER_USE_ADAPTER": "local",
            "AI_ROUTER_LOCAL_MODEL": "qwen-test",
            "AI_ROUTER_LOCAL_TEMPERATURE": "0.65",
            "AI_ROUTER_LOCAL_API_KEY": "fake-test-key",
            "AI_ROUTER_LOCAL_BASE_URL": "http://127.0.0.1:9000/v1/",
        }
        from ai_router.config import ConfigManager
        with patch.dict(os.environ, config), TestClient(create_app(path)) as client:
            settings = ConfigManager(path).snapshot().models.local
            self.assertEqual(settings.temperature, 0.65)
            self.assertEqual(settings.base_url, "http://127.0.0.1:9000/v1")
            self.assertEqual(settings.api_key.get_secret_value(), "fake-test-key")
            self.assertNotIn("fake-test-key", repr(settings))
            self.assertEqual(client.post("/chat", json={"text": "公开介绍"}).json()["model"], "qwen-test")

    def test_cloud_failure_falls_back_to_stable_local(self):
        self.path.write_text('{"workflow_version":"v2_experimental"}', encoding="utf-8")
        with self.client() as client, patch.object(CloudDeepSeekAdapter, "generate", side_effect=TimeoutError):
            result = client.post("/chat", json={"text": "公开信息摘要"})
            self.assertEqual(result.status_code, 200)
            self.assertEqual(result.json()["model"], "qwen-local")
            self.assertEqual(result.json()["workflow_version"], "v1_stable")
            self.assertTrue(result.json()["fallback_used"])
            self.assertFalse(result.json()["needs_human_review"])

    def test_sensitive_local_failure_enters_review_once_without_cloud(self):
        self.path.write_text('{"workflow_version":"v2_experimental"}', encoding="utf-8")
        with (
            self.client() as client,
            patch.object(LocalQwenAdapter, "generate", side_effect=TimeoutError) as local,
            patch.object(CloudDeepSeekAdapter, "generate") as cloud,
        ):
            result = client.post("/chat", json={"text": "公司内部合成示例"}).json()
            self.assertTrue(result["needs_human_review"])
            self.assertTrue(result["sensitive_intercepted"])
            self.assertIsNone(result["model"])
            self.assertEqual(result["confidence"], 0)
            self.assertEqual(local.call_count, 2)
            items = client.app.state.review_queue.pending()
            self.assertEqual([item.id for item in items], [result["review_id"]])
            cloud.assert_not_called()

    def test_low_confidence_queue_full_and_complete(self):
        queue = ReviewQueue(capacity=1)
        with self.client(review_queue=queue) as client:
            body = {"text": "现有材料无法判断"}
            first = client.post("/chat", json=body).json()
            self.assertTrue(first["needs_human_review"])
            self.assertLess(first["confidence"], 70)
            self.assertIsNotNone(first["review_id"])
            full = client.post("/chat", json=body).json()
            self.assertTrue(full["needs_human_review"])
            self.assertIsNone(full["review_id"])
            self.assertTrue(queue.complete(first["review_id"]))
            self.assertIsNotNone(client.post("/chat", json=body).json()["review_id"])

    def test_concurrent_queue_submissions_respect_capacity(self):
        queue = ReviewQueue(capacity=4)
        with ThreadPoolExecutor(max_workers=8) as executor:
            results = list(executor.map(
                lambda index: queue.enqueue(str(index), "", None, 0, True),
                range(32),
            ))
        self.assertEqual(len({item for item in results if item is not None}), 4)
        self.assertEqual(len(queue.pending()), 4)

    def test_bad_request_does_not_echo_input(self):
        with self.client() as client:
            response = client.post("/chat", content=json.dumps({"text": ["机密测试原文"]}, ensure_ascii=False),
                                   headers={"Content-Type": "application/json"})
            self.assertEqual(response.status_code, 422)
            self.assertNotIn("机密测试原文", response.text)
