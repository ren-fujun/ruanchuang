import assert from 'node:assert/strict'
import test from 'node:test'
import { generateWorkspace } from './workspace-assistant.js'
import { createMemoryDemo } from './consult-memory-demo.js'
import { chatJson, llmStatus, resetLlmRuntime } from './llmClient.js'

test('cloud drafts send only a fixed scenario while retaining safety routing and a local fallback', async t => {
  const keys = ['COUNSELOR_CLOUD_DRAFT_ENABLED', 'COUNSELOR_CLOUD_API_KEY', 'COUNSELOR_CLOUD_MODEL',
    'LLM_CIRCUIT_FAILURES', 'COUNSELOR_LOCAL_MODEL_VERIFIED', 'ANONYMOUS_CORPUS', 'ANONYMOUS_POLICY_ONLY', 'DEEPSEEK_API_KEY']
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
  globalThis.fetch = async (url, options) => {
    assert.equal(url, 'https://api.deepseek.com/chat/completions')
    assert.equal(options.redirect, 'error')
    calls.push(JSON.parse(options.body))
    if (!online) return new Response('{}', { status: 503 })
    return Response.json({ model: 'deepseek-flash', choices: [{ message: { content: JSON.stringify({ text: wanted }) } }] })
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
  assert.deepEqual(Object.keys(payload).sort(), ['format','intent','style','task','topic'])
  assert.equal(payload.intent, 'change')
  assert.equal(calls[0].thinking.type, 'disabled')
  assert.doesNotMatch(JSON.stringify(calls[0]), /小星|13300000001|EXAMPLE_PRIVATE/)
  assert.equal(f.db.aiConsultUsage.at(-1).actualAttempts, 1)
  assert.equal(f.db.aiConsultUsage.at(-1).model, 'deepseek-flash')

  const safety = await generate('有同学说不想活了，帮我写一条预约消息。')
  assert.equal(safety.engine, 'safety-fallback')
  assert.equal(calls.length, 1)
  const blocked = await chatJson({
    prompt: { id: 'counselor-ticket-unstructured', build: () => ({ system: '', user: statement }) },
    payload: { original: statement },
  })
  assert.equal(blocked.reason, 'anonymous-policy-only')
  assert.equal(calls.length, 1)
  online = false
  const fallback = await generate('请帮我起草预约邀请话术。')
  assert.notEqual(fallback.engine, 'model')
  assert.match(fallback.text, /时间|预约/)
  assert.equal(calls.length, 2)
  const backedOff = await generate('请帮我起草预约邀请话术。')
  assert.equal(backedOff.cloudDraftFallback, 'circuit-open')
  assert.equal(calls.length, 2)
  assert.equal(llmStatus().breaker, 'closed')
})
