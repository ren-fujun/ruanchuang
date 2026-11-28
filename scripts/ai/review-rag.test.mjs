import test from 'node:test'
import assert from 'node:assert/strict'
import { scoreReview } from './review-rag.mjs'
const comparison = { rows: [{ case: { id: 'a' }, hybrid: { telemetry: { retrieval: { topFiveClauseIds: ['p:0'] } } } }] }
const row = { caseId: 'a', group: 'hybrid', correct: true, citationClaims: 2, supportedClaims: 1, relevantClauseIds: ['p:0', 'p:1'] }
const review = { comparisonSha256: 'hash', reviewer: '测试审核者', reviewedAt: '2026-11-29', rows: [row] }
test('only human completed judgments enter scores; missing rows stay pending', () => {
  const scored = scoreReview(comparison, review, 'hash')
  assert.equal(scored.pendingAnswerReviews, 2); assert.equal(scored.groups.hybrid.citationSupportRate, .5); assert.equal(scored.groups.hybrid.clauseRecallAtFive, .5)
})
test('mismatched or malformed annotations do not produce plausible scores', () => {
  assert.throws(() => scoreReview(comparison, review, 'changed'))
  assert.throws(() => scoreReview(comparison, { ...review, rows: [row, row] }, 'hash'))
  assert.throws(() => scoreReview(comparison, { ...review, rows: [{ ...row, supportedClaims: 3 }] }, 'hash'))
})
