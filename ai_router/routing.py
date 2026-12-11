"""先执行数据分级规则，再根据任务和配置选择模型。"""

import logging
import re
import unicodedata
from dataclasses import dataclass

from .config import AdapterKind, Settings, TaskKind

logger = logging.getLogger(__name__)

# 允许常见的分隔写法。这里按疑似号码拦截，无需验证号码是否真实存在。
PHONE = re.compile(r"(?<![0-9])(?:\+?86[\s-]*)?1[3-9](?:[\s-]*[0-9]){9}(?![0-9])")
ID_NUMBER = re.compile(r"(?<![0-9])(?:[0-9][\s-]*){17}[0-9X](?![0-9])|(?<![0-9])[0-9]{15}(?![0-9])", re.IGNORECASE)
RESTRICTED_WORD = re.compile(
    r"机[\s\-]*密|内[\s\-]*部|保[\s\-]*密|绝[\s\-]*密|薪资|工资单|身份证|API[\s_-]*KEY",
    re.IGNORECASE,
)


def is_sensitive(text: str) -> bool:
    normalized = unicodedata.normalize("NFKC", text)
    # 移除零宽格式字符，并保留正常的换行和分隔符。
    normalized = "".join(char for char in normalized if unicodedata.category(char) != "Cf")
    return any(pattern.search(normalized) for pattern in (PHONE, ID_NUMBER, RESTRICTED_WORD))


@dataclass(frozen=True)
class RouteDecision:
    adapter: AdapterKind
    sensitive: bool


class Router:
    def route(
        self, text: str, settings: Settings, *, task: TaskKind = "general", restricted: bool = False
    ) -> RouteDecision:
        if restricted or is_sensitive(text):
            logger.info("命中敏感规则或输入被标记为受限，路由至本地模型")
            return RouteDecision("local", True)
        adapter = (
            getattr(settings.task_routes, task) if settings.use_adapter == "auto"
            else settings.use_adapter
        )
        # 日志中仅保留已知枚举，禁止记录原文、答案或密钥。
        logger.info("公共输入路由至 %s 模型，任务类型为 %s", adapter, task)
        return RouteDecision(adapter, False)
