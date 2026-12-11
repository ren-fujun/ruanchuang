# 多模型动态路由与人工复核

独立 FastAPI 模块，包含本地 Qwen 和云端 DeepSeek 的模拟适配器。可以单独运行，也可以将 `create_app()` 挂载到现有 FastAPI 服务下。现有知行桥 Node.js 后端接入时可调用独立服务的 `/chat`。

## 目录

```text
ai_router/
├── __init__.py
├── .gitignore
├── adapters.py             # 统一接口、模拟适配器、工厂
├── config.py               # YAML / JSON、环境变量、热重载
├── config.yaml             # 可直接启动的示例配置
├── main.py                 # FastAPI 应用工厂、请求校验
├── routing.py              # 敏感检测、任务路由
├── review.py               # 规则评分、进程内复核队列
├── workflow.py             # Agent 工作流、稳定回退
├── requirements.txt
├── requirements-dev.txt
├── README.md
└── tests/
    └── test_chat.py
```

## 启动和调用

使用 Python 3.11 或更新版本，在仓库根目录的 PowerShell 中执行。

```powershell
python -m venv ai_router/.venv
ai_router/.venv/Scripts/python.exe -m pip install -r ai_router/requirements.txt
ai_router/.venv/Scripts/python.exe -m uvicorn ai_router.main:create_app --factory --host 127.0.0.1 --port 8084
```

另开终端发起请求。

```powershell
$body = @{ text = '列一份公开发布前的检查清单'; task_type = 'general' } | ConvertTo-Json -Compress
Invoke-RestMethod -Uri 'http://127.0.0.1:8084/chat' -Method Post -ContentType 'application/json; charset=utf-8' -Body ([Text.Encoding]::UTF8.GetBytes($body))
```

`task_type` 可选 `general`、`quick` 或 `analysis`。`restricted: true` 可由上游根据租户策略标记整条请求只在本地处理。输入「分析内部流程」可验证敏感拦截。输入「现有材料无法判断」可验证进入人工复核。

返回字段包括 `text`、`model`、`sensitive_intercepted`、`confidence`、`needs_human_review`、`review_id`、`workflow_version`、`fallback_used` 和 `elapsed_ms`。模型均失败时 `model` 为 `null`。需要复核且 `review_id` 为 `null` 表示队列已满。

## 配置与回退

- 默认读取同目录的 `config.yaml`。将 `AI_ROUTER_CONFIG` 指向其他 YAML 或 JSON 配置文件即可更换来源。保存后下一个请求读取新配置，校验失败会沿用上次通过校验的版本。应用启动时的错误配置会阻止启动。
- `AI_ROUTER_USE_ADAPTER` 和 `AI_ROUTER_WORKFLOW_VERSION` 覆盖配置文件中的对应选项。模型变量使用 `AI_ROUTER_LOCAL_` 和 `AI_ROUTER_CLOUD_` 前缀，后面接 `MODEL`、`BASE_URL`、`TEMPERATURE`、`TIMEOUT_SECONDS` 或 `API_KEY`。部署时通过环境变量注入真实 Key，修改进程环境后重启应用。
- `auto` 默认把公开输入交给云端，可将 `task_routes.quick` 等单项改为 `local`。显式选择 `local` 或 `cloud` 会覆盖公开任务分流。敏感规则和上游受限标记优先于这两个设置。
- `v2_experimental` 会要求模型按结论、依据、下一步组织输出。云端失败时回退到 `v1_stable` 的本地生成。实验本地失败时也可重试一次稳定本地逻辑。生成仍失败则进入人工复核。

## 接入真实 SDK 与人工审核

在两个适配器的 `generate()` 内分别接入对应 SDK，使用 `self.settings` 提供的模型名、地址、温度和超时。需要认证时使用 `self.settings.api_key.get_secret_value()` 将 Key 传给 SDK。服务端应将本地适配器的网络访问限制在可信的本地模型服务，使用受控的网络出口和地址配置。模拟适配器不会向任何模型服务发请求。

路由服务需运行在企业数据域内，让输入先在域内完成分级。敏感检测是规则筛查。对于租户保密数据或规则覆盖不到的业务类型，由可信上游将请求标为 `restricted=true`。规则分用于决定是否进入复核流程，不代表回答准确率。

同进程的审核服务通过 `app.state.review_queue.pending()` 读取待审条目，通过 `complete(review_id)` 移除已处理的条目。队列可能包含敏感原文和草稿，接入时应复用现有审核权限和租户隔离。该内存实现只适用于单进程演示，重启后会清空。跨进程部署应改接域内持久队列。

## 回归

```powershell
ai_router/.venv/Scripts/python.exe -m pip install -r ai_router/requirements-dev.txt
ai_router/.venv/Scripts/python.exe -m unittest discover -s ai_router/tests -v
```
