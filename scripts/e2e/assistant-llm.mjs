import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { bTrialFixture } from '../fixtures/b-trial.mjs'

const listen = async (server) => {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  return server.address().port
}

const requests = []
const model = createServer(async (req, res) => {
  let body = ''
  for await (const chunk of req) body += chunk
  const payload = JSON.parse(body)
  const input = JSON.parse(payload.messages[1].content)
  requests.push({ endpoint: req.url, payload, input })
  const reply = result => {
    res.setHeader('Content-Type', 'application/json')
    res.end(JSON.stringify({
      choices: [{ message: { content: JSON.stringify(result) } }],
      usage: { prompt_tokens: 120, completion_tokens: 20, prompt_cache_hit_tokens: 40, prompt_cache_miss_tokens: 80 },
    }))
  }
  if (input.topic) {
    if (input.topic.includes('等不到答复')) return
    return reply(input.topic.includes('返回异常') ? { category: 'signing', durationMinutes: 1 } : { category: 'signing' })
  }
  const { question, priorTopic } = input
  if (question.includes('超时模拟')) {
    model.emit('timeout-request')
    return
  }
  let result = { topic: 'leak', stage: 'new' }
  if (question.includes('师傅昨天') && priorTopic === 'leak') {
    result = { topic: 'leak', stage: 'unresolved' }
  } else if (question.includes('一点动静也没有')) {
    result = { topic: 'leak', stage: 'waiting' }
  } else if (question.includes('越权模拟')) {
    result = { ...result, next: 'https://example.invalid' }
  } else if (question.includes('误分模拟')) {
    result = { topic: 'hours', stage: 'unknown' }
  } else if (question.includes('导员的空档')) {
    result = { topic: 'appointment', stage: 'unknown' }
  } else if (question.includes('给学院') || question.includes('跟学院')) {
    result = question.includes('越界分类') ? { topic: 'leak', stage: 'new' } : { topic: 'request', stage: 'unknown' }
  } else if (question.includes('说不清')) {
    result = { topic: 'unknown', stage: 'unknown' }
  }
  reply(result)
})

const dir = await mkdtemp(path.join(tmpdir(), 'assistant-llm-'))
let child
try {
  const modelPort = await listen(model)
  const probe = createServer()
  const port = await listen(probe)
  await new Promise(resolve => probe.close(resolve))
  const file = path.join(dir, 'store.json')
  const fixture = bTrialFixture()
  fixture.b.knowledge.push({
    id: 'kb-test', title: '校园卡办理', version: 1, department: '测试部门',
    status: 'published', validUntil: '2099-01-01', keywords: ['校园卡办理'],
    source: '测试公告', answer: '请到校园服务大厅咨询。',
  })
  await writeFile(file, JSON.stringify(fixture))
  child = spawn(process.execPath, ['server/index.js'], {
    env: {
      ...process.env,
      PORT: String(port),
      ZHIHUI_DATA_FILE: file,
      TRIAL_MODE: 'false',
      B_DEMO: 'false',
      DEEPSEEK_API_KEY: 'mock-only',
      DEEPSEEK_MODEL: '',
      DEEPSEEK_BASE_URL: `http://127.0.0.1:${modelPort}`,
      ASSISTANT_LLM_ENABLED: 'true',
      LLM_TIMEOUT_MS: '500',
      LLM_MAX_RETRIES: '1',
    },
    stdio: 'inherit', windowsHide: true,
  })
  const base = `http://127.0.0.1:${port}/api`
  let ready = false
  for (let i = 0; !ready && i < 60; i++) {
    ready = await fetch(base + '/health').then(response => response.ok).catch(() => false)
    if (!ready) await delay(100)
  }
  assert.ok(ready, 'API should start')

  async function post(url, body, token, expectedStatus = 200) {
    const response = await fetch(base + url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(5000),
    })
    const result = await response.json()
    assert.equal(response.status, expectedStatus, JSON.stringify(result))
    return result
  }
  const login = async account => (await post('/auth/login', { account, password: '123456', role: 'student' })).token
  const student = await login('20230118')
  const otherStudent = await login('graduate')
  const ask = (text, conversationId, token = student, status = 200) =>
    post('/b/assistant', { text, conversationId }, token, status)

  const first = await ask('虚构的3号楼208室宿舍漏水怎么办')
  assert.equal(first.engine, 'deepseek+rules')
  assert.equal(first.next.path, '/student/repairs/new')
  assert.equal(requests[0].endpoint, '/chat/completions')
  assert.equal(requests[0].payload.model, 'deepseek-flash')
  assert.deepEqual(requests[0].payload.thinking, { type: 'disabled' })
  assert.deepEqual(requests[0].input, {
    question: '虚构的[数字]号楼[数字]室宿舍漏水怎么办', priorTopic: null, ruleTopic: 'leak',
    allowedTopics: ['leak'],
  })

  const followup = await ask('师傅昨天上门，今天又滴了', first.conversationId)
  assert.equal(followup.engine, 'deepseek+rules')
  assert.equal(followup.next.path, '/student/repairs')
  assert.match(followup.answer, /提出一次异议/)
  assert.deepEqual(requests[1].input, {
    question: '师傅昨天上门,今天又滴了', priorTopic: 'leak', ruleTopic: null, allowedTopics: ['leak'],
  })
  await ask('可以看进度吗', first.conversationId, otherStudent, 403)

  const waiting = await ask('宿舍漏水，早上填过单现在一点动静也没有')
  assert.equal(waiting.next.path, '/student/repairs')
  assert.match(waiting.answer, /4 小时是跟进建议/)
  assert.equal(waiting.engine, 'deepseek+rules')
  const invalid = await ask('宿舍漏水，越权模拟')
  assert.equal(invalid.engine, 'local-rules')
  assert.equal(invalid.next.path, '/student/repairs/new')
  const conflicting = await ask('宿舍漏水，误分模拟')
  assert.equal(conflicting.engine, 'local-rules')
  assert.equal(conflicting.topic, 'leak')
  assert.equal((await ask('有点事情说不清')).action, 'handoff')

  const appointment = await ask('导员的空档怎么找')
  assert.equal(appointment.engine, 'deepseek+rules')
  assert.equal(appointment.next.path, '/student/appointments')
  assert.deepEqual(requests.at(-1).input.allowedTopics, ['appointment'])
  const request = await ask('这事想跟学院反映一下')
  assert.equal(request.engine, 'deepseek+rules')
  assert.equal(request.next.path, '/student/new')
  assert.deepEqual(requests.at(-1).input.allowedTopics, ['request'])
  const misrouted = await ask('这事想跟学院反映一下，越界分类')
  assert.equal(misrouted.action, 'handoff')
  assert.equal(misrouted.next, undefined)

  const requestCount = requests.length
  assert.equal((await ask('宿舍漏水且插座漏电')).action, 'urgent_handoff')
  assert.equal((await ask('食堂生熟混放且电线冒火')).action, 'urgent_handoff')
  assert.equal((await ask('请帮我转人工，宿舍漏水')).action, 'handoff')
  assert.equal((await ask('手机号码是 13800138000，宿舍漏水')).engine, 'local-rules')
  assert.equal((await ask('本科生请假找谁')).engine, 'local-rules')
  assert.equal((await ask('想咨询校园卡办理')).source.id, 'kb-test')
  assert.equal((await ask('我还没报修，怎么提交')).next.path, '/student/repairs/new')
  const handoff = await ask('请帮我转人工，我想核对校内服务的处理方式')
  const created = await post('/tickets', {
    description: handoff.summary, category:'其他', location:'待补充', urgency:'normal', useLlm:false,
  }, student, 201)
  assert.equal(created.ticket.status, 'pending_review')
  assert.equal(created.ticket.description, handoff.summary)
  assert.equal(requests.length, requestCount)

  const upstreamStarted = once(model, 'timeout-request', { signal: AbortSignal.timeout(5000) })
  const pending = ask('宿舍漏水怎么办，超时模拟', first.conversationId)
  await upstreamStarted
  await ask('再问一次', first.conversationId, student, 409)
  const fallback = await pending
  assert.equal(fallback.engine, 'local-rules')
  assert.equal(fallback.next.path, '/student/repairs/new')
  assert.equal(requests.length, requestCount + 1, 'consultation should not retry on timeout')
  assert.equal((await ask('补救无效', first.conversationId)).next.path, '/student/repairs')

  const suggest = (topic, token = student, status = 200) => post('/b/appointment-suggestion', { topic }, token, status)
  await suggest('签', student, 400)
  await suggest('我就找老师签个字', null, 401)
  const before = requests.length
  const ruleSuggestion = await suggest('我就找老师签个字')
  assert.equal(ruleSuggestion.durationMinutes, 5)
  assert.equal(ruleSuggestion.source, 'rules')
  assert.equal((await suggest('我的学号是 123456789，想聊点事')).source, 'manual')
  assert.equal(requests.length, before, 'rules and personal details should not reach the provider')
  const modelSuggestion = await suggest('只差老师在表格末尾留下手写确认')
  assert.equal(modelSuggestion.source, 'model')
  assert.equal(modelSuggestion.durationMinutes, 5)
  assert.deepEqual(requests.at(-1).input, { topic: '只差老师在表格末尾留下手写确认' })
  assert.equal((await suggest('返回异常模拟')).source, 'manual')
  assert.equal((await suggest('等不到答复模拟')).durationMinutes, null)
  const metricsResponse = await fetch(base + '/ai/health', { headers: { Authorization: 'Bearer ' + student } })
  assert.equal(metricsResponse.status, 200)
  const usage = (await metricsResponse.json()).llm.metrics.providerUsage
  assert.equal(usage.attempts, requests.length)
  assert.equal(usage.responsesWithUsage, requests.length - 2)
  assert.equal(usage.inputTokens, usage.responsesWithUsage * 120)
  assert.equal(usage.cachedInputTokens, usage.responsesWithUsage * 40)
  assert.equal(usage.uncachedInputTokens, usage.responsesWithUsage * 80)
  assert.equal(usage.outputTokens, usage.responsesWithUsage * 20)

  console.log('PASS assistant model HTTP: grounded follow-ups, risk boundaries, appointment suggestions, timeout fallback and provider usage')
} finally {
  if (child && child.exitCode === null && child.signalCode === null) {
      const exited = once(child, 'exit')
      child.kill()
      await exited
  }
  model.closeAllConnections()
  await new Promise(resolve => model.close(resolve))
  await rm(dir, { recursive: true, force: true })
}
