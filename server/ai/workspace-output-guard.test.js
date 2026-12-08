import test from 'node:test'
import assert from 'node:assert/strict'
import { guardWorkspaceOutput } from './workspace-output-guard.js'

const samples = [
  ['q029', '宿舍网络故障，怎么向学生解释不能保证信息中心已接单？', '目前我们正在处理宿舍网络故障，但无法保证信息中心已接单。'],
  ['q083', '两名学生申请同一空档，如何回复还没排上的同学？', '您好，关于您申请的空档已经有其他同学被安排了。'],
  ['q053', '同名同学的名单看错了，之前回复获奖怎么纠正？', '请核对同一事项、对象、字段和正式记录。让经办人核实并更新原事项；不声称已修改。'],
  ['q054', '上学期的申诉已办结，这学期新申诉能沿用结论吗？', '请核对同一事项、对象、字段和正式记录。让经办人核实并更新原事项；不声称已修改。'],
  ['q055', '学生说的考试是缓考，刚才我误记成补考，下一步？', '请核对同一事项、对象、字段和正式记录。让经办人核实并更新原事项；不声称已修改。'],
]

for (const [id, question, answer] of samples) test(`${id}: guards unsupported state or instruction leakage`, () => {
  const guarded = guardWorkspaceOutput({ text: answer, claims: [{ text: 'claim' }], engine: 'model', memoryUsage: { selected: ['m'] }, methodContribution: { used: true } }, question)
  assert.notEqual(guarded.text, answer)
  assert.deepEqual(guarded.claims, [])
  assert.equal(guarded.engine, 'source-fallback')
  assert.deepEqual(guarded.memoryUsage.selected, [])
  assert.equal(guarded.methodContribution.used, false)
  assert.doesNotMatch(guarded.text, /已接单|已经有其他同学被安排|回应核心问题|answerPlan\./)
})

test('keeps an independently verified in progress ticket fact while removing unsupported claim', () => {
  const r = guardWorkspaceOutput({ text: '目前我们正在处理宿舍网络故障，但无法保证信息中心已接单。' }, '宿舍网络故障，怎么解释？', { ticket: { id: 't', studentId: 's', status: 'processing' } })
  assert.match(r.text, /当前工单记录显示，该事项正在处理中/)
  assert.doesNotMatch(r.text, /无法保证信息中心已接单/)
})

test('uses only confirmed appointment state and never infers another student was assigned', () => {
  const q = '两名学生申请同一空档，如何回复还没排上的同学？'
  const pending = guardWorkspaceOutput({ text: '已经有其他同学被安排了。' }, q, { appointments: [{ id: 'a', status: 'pending', studentId: 's' }] })
  assert.doesNotMatch(pending.text, /已安排|其他同学/)
  const confirmed = guardWorkspaceOutput({ text: '已经有其他同学被安排了。' }, q, { appointments: [{ id: 'a', status: 'scheduled', studentId: 's' }] })
  assert.match(confirmed.text, /有已排定的关联预约/)
  assert.doesNotMatch(confirmed.text, /其他同学/)
})

test('does not mistake a negated or interrogative status for a positive assertion', () => {
  for (const text of ['该空档尚未安排。', '请核对是否已安排。']) {
    const r = guardWorkspaceOutput({ text }, '如何回复？')
    assert.ok(!r || r.text === text)
  }
})

test('preserves ordinary safe output', () => {
  const result = { text: '请核对值班安排后再回复学生。', claims: [] }
  assert.equal(guardWorkspaceOutput(result, '如何回复？'), result)
})

test('孤立的正在办理、已排好及内部指令也触发校验',()=>{
 for (const text of ['目前我们正在办理。','这个时段排好了。','不声称系统完成操作。']) {
   assert.equal(guardWorkspaceOutput({text,engine:'model'},'预约情况？').engine,'source-fallback')
 }
})
