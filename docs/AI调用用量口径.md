# AI调用用量口径

日期：2026-11-29。后端内部统计，无新增页面或公共统计接口。

## 覆盖范围

诉求创建、预检及认知Agent接口通过请求级注入调用器，统一记录意图识别、风险增强及符合条件的知识答复。咨询理解/有依据答复、预约处理要点整理沿用同一统计模块。规则、护栏和风险等级决定方式保持不变。

同一认知请求中的模型操作按顺序进入调用器，避免风险与知识并行操作相互触发单用户模型上限；不同用户可并行。全局最多4个、同用户最多1个模型操作；拒绝时记录rejected并走既有规则回退。上限按逻辑操作而非供应商重试次数，不是账单硬限额。

未宣称所有历史AI入口已全覆盖：旧B咨询等未通过注入调用器的入口仍不在该表中。向量生成用量继续在检索telemetry中独立记录，不混为文本生成Token。

## 字段含义

- 每次逻辑调用只记录一行；共享请求traceId、服务端actorId和prompt用途，不保存提示词、学生正文、密钥或原始异常。
- attempts保留模型客户端的尝试轮数；actualAttempts只计已交给fetch的供应商请求尝试，不代表供应商已处理或已收费。故障注入并非真实请求。
- attemptRecords保留逐次是否发送、状态、模型及供应商Token。无密钥、熔断、缓存或限额拒绝可明确为零次真实请求。
- cached=true表示进程缓存命中，仍是一条逻辑记录，但没有新供应商请求，不重复计算缓存原回答的Token或费用。
- usage只有在全部已发送尝试均具有合法用量时才汇总；usageComplete=false则保留null。lastResponseUsage只表示最后响应，不能作为重试总用量。
- 不合法JSON若供应商已返回usage，仍保留该次用量；网络错误、HTTP错误或超时未返回usage时保持未知。不得用成功重试的最后用量填补前一次未知费用。
- rejected记录为未调用，费用0；未知用量或未知价格的已调用记录费用null，不视为免费。拒绝记录不消耗逻辑调用次数上限。

## 估算费用配置

仅当供应商实际返回模型与RAG_GENERATION_PRICE_MODEL完全一致、逐次用量完整，并明确配置单价来源时才估算。配置变量：

```text
RAG_GENERATION_PRICE_MODEL=实际返回的模型标识
RAG_GENERATION_PRICE_SOURCE=单价来源及核对日期
RAG_GENERATION_INPUT_CNY_PER_MILLION=输入每百万Token价格
RAG_GENERATION_OUTPUT_CNY_PER_MILLION=输出每百万Token价格
RAG_GENERATION_CACHED_INPUT_CNY_PER_MILLION=缓存输入每百万Token价格
```

有缓存输入用量时还必须配置缓存输入价格；否则估算未知。上述配置仅支持一个明确模型，其他模型不能套用该价格。不要把示例测试价格用于真实账单。

实际账单、免费额度、折扣和代金券抵扣另行核对。估算按已返回Token计算，不含向量等其他产品，不构成完整财务账本或可靠的账单硬限额。

## 验证

新增用例验证未知重试、非法JSON仍有用量、缓存不重复收费、模型价格不匹配、意图/风险/知识调用注入与正文不入统计。老师整理测试明确区分替身的最后响应用量和无法证实的完整尝试用量。

单场景真实模型闭环报告见reports/2026-11-29/backend-journey-accounting-live.json：20个HTTP步骤通过，实际跟踪到consult.grounded、intent.analysis、risk.scan和appointment.outcome-organize四个操作，均一次请求、用量完整；该场景知识答复未触发。单价未完整配置，费用仍为null。它是集成冒烟，不是准确率、并发容量或省时证据。
