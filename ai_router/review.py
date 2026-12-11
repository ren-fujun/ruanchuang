"""基于规则的输出检查，以及供人工复核使用的进程内队列。"""

import re
from collections import OrderedDict
from dataclasses import dataclass
from threading import Lock
from uuid import uuid4

UNCERTAINTY = re.compile(
    r"我不知道|无法回答|不能确定|无法判断|资料不足|信息不足|\b(?:I don't know|insufficient information)\b",
    re.IGNORECASE,
)
CONTROL_CHAR = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f]")


def assess_confidence(text: str) -> int:
    """给出 0 到 100 的规则分。业务事实仍需用证据或人工判断。"""
    text = text.strip()
    if not text:
        return 0
    if UNCERTAINTY.search(text):
        return 35
    if len(text) < 4 or CONTROL_CHAR.search(text) or text.count("```") % 2:
        return 55
    return 85


@dataclass(frozen=True)
class ReviewItem:
    id: str
    prompt: str
    draft: str
    model: str | None
    confidence: int
    sensitive: bool


class ReviewQueue:
    """进程内有界队列。生成流程只提交一次，人工确认后再移除。"""

    def __init__(self, capacity: int = 100):
        if capacity < 1:
            raise ValueError("审核队列容量至少为 1")
        self._capacity = capacity
        self._items: OrderedDict[str, ReviewItem] = OrderedDict()
        self._lock = Lock()

    def enqueue(
        self, prompt: str, draft: str, model: str | None, confidence: int, sensitive: bool
    ) -> str | None:
        with self._lock:
            if len(self._items) >= self._capacity:
                return None
            review_id = uuid4().hex
            self._items[review_id] = ReviewItem(
                review_id, prompt, draft, model, confidence, sensitive
            )
            return review_id

    def pending(self) -> tuple[ReviewItem, ...]:
        with self._lock:
            return tuple(self._items.values())

    def complete(self, review_id: str) -> bool:
        with self._lock:
            return self._items.pop(review_id, None) is not None
