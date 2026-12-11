"""按路由生成、稳定回退、置信度判定和人工交接。"""

from __future__ import annotations

import logging
from collections.abc import Callable
from dataclasses import dataclass
from functools import wraps
from time import perf_counter

from .adapters import LLMFactory
from .config import AdapterKind, ConfigManager, Settings, TaskKind, WorkflowVersion
from .review import ReviewQueue, assess_confidence
from .routing import Router

logger = logging.getLogger(__name__)
STABLE_VERSION: WorkflowVersion = "v1_stable"
REVIEW_THRESHOLD = 70


@dataclass(frozen=True)
class Generation:
    text: str
    model: str | None
    workflow_version: WorkflowVersion
    fallback_used: bool = False


@dataclass(frozen=True)
class ChatResult:
    text: str
    model: str | None
    sensitive_intercepted: bool
    confidence: int
    needs_human_review: bool
    review_id: str | None
    workflow_version: WorkflowVersion
    fallback_used: bool
    elapsed_ms: float


Generate = Callable[["AgentWorkflow", str, AdapterKind, Settings, WorkflowVersion], Generation]


def stable_fallback(generate: Generate) -> Generate:
    """只重试生成步骤，确保常规请求与回退请求都遵守数据边界。"""
    @wraps(generate)
    def wrapped(
        self: AgentWorkflow, text: str, adapter: AdapterKind, settings: Settings,
        version: WorkflowVersion,
    ) -> Generation:
        try:
            return generate(self, text, adapter, settings, version)
        except Exception as error:
            # 供应商异常可能带完整请求，不写入异常正文或堆栈。
            logger.warning("生成失败 adapter=%s version=%s error=%s",
                           adapter, version, type(error).__name__)
        # 云端故障只回退到本地。实验本地逻辑失败时最多再试一次稳定本地。
        if adapter != "local" or version != STABLE_VERSION:
            try:
                stable = generate(self, text, "local", settings, STABLE_VERSION)
                return Generation(stable.text, stable.model, STABLE_VERSION, fallback_used=True)
            except Exception as error:
                logger.warning("稳定本地生成失败 error=%s", type(error).__name__)
        # 用空候选答案进入统一的人工复核，最终话术由工作流生成。
        return Generation("", None, STABLE_VERSION, fallback_used=True)
    return wrapped


class AgentWorkflow:
    def __init__(
        self,
        config: ConfigManager,
        review_queue: ReviewQueue,
        *,
        router: Router | None = None,
        factory: LLMFactory | None = None,
    ):
        self.config = config
        self.review_queue = review_queue
        self.router = router if router is not None else Router()
        self.factory = factory if factory is not None else LLMFactory()

    @stable_fallback
    def _generate(
        self, text: str, adapter: AdapterKind, settings: Settings, version: WorkflowVersion
    ) -> Generation:
        llm = self.factory.create(adapter, settings.models)
        prompt = text
        if version == "v2_experimental":
            prompt = (
                "请按已知事实回答。信息不足时指出缺少的材料。"
                "按结论、依据和下一步组织回答。\n\n" + text
            )
        answer = llm.generate(prompt)
        if not isinstance(answer, str):
            raise TypeError("适配器须返回字符串")
        return Generation(answer.strip(), llm.settings.model, version)

    def run(
        self, text: str, *, task: TaskKind = "general", restricted: bool = False
    ) -> ChatResult:
        started = perf_counter()
        settings = self.config.snapshot()
        decision = self.router.route(text, settings, task=task, restricted=restricted)
        result = self._generate(text, decision.adapter, settings, settings.workflow_version)
        confidence = assess_confidence(result.text)
        needs_review = confidence < REVIEW_THRESHOLD
        review_id = None
        final_text = result.text

        if needs_review:
            review_id = self.review_queue.enqueue(
                text, result.text, result.model, confidence, decision.sensitive
            )
            if review_id:
                final_text = "暂时无法给出可靠答复，已加入人工复核队列。"
            else:
                final_text = "暂时无法给出可靠答复，且人工复核队列已满。请稍后重试。"

        return ChatResult(
            text=final_text,
            model=result.model,
            sensitive_intercepted=decision.sensitive,
            confidence=confidence,
            needs_human_review=needs_review,
            review_id=review_id,
            workflow_version=result.workflow_version,
            fallback_used=result.fallback_used,
            elapsed_ms=round((perf_counter() - started) * 1000, 3),
        )
