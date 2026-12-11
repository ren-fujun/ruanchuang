"""FastAPI 入口。使用同步处理函数，由 FastAPI 在线程池内执行。"""

from pathlib import Path
from typing import Annotated

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, StringConstraints

from .adapters import LLMFactory
from .config import ConfigManager, TaskKind
from .review import ReviewQueue
from .workflow import AgentWorkflow, ChatResult


class ChatRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    text: Annotated[str, StringConstraints(strict=True, strip_whitespace=True, min_length=1, max_length=8000)]
    task_type: TaskKind = "general"
    # 由上游按租户数据等级传入。False 仍会执行文本扫描。
    restricted: bool = False


def create_app(
    config_path: Path | None = None,
    *,
    factory: LLMFactory | None = None,
    review_queue: ReviewQueue | None = None,
) -> FastAPI:
    app = FastAPI(title="多模型路由与人工复核")
    queue = review_queue if review_queue is not None else ReviewQueue()
    workflow = AgentWorkflow(ConfigManager(config_path), queue, factory=factory)
    # 在同一进程内由已有权限校验的审核服务读取这条队列。
    app.state.review_queue = queue

    @app.exception_handler(RequestValidationError)
    async def invalid_request(_request: Request, _error: RequestValidationError) -> JSONResponse:
        # FastAPI 默认的校验错误可能包含用户原始输入，统一返回可操作提示。
        return JSONResponse(status_code=422, content={
            "detail": "请提供 1 至 8000 字的文本，并使用支持的任务类型和数据分级字段。"
        })

    @app.post("/chat", response_model=ChatResult)
    def chat(payload: ChatRequest) -> ChatResult:
        return workflow.run(payload.text, task=payload.task_type, restricted=payload.restricted)

    return app
