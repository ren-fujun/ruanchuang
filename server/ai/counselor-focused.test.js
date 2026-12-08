import test from 'node:test'
import assert from 'node:assert/strict'
import { counselorClauseAnswer } from './counselor-clause-answer.js'
import { formalTicketState, protectWorkspaceResult } from './formal-ticket-state.js'

test('a receipt alone cannot establish approval or rejection', () => {
  const state = formalTicketState({
    timeline: [{ id: 'receipt', actor: 'test-actor', at: '2026-12-01T09:00:00Z', type: 'receipt', title: '材料签收' }]
  })
  const reply = protectWorkspaceResult(
    { text: '审核未通过。请向接收方核对进度。', engine: 'model', claims: [{ text: '审核未通过' }] },
    state,
    '本工单已签收，审核结果是什么？'
  )
  assert.equal(state.receiptRef, 'receipt')
  assert.equal(state.review, 'unknown')
  assert.doesNotMatch(reply.text, /审核未通过/)
  assert.match(reply.text, /没有审核结果/)
  assert.match(reply.text, /核对/)
  assert.deepEqual(reply.claims, [])
})

test('a directly reviewed membership rule preserves every option in its source quote', async () => {
  const quote = '班级测评小组由班导师、班长、团支书和学生代表或全体学生组成。'
  const reply = await counselorClauseAnswer({
    text: '请解释2024版综测条款：测评小组有哪些人？',
    retrieve: async () => ({ citations: [{ id: 'p', title: '综测组织2024版', excerpt: quote, reviewed: true }] })
  })
  assert.equal(reply.text, quote)
  assert.deepEqual(reply.claims[0].support, [{ citationId: 'p', quote }])
})
