import { hashPassword } from './trial-auth.js'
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
    { id: 'chat-s2', role: 'student', counselorIds: ['chat-c2'] },
    { id: 'chat-c', role: 'counselor', studentIds: ['chat-s', 'chat-multi'] },
    { id: 'chat-c2', role: 'counselor', studentIds: ['chat-s', 'chat-multi', 'chat-s2'] },
    { id: 'chat-log', role: 'logistics' },
    { id: 'chat-mentor', role: 'mentor' },
    { id: 'chat-academic', role: 'academic' },
  ].map(user => ({ ...user, account: user.id, name: user.id, college: '虚构学院', password: 'test-only-password' })))
  const startsAt = new Date(Math.ceil((Date.now() + 3600000) / 300000) * 300000).toISOString(), endsAt = new Date(Date.parse(startsAt) + 3600000).toISOString()
  db.appointmentSlots = [{ id: 'slot-c', counselorId: 'chat-c', startsAt, endsAt }, { id: 'slot-c2', counselorId: 'chat-c2', startsAt, endsAt }]
  db.aiConsultations = [{ id: 'source-session', userId: 'chat-s', turns: [{ text: '原始问题', result: { topic: '综测复核', studentSummary: '待确认的描述', action: 'handoff', citations: [{ id: 'policy-cite', title: 'ONLY_SHARED_POLICY_REFERENCE', source: 'https://example.edu/policy', excerpt: 'PRIVATE_FULL_SOURCE' }] } }] }]
  db.tickets.push({ ...structuredClone(db.tickets[0]), id: 'chat-completed', studentId: 'chat-s', studentName: 'chat-s', status: 'completed', chatCounselorId: 'chat-c' })
  await writeFile(file, JSON.stringify(db, (key, value) => key === "users" && Array.isArray(value) ? value.map(({password, ...user}) => password ? {...user, passwordHash: hashPassword(password)} : user) : value))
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
  async function request(url, token, body, expected = 200, method = 'POST') {
    const response = await fetch(base + url, { method: body === undefined ? 'GET' : method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(4000) })
    const result = await response.json(); assert.equal(response.status, expected, url + ': ' + JSON.stringify(result)); return result
  }
  async function login(account) { return (await request('/auth/login', null, { account, password: 'test-only-password' })).token }
  await launch()
  let student = await login('chat-s'), teacher = await login('chat-c')
  const otherTeacher = await login('chat-c2'), multi = await login('chat-multi'), none = await login('chat-none')
  const student2 = await login('chat-s2')
  const own2 = (await request('/tickets', student2, { description: '第二位学生独立的课程咨询诉求', clientRequestId: 'scope-second-student' }, 201)).ticket
  const secondList = await request('/tickets', otherTeacher)
  assert.deepEqual(secondList.tickets.map(item => item.id), [own2.id])
  assert.equal(secondList.counts.all, 1)
  await request(`/tickets/${own2.id}`, teacher, undefined, 403)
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
  await request(`/tickets/${ticket.id}`, otherTeacher, undefined, 403)
  assert.equal(JSON.stringify(await request('/tickets', otherTeacher)).includes('ONLY_SHARED_POLICY_REFERENCE'), false)
  assert.equal((await request('/tickets?q=' + ticket.id, otherTeacher)).counts.all, 1)
  assert.equal((await request('/tickets?q=' + ticket.id, otherTeacher)).tickets.length, 0)
  assert.equal((await request('/tickets', teacher)).tickets.some(item => item.id === own2.id), false)
  assert.equal(JSON.stringify(await request('/counselor/dashboard', otherTeacher)).includes(ticket.id), false)
  await request(`/tickets/${ticket.id}/messages`, otherTeacher, { text: '禁止越权消息', clientMessageId: 'forbidden-scope' }, 403)
  await request(`/tickets/${ticket.id}/ai-summary`, otherTeacher, {}, 403)
  await request(`/tickets/${ticket.id}/ai-reply-draft`, otherTeacher, {}, 403)
  await request(`/tickets/${ticket.id}/review`, otherTeacher, { departmentIds: ['logistics'] }, 403)
  await request(`/tickets/${ticket.id}/progress`, otherTeacher, { action: 'accept' }, 403, 'PATCH')

  await request(`/tickets/${ticket.id}/messages`, otherTeacher, undefined, 403)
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
  // Direct consultation resolution must not require routing to an unrelated department.
  const direct = (await request('/tickets', student, { description: '我的政策咨询已与老师沟通，需要预约核对后确认结果', clientRequestId: 'direct-closure-request' }, 201)).ticket
  assert.equal((await request(`/tickets/${direct.id}`, teacher)).permissions.canResolveDirectly, true)
  await request(`/tickets/${direct.id}`, otherTeacher, undefined, 403)
  await request(`/tickets/${direct.id}/progress`, otherTeacher, { action: 'resolve', result: '其他老师不能直接结束', expectedUpdatedAt: direct.updatedAt }, 403, 'PATCH')
  await request(`/tickets/${direct.id}/progress`, teacher, { action: 'resolve', result: '核对完成', expectedUpdatedAt: 'stale' }, 409, 'PATCH')
  await request(`/tickets/${direct.id}/messages`, student, { text: '老师我想进一步核对', clientMessageId: 'direct-student-msg' }, 201)
  await request(`/tickets/${direct.id}/messages`, teacher, { text: '可以预约后核对具体项目', clientMessageId: 'direct-teacher-msg' }, 201)
  let directAppointment = (await request('/appointments', student, { topic: '复核沟通', minutes: 15, slotIds: ['slot-c'], requestId: 'direct-appointment', ticketId: direct.id }, 201)).item
  const batch = await request('/appointments/batch', teacher, { slotId: 'slot-c' })
  directAppointment = batch.items.find(item => item.id === directAppointment.id)
  assert.equal(directAppointment.status, 'scheduled')
  const outcomeDraft = (await request(`/appointments/${directAppointment.id}/outcome-draft`, teacher, { notes: '核对学生问题；说明正式办理渠道', version: directAppointment.version })).item
  assert.equal(outcomeDraft.engine, 'original-notes')
  await request(`/appointments/${directAppointment.id}/complete`, teacher, { version: directAppointment.version, outcome: outcomeDraft.draft }, 200, 'PATCH')
  assert.equal((await request(`/tickets/${direct.id}`, student)).ticket.status, 'pending_review')
  await request(`/tickets/${direct.id}/progress`, teacher, { action: 'resolve', result: '已完成咨询与面谈核对，请学生确认是否解决', expectedUpdatedAt: direct.updatedAt }, 200, 'PATCH')
  const proposed = (await request(`/tickets/${direct.id}`, student)).ticket
  assert.equal(proposed.status, 'awaiting_confirm')
  await request(`/tickets/${direct.id}/reopen`, student, { text: '仍有一个具体问题需要继续核对', expectedUpdatedAt: proposed.updatedAt, requestId: 'direct-not-resolved' })
  const reopenedDirect = (await request(`/tickets/${direct.id}`, student)).ticket
  assert.equal(reopenedDirect.status, 'pending_review'); assert.equal(reopenedDirect.resolutionMode, undefined)
  await request(`/tickets/${direct.id}/progress`, teacher, { action: 'resolve', result: '继续核对后已答复，请学生再次确认', expectedUpdatedAt: reopenedDirect.updatedAt }, 200, 'PATCH')
  await request(`/tickets/${direct.id}/confirm`, student, { score: 5, comment: '问题已解答' })
  const closed = (await request(`/tickets/${direct.id}`, student)).ticket
  assert.equal(closed.status, 'completed'); assert.deepEqual(closed.departmentIds, [])
  await request(`/tickets/${direct.id}/messages`, student, { text: '完成后只读', clientMessageId: 'direct-closed-msg' }, 409)
  assert.equal((await request('/notifications', teacher)).notifications.some(note => note.ticketId === direct.id && note.title === '学生确认办结'), true)
  assert.equal((await request('/notifications', otherTeacher)).notifications.some(note => note.ticketId === direct.id && note.title === '学生确认办结'), false)
  const completed = (await request('/tickets/chat-completed', student)).ticket
  await request('/tickets/chat-completed/messages', student, { text: '完成后不可发送', clientMessageId: 'completed-message' }, 409)
  await request('/tickets/chat-completed/reopen', student, { text: '我的问题仍未解决请老师继续处理', expectedUpdatedAt: completed.updatedAt, requestId: 'reopen-completed-chat' })
  await request('/tickets/chat-completed/messages', student, { text: '重新打开后可继续交流', clientMessageId: 'reopened-message' }, 201)
  // The department view must not contain either chat text or the shared consultation snapshot.
  const bundle = (await request('/issue-bundles', teacher, { ticketIds: [ticket.id], note: '' }, 201)).bundle
  assert.equal((await request(`/tickets/${ticket.id}`, teacher)).permissions.canResolveDirectly, false)
  await request(`/tickets/${ticket.id}/progress`, teacher, { action: 'resolve', result: '不得绕过问题包结束', expectedUpdatedAt: ticket.updatedAt }, 409, 'PATCH')
  await request(`/issue-bundles/${bundle.id}/dispatch`, teacher, { version: 1, recipientId: 'chat-log', departmentId: 'logistics', note: '' })
  await request(`/tickets/${ticket.id}/urge-student`, student, { note: '想了解办理进度' })
  assert.equal((await request('/notifications', teacher)).notifications.some(note => note.ticketId === ticket.id && note.title === '学生催办提醒'), true)
  assert.equal((await request('/notifications', otherTeacher)).notifications.some(note => note.ticketId === ticket.id && note.title === '学生催办提醒'), false)
  const workOrders = JSON.stringify(await request('/logistics/work-orders', await login('chat-log')))
  assert.equal(workOrders.includes('PRIVATE_CHAT_TEXT_ONLY'), false); assert.equal(workOrders.includes('ONLY_SHARED_POLICY_REFERENCE'), false)
  const deadline = Date.now() + 3000
  while (true) {
    const saved = JSON.parse(await readFile(file, 'utf8'))
    if (saved.ticketMessages?.length === 4 && saved.ticketMessageReads?.some(r => r.lastReadSeq === 1) && saved.issueBundles?.some(b => b.id === bundle.id && b.status === 'dispatched') && saved.tickets.some(item => item.id === direct.id && item.status === 'completed')) break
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
  // Keep the stale teacher roster and historical owner, revoke only the student's relationship.
  // Restart from the isolated file so real authorization paths see the change.
  const stopped = once(child, 'exit'); child.kill(); await stopped
  const revoked = JSON.parse(await readFile(file, 'utf8'))
  revoked.users.find(user => user.id === 'chat-s').counselorIds = ['chat-c2']
  await writeFile(file, JSON.stringify(revoked))
  await launch(); teacher = await login('chat-c')
  const reassignedTeacher = await login('chat-c2')
  for (const actor of [teacher, reassignedTeacher]) {
    await request(`/tickets/${ticket.id}`, actor, undefined, 403)
    await request(`/tickets/${ticket.id}/messages`, actor, undefined, 403)
    await request(`/tickets/${ticket.id}/ai-summary`, actor, {}, 403)
    assert.equal((await request('/tickets', actor)).tickets.some(item => item.id === ticket.id), false)
    assert.equal(JSON.stringify(await request('/counselor/dashboard', actor)).includes(ticket.id), false)
  }
})
