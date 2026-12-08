真实模型开发基线（独立入口）

原 baseline/run-baseline.mjs 保持不变。新入口不读取实际工单或现有演示库；使用虚构记忆夹具和固定六场景。

启动方式（PowerShell，在仓库目录）
$env:COUNSELOR_LOCAL_MODEL_MANIFEST='D:/软创文件夹/知行桥-AI提升-20261206/local-model/active-process.json'
node baseline/run-real-baseline.mjs

也可显式配置 COUNSELOR_LOCAL_MODEL_VERIFIED=true、COUNSELOR_LOCAL_MODEL、COUNSELOR_LOCAL_MODEL_URL、COUNSELOR_LOCAL_MODEL_API_KEY；显式URL优先于私有manifest。不得把私有密钥写入源码或命令日志。当前模型URL为http://127.0.0.1:11435/v1。

运行前检查鉴权、模型别名以及一次最小生成。失败保存报告后非零退出，不伪装规则回退为模型验收。
每次新目录：baseline/real-baseline-output/<时间戳+随机后缀>，已忽略Git。
可通过 REAL_BASELINE_OUTPUT_DIR 改输出根目录。只允许回环模型，不使用云端。

评分
review.json 初始留空。按 criteria 每项填0/1、reviewer、reviewerType=human或developer-ai、blocking及理由。每项适用条件全过且没有blocking才算该题通过。
node baseline/run-real-baseline.mjs --score '<运行目录>'
评分前report.passCount=null。评分汇总保留report-before-score备份。developer-ai只是开发侧AI复核，不是人工或教师评分。

边界
政策直答和补材料使用合成测试通知，真实语料检索结果另存；不能把夹具成功称为真实语料命中。
多轮题逐轮沿用同一事实会话。记忆提供数与实际采用分开，未有采用证据不得判“更懂本人”。
modelShare按六个案例最终engine=model统计，实际调用数含两轮和修复，不含单独预检探针。
P50/P95按每个案例全流程（多轮累计）统计，不是首字延迟。
未覆盖独立安全集，不替代教师评审、真实试点，不计算准确率、采纳率或提效百分比。
本次首轮运行的真实语料检索为unavailable，须单独排查；原始结果保留。

封存题集复跑：
先运行 node baseline/route-v2-http.mjs hundred --verify-only 和 node baseline/route-v2-http.mjs blind-v2 --verify-only。题集使用 UTF-8、无 BOM、LF 换行计算哈希；封存前核对过 120 题的编号、逐轮问题与评分项，与 0901ff6 的原始输出一致。历史结果保留历史指纹。
正式复跑前设置私有本地模型清单和新的 COUNSELOR_EVAL_OUTPUT 目录，再去掉 --verify-only。
