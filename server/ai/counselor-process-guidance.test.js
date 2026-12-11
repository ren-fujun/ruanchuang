import assert from 'node:assert/strict'
import test from 'node:test'
import { counselorProcessGuidance } from './counselor-process-guidance.js'
import { generateWorkspace, workspaceFacts } from './workspace-assistant.js'
import { createMemoryDemo } from './consult-memory-demo.js'
import { mergeFacts } from './fact-ledger.js'

// These variants use the workbench's normal operation, including global output guards.
const variants = [
  ['招生项目的报名条件从哪里看？', 'eligibility-source', /当年度.{0,8}申报通知/],
  ['报名表交上去了，怎样撤销申请？', 'withdrawal-channel', /原提交渠道.{0,20}撤回/],
  ['能帮我把报名表里的地址更正，再替我递交吗？', 'edit-and-submit-permission', /本人或按流程明确授权的经办人/],
  ['这份材料漏盖公章，可以先递交、之后再补吗？', 'incomplete-document', /询问是否接受补章|确认能否先提交/],
  ['申请进度一直停在受理，是不是被驳回了？', 'stale-status', /正式结果、退回说明或补正通知/],
  ['报名显示待审，要找谁问现在轮到哪里了？', 'review-contact', /受理人、经办岗位或咨询入口/],
  ['拟录取名单出来了，就算正式录取了吗？', 'publicity-versus-decision', /正式结果为准/],
  ['其他同学让我把申请表截图转到工作群，能直接发吗？', 'third-party-sharing', /授权.{0,35}群内接收人/],
  ['我自己愿意把家庭情况分享给年级群，这样可以吗？', 'self-disclosure', /保存和转发/],
  ['登录申报页面时短信码失效，怎么继续？', 'login-code-expired', /重新获取验证码/],
  ['教学楼阅览区的冷气太低，怎么问才能定位？', 'air-conditioner-triage', /位置、时段和影响范围/],
  ['公寓淋浴的水温一直忽冷忽热，报修描述写什么？', 'hot-water-triage', /哪些时段.{0,36}持续多久/],
  ['楼下读卡器刷不开，怎么判断是个人卡还是设备？', 'access-card-triage', /其他有权限的门.{0,30}另一位有权限/],
  ['餐厅供餐发现杂质，怎么留证反馈？', 'food-incident-evidence', /就餐时间、食堂和档口/],
]

for (const [question, intent, evidence] of variants) {
  test(`workspace answers paraphrase locally: ${intent}`, async () => {
    const { db, teacher: actor } = createMemoryDemo()
    let calls = 0
    const answer = await generateWorkspace({
      db, actor, text: question, mode: 'reply', personalDraft: true,
      generate: async () => { calls++; return { ok: false } },
    })
    assert.equal(answer.route, intent)
    assert.match(answer.text, evidence)
    assert.equal(answer.askedQuestion, null)
    assert.equal(calls, 0)
  })
}

test('a nearby topic without the required intent does not select a workflow', () => {
  for (const text of [
    '申请资格是本科生还是研究生？',
    '学校发布了公示，我想了解申诉材料清单。',
    '我想给同学发一张公开活动的宣传截图。',
    '帮我整理申请记录，备用。',
    '撤回申请以后，怎么核对是否退费？',
    '我刚收到短信验证码。',
    '我们的空调坏了。',
  ]) assert.equal(counselorProcessGuidance(workspaceFacts(text)), null, text)
})

test('a request to edit a form preserves the whole question, while a stated correction replaces an old fact', () => {
  const request = '能帮我把报名表里的地址更正，再替我递交吗？'
  assert.equal(mergeFacts({}, request).current, request.normalize('NFKC').replace(/,/g, '，'))
  assert.equal(workspaceFacts(request).text, request)
  const first = mergeFacts({}, '申请材料已经提交。')
  const updated = mergeFacts(first.facts, '更正：申请材料还没提交。', 2)
  assert.equal(updated.facts.submitted.value, false)
  assert.equal(updated.facts.submitted.status, 'reported')
})

test('urgent input still has priority over specific procedural advice', async () => {
  const { db, teacher: actor } = createMemoryDemo()
  const answer = await generateWorkspace({
    db, actor, text: '登录时验证码过期，刚才学生说不想活了。', personalDraft: true,
  })
  assert.equal(answer.engine, 'safety-fallback')
  assert.equal(answer.route, undefined)
})
