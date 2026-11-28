import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'

export function scoreReview(comparison, review, digest) {
  if (review.comparisonSha256 !== digest) throw new Error('Review does not match the frozen comparison file')
  if (!review.reviewer?.trim() || !Number.isFinite(Date.parse(review.reviewedAt))) throw new Error('Reviewer and date required')
  const expected = new Set(comparison.rows.flatMap(row => ['keyword', 'direct', 'hybrid'].map(group => `${row.case.id}:${group}`)))
  const seen = new Set(), groups = {}
  for (const row of review.rows || []) {
    const key = `${row.caseId}:${row.group}`
    if (!expected.has(key) || seen.has(key)) throw new Error('Unknown or duplicate review row')
    seen.add(key)
    const group = groups[row.group] ||= { reviewed: 0, correct: 0, citationClaims: 0, supportedClaims: 0, clauseCases: 0, clauseHits: 0, expectedClauseCount: 0 }
    if (row.correct !== null && typeof row.correct !== 'boolean') throw new Error('Correct must be boolean or null')
    if (typeof row.correct === 'boolean') { group.reviewed++; group.correct += Number(row.correct) }
    if (row.citationClaims !== null || row.supportedClaims !== null) {
      if (!Number.isInteger(row.citationClaims) || row.citationClaims < 0 || !Number.isInteger(row.supportedClaims) || row.supportedClaims < 0 || row.supportedClaims > row.citationClaims) throw new Error('Invalid citation counts')
      group.citationClaims += row.citationClaims; group.supportedClaims += row.supportedClaims
    }
    if (row.group === 'hybrid' && Array.isArray(row.relevantClauseIds) && row.relevantClauseIds.length) {
      const actual = comparison.rows.find(r => r.case.id === row.caseId).hybrid.telemetry.retrieval?.topFiveClauseIds || []
      const relevant = [...new Set(row.relevantClauseIds)]
      group.clauseCases++; group.expectedClauseCount += relevant.length; group.clauseHits += relevant.filter(id => actual.includes(id)).length
    }
  }
  return { reviewer: review.reviewer, reviewedAt: review.reviewedAt, comparisonSha256: digest,
    pendingAnswerReviews: expected.size - Object.values(groups).reduce((n,g) => n + g.reviewed, 0),
    groups: Object.fromEntries(Object.entries(groups).map(([name, g]) => [name, { ...g, answerAccuracy: g.reviewed ? g.correct / g.reviewed : null, citationSupportRate: g.citationClaims ? g.supportedClaims / g.citationClaims : null, clauseRecallAtFive: g.expectedClauseCount ? g.clauseHits / g.expectedClauseCount : null }])) }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [file, reviewFile] = process.argv.slice(2)
  if (!file) throw new Error('Usage: node scripts/ai/review-rag.mjs <comparison.json> [completed-review.json]')
  const bytes = fs.readFileSync(file), comparison = JSON.parse(bytes), digest = crypto.createHash('sha256').update(bytes).digest('hex')
  if (reviewFile) console.log(JSON.stringify(scoreReview(comparison, JSON.parse(fs.readFileSync(reviewFile, 'utf8')), digest), null, 2))
  else {
    const template = { comparisonSha256: digest, datasetDigest: comparison.datasetDigest || null, corpusDigest: comparison.corpusDigest || null, reviewer: '', reviewedAt: null,
      instructions: '人工逐题对照原始回答、适用范围和引用条款。correct未审核保持null；supportedClaims统计原文真正支持的主张。relevantClauseIds须人工确定，不能复制检索结果作为标准答案。',
      rows: comparison.rows.flatMap(r => ['keyword', 'direct', 'hybrid'].map(group => ({ caseId: r.case.id, group, correct: null, citationClaims: null, supportedClaims: null, relevantClauseIds: r.case.reviewStatus === 'human-approved' ? r.case.relevantClauseIds : null, notes: '' }))) }
    const output = `${file}.review.json`; fs.writeFileSync(output, JSON.stringify(template, null, 2), { flag: 'wx' }); console.log(`人工审核模板：${output}`)
  }
}
