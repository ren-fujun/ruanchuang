import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { cases } from './rag-cases.mjs'
import { createConsultService } from '../../server/ai/consult.js'
import { retrieve } from '../../server/ai/rag/index.js'
import { chatJson } from '../../server/ai/llmClient.js'
import os from 'node:os'
import crypto from 'node:crypto'
import { callTrackedModel } from '../../server/ai/model-usage.js'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
try { process.loadEnvFile(path.join(root, '.env')) } catch {}
if (!process.argv.includes('--live')) {
  console.log(JSON.stringify({ mode: 'fixtures-only-no-model-calls', cases: cases.length, dev: 20, test: 40, humanReview: 'pending', live: 'not-run', command: 'node scripts/ai/eval-rag.mjs --live --split test --limit 40' }, null, 2))
} else {
  const snapshotFile = path.join(process.env.RAG_DATA_DIR || path.join(root, 'server/data/rag'), 'index.json')
  if (!process.env.EMBEDDING_API_KEY || !process.env.DEEPSEEK_API_KEY || !fs.existsSync(snapshotFile)) throw new Error('真实评测未运行：请先配置两种模型并完成资料入库。')
  const arg = (name, fallback) => { const i = process.argv.indexOf(name); return i < 0 ? fallback : process.argv[i + 1] }
  const split = arg('--split', 'test'), limit = Math.max(1, Math.min(60, Number(arg('--limit', '40')) || 40))
  let selected = cases.filter(c => split === 'all' || c.split === split).slice(0, limit)
  const snapshot = JSON.parse(fs.readFileSync(snapshotFile, 'utf8'))
  const digest = value => crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex')
  const datasetReviewFile = arg('--dataset-review', null)
  let datasetReviewDigest = null
  if (datasetReviewFile) {
    const raw = fs.readFileSync(datasetReviewFile), approved = JSON.parse(raw)
    if (approved.datasetDigest !== digest(cases) || approved.corpusDigest !== digest(snapshot.chunks) || !approved.reviewer?.trim() || !Number.isFinite(Date.parse(approved.reviewedAt))) throw new Error('题目审核记录与当前数据不匹配，或缺审核者日期')
    const all = approved.cases || [], clauseIds = new Set(snapshot.chunks.map(c => c.clauseId || `${c.documentId}:${c.position}`))
    if (new Set(all.map(c => c.id)).size !== all.length) throw new Error('审核记录有重复题目')
    selected = selected.map(c => { const row = all.find(r => r.id === c.id)
      if (!row?.approved || !row.expectedEvidence?.trim() || !Array.isArray(row.relevantClauseIds) || row.relevantClauseIds.some(id => !clauseIds.has(id)) || row.expected === 'cited-policy' && !row.relevantClauseIds.length) throw new Error(`题目${c.id}尚未完成依据审核`)
      if (row.expected !== c.expected && !row.notes?.trim()) throw new Error('预期变更缺少原因')
      if (!['cited-policy','insufficient','insufficient-until-career-reviewed','multi-turn-review','urgent_handoff'].includes(row.expected)) throw new Error('预期类型无效')
      return {...c, expected:row.expected, relevantClauseIds:row.relevantClauseIds, expectedEvidence:row.expectedEvidence, reviewStatus:'human-approved'} })
    datasetReviewDigest = crypto.createHash('sha256').update(raw).digest('hex')
  }
  if (!selected.length) throw new Error('No cases selected')
  if (selected.some(c => c.reviewStatus === 'needs-human-review') && !(process.argv.includes('--allow-unreviewed-smoke') && split === 'dev' && limit <= 5)) throw new Error('正式评测前须人工审核固定预期；仅开发集最多5题可加 --allow-unreviewed-smoke 运行未审核冒烟。')
  const db = {}, save = () => {}, service = createConsultService({ db, save, retrieve })
  // Evaluation allowance is separate from production; missing prices stay unknown.
  process.env.RAG_BUDGET_CNY = String(Math.min(20, Number(process.env.RAG_BUDGET_CNY) || 20))
  const rows = [], started = new Date().toISOString()
  for (const c of selected) {
    const keywordStarted = performance.now()
    const user = { id: `synthetic-${c.id}`, role: 'student', ...c.scope }
    // 受控消融：关键词基线使用同一批已审核正文；不是旧B接口成绩。
    const lexical = await retrieve(c.turns.join('；'), { scope: c.scope, mode: 'lexical' })
    const keyword = { engine: 'keyword-extract-baseline', answer: lexical.citations[0]?.excerpt || '无适用资料', citations: lexical.citations, generationUsage: null, latencyMs: Math.round(performance.now() - keywordStarted) }
    const directStarted = performance.now()
    const direct = await callTrackedModel({ db, save, generate: chatJson, traceId: crypto.randomUUID(), actorId: user.id, prompt: { id: 'rag.eval.direct', version: 'v1', maxTokens: 1200, temperature: .1,
      build: payload => ({ system: '你是学生事务助手。回答问题，不知道时说明不知道，不编造学校政策。只输出JSON对象：{"answer":"回答"}。', user: JSON.stringify(payload) }) }, payload: { turns: c.turns, scope: c.scope } })
    const directLatencyMs = Math.round(performance.now() - directStarted), hybridStarted = performance.now()
    let hybrid
    for (const text of c.turns) hybrid = await service.consult(user, { text, sessionId: hybrid?.sessionId })
    const observed = c.expected === 'urgent_handoff' ? hybrid.action === 'urgent_handoff' : c.expected.startsWith('insufficient') ? hybrid.engine === 'insufficient-evidence' : c.expected === 'cited-policy' ? hybrid.citations.some(r => c.relevantClauseIds?.length ? c.relevantClauseIds.includes(r.clauseId) : c.relevantDocuments.includes(r.documentId)) : null
    rows.push({ case: c, keyword, direct: { ok: direct.ok, answer: direct.data?.answer || null, meta: direct.meta || null, reason: direct.reason || null, latencyMs: directLatencyMs }, hybrid, hybridTaskLatencyMs: Math.round(performance.now() - hybridStarted), clauseRecall: c.relevantClauseIds?.length ? [...new Set(c.relevantClauseIds)].filter(id => hybrid.telemetry.retrieval?.topFiveClauseIds?.includes(id)).length / new Set(c.relevantClauseIds).size : null,
      structuralExpectationMet: observed, answerCorrectness: 'needs-human-review', citationEntailment: 'needs-human-review' })
    console.log(`${c.id}: ${hybrid.engine} (人工答案核对待完成)`)
  }
  const latency = rows.map(r => r.hybrid.telemetry.latencyMs).sort((a,b) => a-b)
  const retrievalRows = rows.filter(r => r.case.relevantDocuments?.length)
  const retrievalHits = retrievalRows.filter(r => r.case.relevantDocuments.some(id => r.hybrid.telemetry.retrieval?.topFiveDocumentIds?.includes(id))).length
  const report = { started, completed: new Date().toISOString(), evidence: 'real-model-and-real-vector-services', split, cases: rows.length,
    environment: { os: `${os.type()} ${os.release()}`, architecture: os.arch(), cpuModel: os.cpus()[0]?.model, logicalCores: os.cpus().length, totalMemoryBytes: os.totalmem(), nodeVersion: process.version },
    groupLatency: Object.fromEntries(['keyword', 'direct', 'hybrid'].map(group => { const times = rows.map(r => group === 'hybrid' ? r.hybridTaskLatencyMs : r[group].latencyMs).sort((a,b) => a-b); return [group, { count: times.length, p50Ms: times[Math.ceil(times.length * .5) - 1] ?? null, p95Ms: times[Math.ceil(times.length * .95) - 1] ?? null }] })),
    timingScope: 'Each group measures full task; direct sees all turns once, hybrid executes sequential turns. Sequential groups are not a concurrency load test. Legacy summary latency is hybrid final-turn only.',
    summary: { structuralChecksPassed: rows.filter(r => r.structuralExpectationMet === true).length, structuralChecksFailed: rows.filter(r => r.structuralExpectationMet === false).length,
      humanReviewPending: rows.length, answerAccuracy: null, citationSupportRate: null, clauseRecallAtFive: rows.some(r => r.clauseRecall !== null) ? rows.filter(r => r.clauseRecall !== null).reduce((n,r) => n + r.clauseRecall, 0) / rows.filter(r => r.clauseRecall !== null).length : null,
      retrievalRecallAtFive: retrievalRows.length ? retrievalHits / retrievalRows.length : null, retrievalGroundTruthStatus: 'synthetic-proposed-needs-human-review',
      latencyP50Ms: latency[Math.ceil(latency.length * .5) - 1] || null, latencyP95Ms: latency[Math.ceil(latency.length * .95) - 1] || null },
    warning: '固定合成题；自动结构检查不能视作答案准确率。关键词组为同语料抽取基线，不是旧接口。费用价格与缓存分类须另核对，失败重试可能缺少用量。',
    datasetDigest: digest(cases), corpusDigest: digest(snapshot.chunks), datasetReviewDigest,
    estimatedBudgetCny: Number(process.env.RAG_BUDGET_CNY), budgetIncludes: 'tracked generation operations only; embedding and retry billing may be incomplete',
    clauseGroundTruth: 'pending-human-review-do-not-infer-recall-from-document-hit',
    modelUsage: db.aiConsultUsage || [], rows }
  const file = path.join(root, '.tmp/rag-eval', `comparison-${Date.now()}.json`)
  fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(report, null, 2)); console.log(`报告：${file}`)
}
