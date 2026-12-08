import test from 'node:test'
import assert from 'node:assert/strict'
import {buildReplyPlan,renderReplyOpening} from './reply-plan.js'
import {consultationFacet,activeConsultationText} from './consult-memory.js'
const context=(original,latest)=>({sources:[{kind:'student-statement',text:original},...(latest?[{kind:'student-statement',text:latest}]:[])]})
test('latest explicit correction controls current facet; old question is not retained',()=>{
 const c=context('我想问奖学金的流程。','更正：我问的是助学金续申请，不是奖学金。')
 const p=buildReplyPlan(c);assert.equal(p.facet,'助学金');assert.equal(p.corrected,true);assert.ok(!p.lead.includes('奖学金'))
 assert.equal(consultationFacet(activeConsultationText(c.sources)),'助学金')
})
test('known submission is acknowledged without asking it again',()=>{
 const p=buildReplyPlan(context('材料已提交，我只是想核对要不要再交。'))
 assert.equal(p.submitted,true);assert.equal(p.clarification,null);assert.ok(p.lead.includes('已经提交'))
 assert.equal(renderReplyOpening('不用重交，已经审批通过。',p),p.lead)
})
test('loan question distinguishes first and renewal without asking unrelated personal details',()=>{
 const p=buildReplyPlan(context('助学贷款应该怎么办？'))
 assert.equal(p.facet,'贷款');assert.equal(p.clarification,'你这次是首次申请，还是办理续贷？')
 assert.equal(buildReplyPlan(context('我办理的是续贷，想核对流程。')).clarification,null)
})
test('cross-scope and old-year questions do not infer eligibility or current deadline',()=>{
 const cross=buildReplyPlan(context('我是某学院学生，想按其他学院通知申请。'))
 assert.equal(cross.crossScope,true);assert.ok(cross.lead.includes('不能直接'))
 const old=buildReplyPlan(context('只有2022年通知，想知道2025年是否照旧。'))
 assert.equal(old.oldPeriod,true);assert.ok(!/已截止|已经废止/.test(old.lead))
})

test('existing account scope is used; missing scope results in one necessary question',()=>{
 const c=context('想了解本学年助学金办理安排。')
 assert.equal(buildReplyPlan(c).clarification,'你所在学院是哪一个？')
 assert.equal(buildReplyPlan({...c,studentScope:{college:'示例学院'}}).clarification,null)
})
test('academic year ranges are one period; partial correction retains topic and removes old year',()=>{
 const p=buildReplyPlan(context('我想问2019—2020学年奖学金。','更正，我问2020—2021学年。'))
 assert.equal(p.facet,'奖学金');assert.equal(p.oldPeriod,false)
 assert.ok(!p.text.includes('2019'))
})
test('supporting recognition documents do not change an aid application topic',()=>{
 const p=buildReplyPlan(context('我想问助学金材料。','申请表和困难认定材料已经提交，想确认还有什么缺项。'))
 assert.equal(p.facet,'助学金');assert.equal(p.submitted,true)
})
test('cannot provide missing information leads to an actionable route instead of asking again',()=>{
 const p=buildReplyPlan(context('助学金怎么办？','我不清楚要找哪一年的通知，无法提供。'))
 assert.equal(p.clarification,null);assert.ok(p.nextStep.includes('负责老师'))
})

test('known academic year is not mistaken for an obsolete notice; receipts are not invented',()=>{
 const year=buildReplyPlan(context('当前申请事项是某学年奖学金。','更正为2021—2022学年。'))
 assert.equal(year.oldPeriod,false)
 const p=buildReplyPlan(context('我已经提交材料但没有凭证，还需要纸质表吗？'))
 assert.equal(p.hasReceipt,false);assert.ok(!p.lead.includes('并有凭证'));assert.ok(!p.lead.includes('线上提交'))
 assert.equal(renderReplyOpening('你已提交并留有凭证，请核对纸质表要求。',p),p.lead)
})

test('physical handover is a submitted state; merely repeating the question is not an answer',()=>{
 const p=buildReplyPlan(context('我已经把纸质表交给老师了，没有回执，还要再交吗？'))
 assert.equal(p.submitted,true);assert.equal(p.hasReceipt,false)
 assert.equal(renderReplyOpening('你想知道纸质表交后还要不要再交。',p),p.lead)
 const unknown=buildReplyPlan(context('我怎么知道是否已经提交成功？'))
 assert.equal(unknown.submitted,false)
})

test('past physical handover is not an annual eligibility inquiry, and natural correction keeps the project',()=>{
 const p=buildReplyPlan(context('我昨天把纸质材料交到办公室了，没有回执，怎么核对收件？'))
 assert.equal(p.submitted,true);assert.equal(p.clarification,null);assert.ok(p.nextStep.includes('收件记录'))
 const c=buildReplyPlan(context('想了解2020—2021学年困难补助。','我把年度说错了，只需要问2021—2022学年。'))
 assert.equal(c.facet,'困难补助');assert.ok(!c.text.includes('2020'));assert.ok(c.lead.includes('2021—2022'))
})


test('new verification after frozen correction failures: loan topic is replaced by scholarship',()=>{const p=buildReplyPlan(context('先问贷款。更正：我现在问奖学金，本年度材料已经提交。'));assert.equal(p.facet,'奖学金');assert.equal(p.submitted,true)})
test('new verification after frozen correction failures: unrelated original topic does not survive',()=>{const p=buildReplyPlan(context('学生证怎么办。更正：我问助学贷款续贷材料，已经交给老师了。'));assert.equal(p.facet,'贷款');assert.equal(p.submitted,true);assert.equal(p.clarification,null)})
