import { test } from 'node:test'
import assert from 'node:assert/strict'
import { counselorClauseAnswer } from './counselor-clause-answer.js'

test('returns null for non policy queries', async () => {
  assert.equal(await counselorClauseAnswer({ text: '我最近很焦虑', retrieve: async () => [] }), null)
})

test('uses reviewed in-scope exact policy clauses and favors general clause', async () => {
  const rows = [
    { id: 'college', title: '综测实施细则', excerpt: '综测志愿服务加分以登记时长为准。', reviewed: true, scope: { college: '理学院' } },
    { id: 'general', title: '综合素质测评办法', excerpt: '综测志愿服务加分应当依照学校统一标准。', reviewed: true },
    { id: 'unreviewed', title: '综测办法', excerpt: '综测可任意加分。' },
  ]
  const result = await counselorClauseAnswer({ text: '综测志愿服务怎么加分？', scope: { college: '理学院', grade: '2024' }, retrieve: async () => rows })
  assert.equal(result.engine, 'source-fallback')
  assert.match(result.text, /学校统一标准/)
  assert.equal(result.claims.some(c => c.text.includes('任意')), false)
  assert.deepEqual(result.claims[0].support[0].quote, rows[1].excerpt)
})
