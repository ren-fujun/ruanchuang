"""配置校验、环境变量覆盖和按请求热重载。"""

import json
import logging
import os
from pathlib import Path
from threading import Lock
from typing import Literal
from urllib.parse import urlsplit

import yaml
from pydantic import BaseModel, ConfigDict, Field, SecretStr, field_validator

logger = logging.getLogger(__name__)
AdapterKind = Literal["local", "cloud"]
WorkflowVersion = Literal["v1_stable", "v2_experimental"]
TaskKind = Literal["general", "quick", "analysis"]

# 作为应用默认值。已生效配置由 ConfigManager 以完整快照发布。
SYSTEM_CONFIG = {"use_adapter": "auto", "workflow_version": "v1_stable"}
DEFAULT_CONFIG_PATH = Path(__file__).with_name("config.yaml")
MAX_CONFIG_BYTES = 64 * 1024


class ConfigModel(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid", hide_input_in_errors=True)


class ModelSettings(ConfigModel):
    model: str = Field(min_length=1, max_length=100)
    base_url: str
    temperature: float = Field(ge=0, le=2, allow_inf_nan=False)
    timeout_seconds: float = Field(default=10, gt=0, le=120, allow_inf_nan=False)
    api_key: SecretStr | None = None

    @field_validator("base_url")
    @classmethod
    def check_url(cls, value: str) -> str:
        url = urlsplit(value)
        if url.scheme not in ("http", "https") or not url.hostname:
            raise ValueError("模型地址须为 HTTP 或 HTTPS URL")
        if url.username is not None or url.password is not None or url.query or url.fragment:
            raise ValueError("模型地址应只包含主机、端口及路径")
        if url.port == 0:
            raise ValueError("模型端口必须大于零")
        return value.rstrip("/")


class Models(ConfigModel):
    local: ModelSettings = ModelSettings(
        model="qwen-local", base_url="http://127.0.0.1:11434/v1", temperature=0.2
    )
    cloud: ModelSettings = ModelSettings(
        model="deepseek-chat", base_url="https://api.deepseek.com/v1",
        temperature=0.3, timeout_seconds=15
    )


class TaskRoutes(ConfigModel):
    general: AdapterKind = "cloud"
    quick: AdapterKind = "cloud"
    analysis: AdapterKind = "cloud"


class Settings(ConfigModel):
    use_adapter: Literal["local", "cloud", "auto"] = SYSTEM_CONFIG["use_adapter"]
    workflow_version: WorkflowVersion = SYSTEM_CONFIG["workflow_version"]
    models: Models = Models()
    task_routes: TaskRoutes = TaskRoutes()


def _load_settings(raw: bytes, suffix: str) -> Settings:
    content = raw.decode("utf-8-sig")
    if suffix == ".json":
        data = json.loads(content)
    elif suffix in (".yaml", ".yml"):
        data = yaml.safe_load(content)
    else:
        raise ValueError("配置文件须为 YAML 或 JSON")
    if not isinstance(data, dict):
        raise ValueError("配置根节点须为对象")

    # 先校验文件内容，再覆盖环境变量。这样两层中的误拼字段都不会悄悄生效。
    values = Settings.model_validate(data).model_dump()
    for field in ("use_adapter", "workflow_version"):
        env_key = f"AI_ROUTER_{field.upper()}"
        if env_key in os.environ:
            values[field] = os.environ[env_key]
    for kind in ("local", "cloud"):
        for field in ModelSettings.model_fields:
            env_key = f"AI_ROUTER_{kind.upper()}_{field.upper()}"
            if env_key in os.environ:
                values["models"][kind][field] = os.environ[env_key]
    return Settings.model_validate(values)


class ConfigManager:
    """同一个请求只拿一份配置。坏文件保留上次有效快照，启动时就坏则立即报错。"""

    def __init__(self, path: Path | None = None):
        self.path = path if path is not None else Path(
            os.getenv("AI_ROUTER_CONFIG", str(DEFAULT_CONFIG_PATH))
        )
        self._lock = Lock()
        self._last_read: bytes | None = None
        self._read_error = False
        try:
            self._last_read = self._read()
            self._active = _load_settings(self._last_read, self.path.suffix.lower())
        except (OSError, ValueError, yaml.YAMLError, RecursionError):
            raise ValueError("AI Router 启动配置无效，请检查配置文件和环境变量。") from None

    def _read(self) -> bytes:
        with self.path.open("rb") as stream:
            raw = stream.read(MAX_CONFIG_BYTES + 1)
        if len(raw) > MAX_CONFIG_BYTES:
            raise ValueError("配置文件过大")
        return raw

    def snapshot(self) -> Settings:
        with self._lock:
            try:
                raw = self._read()
            except (OSError, ValueError):
                if not self._read_error:
                    logger.warning("读取配置失败，沿用上次有效配置")
                self._read_error = True
                return self._active
            self._read_error = False
            if raw == self._last_read:
                return self._active
            self._last_read = raw
            try:
                self._active = _load_settings(raw, self.path.suffix.lower())
            except (ValueError, yaml.YAMLError, RecursionError):
                logger.warning("新配置校验失败，沿用上次有效配置")
            else:
                logger.info("模型路由配置已重新加载")
            return self._active
