"""模型适配协议与模拟实现。接入 SDK 时只需替换具体适配器。"""

from abc import ABC, abstractmethod
from typing import Any

from .config import AdapterKind, Models, ModelSettings


class BaseLLMAdapter(ABC):
    def __init__(self, settings: ModelSettings):
        self.settings = settings

    @abstractmethod
    def generate(self, prompt: str, **kwargs: Any) -> str:
        """返回模型生成的纯文本。上游失败时抛出异常，由工作流决定是否回退。"""


class LocalQwenAdapter(BaseLLMAdapter):
    def generate(self, prompt: str, **kwargs: Any) -> str:
        # 实际接入时，用 settings.base_url 调用受信任的本地 Qwen 服务。
        # 在 SDK 层设置 settings.timeout_seconds，不要配置该适配器的云端后备地址。
        # 模拟器不回显原始输入，也不读取密钥或发起网络请求。
        if "无法判断" in prompt:
            return "我不知道，无法根据现有信息回答。"
        return "模拟回答：已在本地完成处理。可补充业务目标、有效资料和期望输出。"


class CloudDeepSeekAdapter(BaseLLMAdapter):
    def generate(self, prompt: str, **kwargs: Any) -> str:
        # 实际接入时，从 settings.api_key.get_secret_value() 读取 Key。
        # 使用 settings.model、settings.base_url、settings.temperature 和 timeout_seconds，
        # 并仅在此类中对接云端。模型切换与异常回退由工作流统一处理。
        if "无法判断" in prompt:
            return "现有资料不足，无法回答。"
        return "模拟回答：先确认任务目标，再整理输入材料、输出格式和交付标准。"


class LLMFactory:
    def create(self, kind: AdapterKind, models: Models) -> BaseLLMAdapter:
        if kind == "local":
            return LocalQwenAdapter(models.local)
        if kind == "cloud":
            return CloudDeepSeekAdapter(models.cloud)
        raise ValueError("适配器类型须为 local 或 cloud")
