import test from 'node:test'
import assert from 'node:assert/strict'
import { supportedClaims } from './evidence.js'
const evidence = [{ id: 'p', excerpt: '公示期不得少于3个工作日。', source: 'https://example.org' }]
const valid = { text: '公示至少3个工作日。', citationIds: ['p'], support: [{ citationId: 'p', quote: evidence[0].excerpt }] }
test('each policy claim requires an actual quoted span for every citation', () => {
  assert.equal(supportedClaims({ claims: [valid], insufficient: false }, evidence).status, 'supported')
  for (const c of [{ ...valid, support: [] }, { ...valid, support: [{ citationId: 'p', quote: '伪造的原文内容' }] }, { ...valid, citationIds: ['unknown'] }, { ...valid, support: [...valid.support, {citationId:'p',quote:{text:'bad'}}] }]) assert.equal(supportedClaims({ claims: [c], insufficient: false }, evidence).status, 'insufficient')
})
test('safe partial answers survive while unsupported claims are removed', () => {
  const result = supportedClaims({ claims: [valid, { text: '保证获得批准', citationIds: ['p'] }], insufficient: false }, evidence)
  assert.equal(result.status, 'partial'); assert.equal(result.claims.length, 1)
  assert.equal(result.claims[0].support[0].quote, evidence[0].excerpt)
})
test('PDF soft line breaks resolve to the actual source span without accepting changed words', () => {
  const wrapped = [{ ...evidence[0], excerpt: '公示期不得少于3个\n工作日。' }]
  const result = supportedClaims({ claims: [valid], insufficient: false }, wrapped)
  assert.equal(result.status, 'supported'); assert.equal(result.claims[0].support[0].quote, wrapped[0].excerpt)
})
