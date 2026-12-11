import assert from 'node:assert/strict'
import test from 'node:test'
import { generateWorkspace, workspaceFacts } from './workspace-assistant.js'
import { createMemoryDemo } from './consult-memory-demo.js'
import { chatJson, llmStatus, resetLlmRuntime } from './llmClient.js'
import { cloudDraftScenario, counselorCloudDraftInput, counselorCloudDraftTemperature, checkedCloudDraft } from './counselor-cloud-draft.js'
import { chooseWorkspaceRoute } from './workspace-route.js'

test('cloud drafts send only a fixed scenario while retaining safety routing and a local fallback', async t => {
  const keys = ['COUNSELOR_CLOUD_DRAFT_ENABLED', 'COUNSELOR_CLOUD_API_KEY', 'COUNSELOR_CLOUD_MODEL',
    'COUNSELOR_CLOUD_DRAFT_TEMPERATURE', 'LLM_CIRCUIT_FAILURES', 'COUNSELOR_LOCAL_MODEL_VERIFIED',
    'ANONYMOUS_CORPUS', 'ANONYMOUS_POLICY_ONLY', 'DEEPSEEK_API_KEY']
  const oldEnv = Object.fromEntries(keys.map(key => [key, process.env[key]]))
  const fetch = globalThis.fetch
  t.after(() => {
    for (const key of keys) {
      if (oldEnv[key] === undefined) delete process.env[key]
      else process.env[key] = oldEnv[key]
    }
    globalThis.fetch = fetch
    resetLlmRuntime()
  })
  Object.assign(process.env, {
    COUNSELOR_CLOUD_DRAFT_ENABLED: 'true',
    COUNSELOR_CLOUD_API_KEY: 'synthetic-adapter-test',
    COUNSELOR_CLOUD_MODEL: 'deepseek-flash',
    COUNSELOR_CLOUD_DRAFT_TEMPERATURE: '0.3',
    COUNSELOR_LOCAL_MODEL_VERIFIED: 'false',
    LLM_CIRCUIT_FAILURES: '1',
    ANONYMOUS_CORPUS: 'true',
    ANONYMOUS_POLICY_ONLY: 'true',
    DEEPSEEK_API_KEY: '',
  })
  resetLlmRuntime()
  const wanted = '同学你好，如果需要调整预约，请把你方便的时间发给我，我们确认后再更新安排。'
  const calls = []
  let online = true
  let answer = { focus: 'change', text: wanted }
  globalThis.fetch = async (url, options) => {
    assert.equal(url, 'https://api.deepseek.com/chat/completions')
    assert.equal(options.redirect, 'error')
    calls.push(JSON.parse(options.body))
    if (!online) return new Response('{}', { status: 503 })
    return Response.json({ model: 'deepseek-flash', choices: [{ message: { content: JSON.stringify(answer) } }] })
  }
  const f = createMemoryDemo()
  const statement = '请帮虚构学生小星写一条预约改期回复，手机号13300000001，工单号EXAMPLE_PRIVATE。'
  const generate = async (text, extra = {}) => generateWorkspace({
    db: f.db, actor: f.teacher, text, mode: 'reply', personalDraft: true, ...extra,
  })
  const draft = await generate(statement)
  assert.equal(draft.text, wanted)
  assert.equal(draft.engine, 'model')
  assert.equal(draft.composition.provider, 'cloud')
  assert.equal(calls.length, 1)
  const payload = JSON.parse(calls[0].messages[1].content)
  assert.deepEqual(Object.keys(payload).sort(), ['intent', 'known', 'style', 'task', 'topic'])
  assert.equal(payload.intent, 'change')
  assert.equal(calls[0].thinking.type, 'disabled')
  assert.equal(calls[0].temperature, 0.3)
  assert.doesNotMatch(JSON.stringify(calls[0]), /小星|13300000001|EXAMPLE_PRIVATE/)
  assert.equal(f.db.aiConsultUsage.at(-1).actualAttempts, 1)
  assert.equal(f.db.aiConsultUsage.at(-1).model, 'deepseek-flash')
  assert.equal(f.db.aiConsultUsage.at(-1).parameters.temperature, 0.3)
  assert.equal(f.db.aiConsultUsage.at(-1).promptVersion, '3')

  const safety = await generate('有同学说不想活了，帮我写一条预约消息。')
  assert.equal(safety.engine, 'safety-fallback')
  assert.equal(calls.length, 1)
  const blocked = await chatJson({
    prompt: { id: 'counselor-ticket-unstructured', build: () => ({ system: '', user: statement }) },
    payload: { original: statement },
  })
  assert.equal(blocked.reason, 'anonymous-policy-only')
  assert.equal(calls.length, 1)

  for (const [question, expected] of [
    ['页面能下载回执，办公室就一定收到了吗？', /是否收件仍需核对/],
    ['我只想确认邮件有没有进入学院收件箱，应该问谁？', /本次先核对收件/],
    ['学生问提交预约申请就算老师已经同意了吗？', /是否排定要看本人的预约结果/],
    ['学生报修后显示待分配，可以告诉他维修师傅在路上了吗？', /接单及上门记录/],
    ['线上请假申请提交了，是否说明审批已经通过？', /正式审批结果/],
    ['维修人员标记完成，学生反馈仍漏水，该如何跟进？', /原单补充当前现象/],
    ['线上申请生成流水号，能写已签收吗？', /是否收件仍需核对/],
    ['我补交材料后要不要重新提交整份申请？', /核对具体缺哪一页或哪一项/],
    ['材料尚未提交。我只想确认收件。', /材料尚未提交/],
  ]) {
    const checked = await generate(question)
    assert.equal(checked.reason, 'local-status-check', question)
    assert.match(checked.text, expected)
  }
  const ambiguous = await generate('帮我写一条关于预约的回复。')
  assert.notEqual(ambiguous.composition?.provider, 'cloud')
  assert.equal(calls.length, 1)

  answer = { focus: 'verify', text: '同学你好，请凭回执向原接收方确认是否已收到材料，以及有没有缺项。' }
  const receipt = await generate('材料已经提交，有回执。帮我写一条回复，请学生核对收件。')
  assert.equal(receipt.composition?.provider, 'cloud')
  assert.match(receipt.text, /材料已提交，已有回执/)
  assert.deepEqual(JSON.parse(calls[1].messages[1].content).known, {
    submission: 'reported-submitted', receipt: 'reported-available',
  })

  answer = { focus: 'change', text: '同学你好，请描述你的学习情况，有问题欢迎随时沟通。' }
  const unrelated = await generate(statement)
  assert.equal(unrelated.cloudDraftFallback, 'invalid-cloud-draft')
  assert.match(unrelated.text, /新时段/)

  online = false
  const fallback = await generate('请帮我起草预约邀请话术。')
  assert.notEqual(fallback.engine, 'model')
  assert.match(fallback.text, /时间|预约/)
  assert.equal(calls.length, 4)
  const backedOff = await generate('请帮我起草预约邀请话术。')
  assert.equal(backedOff.cloudDraftFallback, 'circuit-open')
  assert.equal(calls.length, 4)
  assert.equal(llmStatus().breaker, 'closed')
  process.env.COUNSELOR_CLOUD_DRAFT_ENABLED = 'false'
  const offline = await generate('材料已经提交，有回执。帮我写一条回复，请学生核对收件。')
  assert.equal(offline.reason, 'local-draft')
  assert.match(offline.text, /材料已提交，已有回执/)
  assert.equal(calls.length, 4)
})

test('the outbound allowlist drops free text, and the draft must address the requested status', () => {
  const payload = counselorCloudDraftInput({
    topic: 'receipt', intent: 'verify', task: 'private text', names: ['fictional'],
    known: { submission: 'reported-submitted', receipt: 'reported-available', note: 'private attachment' },
  })
  assert.doesNotMatch(JSON.stringify(payload), /private|fictional/)
  assert.equal(counselorCloudDraftInput({ topic: 'receipt', intent: 'verify' }), null)
  assert.equal(checkedCloudDraft({ focus: 'verify', text: '同学你好，请确认是否已经提交，再核对收件。' }, payload), null)
  assert.equal(checkedCloudDraft({ focus: 'verify', text: '同学你好，办公室已经收到材料，请等待结果。' }, payload), null)
  assert.equal(checkedCloudDraft({ focus: 'invite', text: '同学你好，可以向接收方确认是否收到材料。' }, payload), null)
  for (const receipt of ['reported-unavailable', 'unknown']) {
    const note = receipt === 'reported-unavailable' ? '，没有回执' : ''
    const facts = workspaceFacts(`材料已经提交${note}。帮我写一条回复，请学生核对收件。`)
    const noProof = cloudDraftScenario({ route:chooseWorkspaceRoute(facts.text), facts, mode:'reply' })
    assert.equal(noProof.known.receipt, receipt)
    assert.equal(checkedCloudDraft({ focus: 'verify', text: '同学你好，请把回执发我以核对收件。' }, noProof), null)
    const safe = checkedCloudDraft({ focus: 'verify', text: '请用原提交时间和渠道向接收方核对收件。' }, noProof)
    assert.equal(safe.includes('没有回执'), receipt === 'reported-unavailable')
  }
  assert.equal(counselorCloudDraftTemperature({}), 0.1)
  assert.equal(counselorCloudDraftTemperature({ COUNSELOR_CLOUD_DRAFT_TEMPERATURE: '5' }), 0.1)
})

test('the four supported work areas use separate drafting intentions', () => {
  for (const [question, topic, intent, draft] of [
    ['起草一条面谈邀请回复', 'booking', 'invite', '同学你好，想约你面谈，请告诉我你方便的时间。'],
    ['帮我写一条取消预约的回复', 'booking', 'cancel', '同学你好，请告诉我是否需要取消这次预约。'],
    ['拟一段提醒学生提交报修的消息', 'repair', 'submit', '同学你好，请说明故障地点和具体故障现象。'],
    ['帮我写一条跟进原维修单进度的回复', 'repair', 'followUp', '同学你好，请在原报修单补充最新现象。'],
    ['起草一条提醒学生填写请假申请的回复', 'leave', 'submit', '同学你好，请在请假申请里填写起止时间。'],
    ['帮我写一条提醒学生核对请假审批结果的消息', 'leave', 'followUp', '同学你好，请在原申请中查看正式审批结果。'],
  ]) {
    // 预约词同时覆盖正式预约与单纯邀约，其余内容走实际路由。
    const facts = workspaceFacts(question)
    const payload = cloudDraftScenario({ route: chooseWorkspaceRoute(facts.text), facts, style: 'concise', mode: 'reply' })
    assert.equal(payload?.topic, topic, question)
    assert.equal(payload.intent, intent, question)
    assert.equal(checkedCloudDraft({ focus: intent, text: draft }, payload), draft)
  }
})
