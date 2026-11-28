import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { seedData } from './seed.js'

test('real application: automatic counselor, private handoff, chat, appointments and restart', { timeout: 30000 }, async t => {
  const directory = await mkdtemp(path.join(tmpdir(), 'ticket-chat-api-')), file = path.join(directory, 'store.json')
  const root = fileURLToPath(new URL('../', import.meta.url))
  let child
  t.after(async () => {
    if (child && child.exitCode === null) { const exited = once(child, 'exit'); child.kill(); await exited }
    await rm(directory, { recursive: true, force: true })
  })
  const db = seedData()
  db.users.push(...[
    { id: 'chat-s', role: 'student', counselorIds: ['chat-c'] },
    { id: 'chat-multi', role: 'student', counselorIds: ['chat-c', 'chat-c2'] },
    { id: 'chat-none', role: 'student', counselorIds: [] },
    { id: 'chat-c', role: 'counselor', studentIds: ['chat-s', 'chat-multi'] },
    { id: 'chat-c2', role: 'counselor', studentIds: ['chat-s', 'chat-multi'] },
    { id: 'chat-log', role: 'logistics' },
    { id: 'chat-mentor', role: 'mentor' },
    { id: 'chat-academic', role: 'academic' },
  ].map(user => ({ ...user, account: user.id, name: user.id, college: '虚构学院', password: 'test-only-password' })))
  const startsAt = new Date(Math.ceil((Date.now() + 3600000) / 300000) * 300000).toISOString(), endsAt = new Date(Date.parse(startsAt) + 3600000).toISOString()
  db.appointmentSlots = [{ id: 'slot-c', counselorId: 'chat-c', startsAt, endsAt }, { id: 'slot-c2', counselorId: 'chat-c2', startsAt, endsAt }]
  db.aiConsultations = [{ id: 'source-session', userId: 'chat-s', turns: [{ text: '原始问题', result: { topic: '综测复核', studentSummary: '待确认的描述', action: 'handoff', citations: [{ id: 'policy-cite', title: 'ONLY_SHARED_POLICY_REFERENCE', source: 'https://example.edu/policy', excerpt: 'PRIVATE_FULL_SOURCE' }] } }] }]
  db.tickets.push({ ...structuredClone(db.tickets[0]), id: 'chat-completed', studentId: 'chat-s', studentName: 'chat-s', status: 'completed', chatCounselorId: 'chat-c' })
  await writeFile(file, JSON.stringify(db))
  const reservation = createServer(); reservation.listen(0, '127.0.0.1'); await once(reservation, 'listening')
  const port = reservation.address().port; await new Promise(resolve => reservation.close(resolve))
  const base = `http://127.0.0.1:${port}/api`
  async function launch() {
    child = spawn(process.execPath, ['server/index.js'], { cwd: root, windowsHide: true, stdio: 'ignore', env: { ...process.env, PORT: String(port), TRIAL_MODE: 'false', B_DEMO: 'false', ZHIHUI_DATA_FILE: file, DEEPSEEK_API_KEY: '', EMBEDDING_API_KEY: '' } })
    const deadline = Date.now() + 10000
    while (Date.now() < deadline) {
      if (child.exitCode !== null) throw Error('test API exited: ' + child.exitCode)
      try { if ((await fetch(base + '/health', { signal: AbortSignal.timeout(500) })).ok) return } catch {}
      await new Promise(resolve => setTimeout(resolve, 50))
    }
    throw Error('test API startup timeout')
  }
  async function request(url, token, body, expected = 200) {
    const response = await fetch(base + url, { method: body === undefined ? 'GET' : 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(4000) })
    const result = await response.json(); assert.equal(response.status, expected, url + ': ' + JSON.stringify(result)); return result
  }
  async function login(account) { return (await request('/auth/login', null, { account, password: 'test-only-password' })).token }
  await launch()
  let student = await login('chat-s'), teacher = await login('chat-c')
  const otherTeacher = await login('chat-c2'), multi = await login('chat-multi'), none = await login('chat-none')
  await request('/ticket-counselors', student, undefined, 404)
  const input = { description: '我想咨询综测复核的具体办理方式', clientRequestId: 'create-chat-request', consultationSessionId: 'source-session', consultationTurn: 1, shareCitationIds: ['policy-cite'] }
  await request('/tickets', student, { ...input, counselorId: 'chat-c2' }, 400)
  await request('/tickets', student, { ...input, shareCitationIds: ['fake'] }, 400)
  await request('/tickets', student, { ...input, consultationTurn: 2 }, 409)
  const created = await Promise.all(Array.from({ length: 4 }, () => request('/tickets', student, input, 201)))
  const ticket = created[0].ticket
  assert.equal(new Set(created.map(result => result.ticket.id)).size, 1)
  assert.equal(ticket.chatCounselorId, 'chat-c'); assert.equal(ticket.chat.canSend, true)
  assert.equal(ticket.consultationSnapshot.policyReferences[0].title, 'ONLY_SHARED_POLICY_REFERENCE')
  assert.equal(JSON.stringify(ticket.consultationSnapshot).includes('PRIVATE_FULL_SOURCE'), false)
  await request('/tickets', student, { ...input, description: '改变后的问题内容' }, 409)
  const teacherDetails = await request(`/tickets/${ticket.id}`, teacher)
  assert.ok(teacherDetails.ticket.consultationSnapshot)
  const otherDetails = await request(`/tickets/${ticket.id}`, otherTeacher)
  assert.equal(otherDetails.ticket.consultationSnapshot, undefined); assert.equal(otherDetails.ticket.chat.canRead, false)
  assert.equal(JSON.stringify(await request('/tickets', otherTeacher)).includes('ONLY_SHARED_POLICY_REFERENCE'), false)
  await request(`/tickets/${ticket.id}/messages`, otherTeacher, undefined, 404)
  for (const role of ['log', 'mentor', 'academic']) await request(`/tickets/${ticket.id}/messages`, await login('chat-' + role), undefined, 403)
  for (const [token, reason] of [[multi, 'COUNSELOR_RELATION_AMBIGUOUS'], [none, 'COUNSELOR_UNAVAILABLE']]) {
    const result = await request('/tickets', token, { description: '这是测试辅导员配置异常的诉求' }, 201)
    assert.equal(result.ticket.chatCounselorId, null); assert.equal(result.ticket.chat.reason, reason); assert.ok(result.message.includes('管理员'))
    await request(`/tickets/${result.ticket.id}/messages`, token, { text: '无法发送', clientMessageId: 'missing-relation' }, 409)
  }
  const message = { text: 'PRIVATE_CHAT_TEXT_ONLY', clientMessageId: 'chat-message-request' }
  await request(`/tickets/${ticket.id}/messages`, student, message, 201)
  await request(`/tickets/${ticket.id}/messages`, student, message)
  const received = await request(`/tickets/${ticket.id}/messages?afterSeq=0`, teacher)
  assert.equal(received.items.length, 1)
  assert.equal((await request(`/tickets/${ticket.id}`, teacher)).ticket.unreadMessageCount, 1)
  assert.equal(JSON.stringify(await request('/notifications', teacher)).includes('PRIVATE_CHAT_TEXT_ONLY'), false)
  await request(`/tickets/${ticket.id}/messages/read`, teacher, { lastReadSeq: 1 })
  assert.equal((await request(`/tickets/${ticket.id}`, teacher)).ticket.unreadMessageCount, 0)
  const afterMessage = (await request(`/tickets/${ticket.id}`, student)).ticket
  assert.equal(afterMessage.updatedAt, ticket.updatedAt); assert.equal(afterMessage.status, ticket.status)
  const appointment = (await request('/appointments', student, { topic: '综测沟通', minutes: 15, slotIds: ['slot-c'], requestId: 'appointment-with-ticket', ticketId: ticket.id }, 201)).item
  assert.equal(appointment.ticketId, ticket.id)
  await request('/appointments', student, { topic: '错误老师', minutes: 15, slotIds: ['slot-c2'], requestId: 'appointment-wrong-teacher', ticketId: ticket.id }, 400)
  await request(`/tickets/${ticket.id}/appointments`, student, { appointmentId: appointment.id })
  assert.equal((await request(`/tickets/${ticket.id}`, teacher)).ticket.linkedAppointments[0].id, appointment.id)
  const completed = (await request('/tickets/chat-completed', student)).ticket
  await request('/tickets/chat-completed/messages', student, { text: '完成后不可发送', clientMessageId: 'completed-message' }, 409)
  await request('/tickets/chat-completed/reopen', student, { text: '我的问题仍未解决请老师继续处理', expectedUpdatedAt: completed.updatedAt, requestId: 'reopen-completed-chat' })
  await request('/tickets/chat-completed/messages', student, { text: '重新打开后可继续交流', clientMessageId: 'reopened-message' }, 201)
  // The department view must not contain either chat text or the shared consultation snapshot.
  const bundle = (await request('/issue-bundles', teacher, { ticketIds: [ticket.id], note: '' }, 201)).bundle
  await request(`/issue-bundles/${bundle.id}/dispatch`, teacher, { version: 1, recipientId: 'chat-log', departmentId: 'logistics', note: '' })
  const workOrders = JSON.stringify(await request('/logistics/work-orders', await login('chat-log')))
  assert.equal(workOrders.includes('PRIVATE_CHAT_TEXT_ONLY'), false); assert.equal(workOrders.includes('ONLY_SHARED_POLICY_REFERENCE'), false)
  const deadline = Date.now() + 3000
  while (true) {
    const saved = JSON.parse(await readFile(file, 'utf8'))
    if (saved.ticketMessages?.length === 2 && saved.ticketMessageReads?.some(r => r.lastReadSeq === 1) && saved.issueBundles?.some(b => b.id === bundle.id && b.status === 'dispatched')) break
    if (Date.now() > deadline) throw Error('chat snapshot was not persisted')
    await new Promise(resolve => setTimeout(resolve, 30))
  }
  const exited = once(child, 'exit'); child.kill(); await exited
  await launch(); student = await login('chat-s'); teacher = await login('chat-c')
  assert.equal((await request(`/tickets/${ticket.id}/messages`, teacher)).items.length, 1)
  assert.equal((await request(`/tickets/${ticket.id}`, teacher)).ticket.unreadMessageCount, 0)
  assert.equal((await request('/tickets', student, input, 201)).ticket.id, ticket.id)
  await request(`/tickets/${ticket.id}/messages`, student, message)
  assert.equal((await request(`/tickets/${ticket.id}/messages`, teacher)).items.length, 1)
})
