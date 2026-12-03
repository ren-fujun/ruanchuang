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

test('numbers must occur in adopted quote, not an unrelated paragraph',()=>{
 const source=[{id:'p',excerpt:'公示期不得少于3个工作日。复核在1周内答复。加分上限3分。'}]
 const build=(text,quote)=>({claims:[{text,citationIds:['p'],support:[{citationId:'p',quote}]}],insufficient:false})
 assert.equal(supportedClaims(build('复核在1周内答复。','公示期不得少于3个工作日。'),source).status,'insufficient')
 assert.equal(supportedClaims(build('加分上限8分。','加分上限3分。'),source).status,'insufficient')
 assert.equal(supportedClaims(build('加分上限3分。','加分上限3分。'),source).status,'supported')
})

test('complex procedures only expose the quoted stages and preserve partial status',()=>{
 const source=[{id:'p',excerpt:'转入学院对申请学生进行资格审核，并组织考核。'}]
 const c={text:'办理流程：学院先审核并组织考核，之后发文确认资格并办理学籍变更。',kind:'step',citationIds:['p'],support:[{citationId:'p',quote:source[0].excerpt}]}
 const result=supportedClaims({claims:[c],insufficient:false},source)
 assert.equal(result.status,'partial');assert.match(result.claims[0].text,/资格审核/);assert.doesNotMatch(result.claims[0].text,/学籍变更/)
})
test('day quantities must be supported by the actual quoted span',()=>{
 const source=[{id:'p',excerpt:'接到处分决定书后10日内可提出申诉。逾期视为放弃。'}]
 const c={text:'10日内申诉，逾期视为放弃。',citationIds:['p'],support:[{citationId:'p',quote:'逾期视为放弃。'}]}
 assert.equal(supportedClaims({claims:[c],insufficient:false},source).status,'insufficient')
})