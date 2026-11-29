# 前端AI接入顺序与双账号验收

后端基线：feat/a-five-portals-backend，按最终交付提交号拉取。不要自行修改教务和导师页面。本轮未修改前端组件，以下是队友接入任务。

1. 学生提交进入诉求详情，复用原聊天接口和已读机制。
2. 辅导员详情放两个主动按钮：生成摘要、生成回复草稿，不自动调用模型。摘要展示summary分组、sourceId及kind，不将学生陈述标成事实已确认。
3. currentUnderstanding同时呈现原始描述及latest最新补充；needsReconciliation仅为AI提示，老师核实。nextActions按clarify/policy-reference/human-priority呈现并可展开来源，不能当成系统已执行任务。
4. 摘要返回inputVersion，生成回复携带该值；409刷新详情并提示重新生成，保留手动编辑文本。truncated需提示资料未覆盖完整历史；fallback提示使用原文整理。
5. 回复draft进入编辑框，老师确认后发送原POST /tickets/:id/messages；消息正文最多2000字，超长要求编辑，禁止静默截断。消息失败复用clientMessageId。AI接口不自动发送。
6. 预约关联及结果确认沿用原契约，生成记录不等于完成预约或结案。通知已读与聊天已读分别维护。

类型与请求样例：docs/api/counselor-assist.*，诉求聊天：ticket-chat.*。

## 双账号必验

学生补充“昨天已提交，只问是否重交”后，老师生成摘要与回复应显示最新补充；其他老师/学生不能调用老师AI接口。生成期间学生新增消息，旧草稿请求应409。模型不可用显示降级且聊天继续。完成后普通消息只读，学生反馈未解决后恢复。政策来源不足时不显示无依据办理承诺。前端记录构建提交、测试时间及截图，不把后端HTTP通过标为页面通过。

## 自动验证

node scripts/e2e/backend-journey.mjs --out reports/2026-11-29/ai-assisted-journey.json

23步真实HTTP离线闭环包含辅导员摘要、草稿、权限拒绝和老师确认发送。--live启用本地真实模型与向量服务，默认生成上限10，要求实际hybrid检索；服务不通则失败，不把关键词降级当真实向量成功。
