import { rememberDraft } from './ai/draft-observations.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import express from 'express'
import { once } from 'node:events'
import { mountTicketChat, ticketChatFields, resolveTicketCounselor } from './ticket-chat.js'
import { mountTicketDraft, prepareTicketHandoff, createTicketCreationCoordinator } from './ticket-handoff.js'

async function fixture(t) {
  const db = { users: [
    { id: 's', role: 'student', name: '学生', counselorIds: ['c'] },
    { id: 'other', role: 'student', counselorIds: ['c'] },
    { id: 'c', role: 'counselor', name: '负责老师', studentIds: ['s', 'other'] },
    { id: 'c2', role: 'counselor', name: '其他老师', studentIds: ['s'] },
    ...['mentor', 'academic', 'logistics'].map(role => ({ id: role, role })),
  ], tickets: [{ id: 't', studentId: 's', chatCounselorId: 'c', status: 'pending_review', updatedAt: 'unchanged', version: 7, timeline: [] }], notifications: [], appointments: [] }
  let clock = 100000, saves = 0
  const app = express(); app.use(express.json())
  const requireAuth = (req, res, next) => { req.user = db.users.find(u => u.id === req.header('x-user')); req.user ? next() : res.status(401).json({ message: 'auth' }) }
  mountTicketChat(app, { db, save: () => saves++, requireAuth, now: () => clock })
  mountTicketDraft(app, { db, requireAuth })
  const server = app.listen(0, '127.0.0.1'); await once(server, 'listening')
  t.after(() => new Promise(resolve => server.close(resolve)))
  async function request(url, user = 's', body) {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api${url}`, { method: body === undefined ? 'GET' : 'POST', headers: { 'content-type': 'application/json', 'x-user': user }, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(3000) })
    return { status: response.status, body: await response.json() }
  }
  const send = (id, text = '学生私密消息', user = 's') => request('/tickets/t/messages', user, { text, clientMessageId: `message-${id}` })
  return { db, request, send, advance: () => clock += 60001, saves: () => saves }
}

test('unique counselor is automatic; missing or ambiguous relationships require administrator repair', async t => {
  const f = await fixture(t), ticket = f.db.tickets[0], student = f.db.users[0]
  assert.equal(resolveTicketCounselor(f.db, student), 'c')
  for (const actor of ['other', 'c2', 'mentor', 'academic', 'logistics']) assert.equal((await f.request('/tickets/t/messages', actor)).status, 404)
  ticket.chatCounselorId = null
  assert.equal(ticketChatFields(f.db, ticket, student).chatCounselorId, 'c')
  assert.equal((await f.request('/tickets/t/messages', 'c')).status, 200)
  assert.equal((await f.send(1)).status, 201)
  assert.equal(ticket.chatCounselorId, 'c')
  student.counselorIds.push('c2')
  assert.equal(resolveTicketCounselor(f.db, student), null)
  assert.equal((await f.send(2)).body.code, 'COUNSELOR_RELATION_AMBIGUOUS')
  assert.equal((await f.request('/tickets/t/messages', 'c')).status, 404)
  f.db.users[0].counselorIds = []
  assert.equal((await f.request('/tickets/t/messages', 'c')).status, 404)
  assert.equal((await f.send(2)).body.code, 'COUNSELOR_UNAVAILABLE')
  assert.equal((await f.request('/tickets/t/messages')).status, 200)
})

test('concurrent retries are unique, notifications coalesce, chat leaves business state untouched', async t => {
  const f = await fixture(t), original = structuredClone(f.db.tickets[0])
  const responses = await Promise.all(Array.from({ length: 5 }, () => f.send(1)))
  assert.equal(responses.filter(r => r.status === 201).length, 1)
  assert.equal(f.db.ticketMessages.length, 1)
  assert.equal((await f.send(1, '不同内容')).status, 409)
  await f.send(2)
  assert.equal(f.db.notifications.length, 1)
  assert.equal(f.db.notifications[0].userId, 'c')
  assert.equal(JSON.stringify(f.db.notifications).includes('学生私密消息'), false)
  assert.deepEqual(f.db.tickets[0], original)
  assert.equal((await f.request('/tickets/t/messages', 'c')).body.lastReadSeq, 0)
  assert.equal(ticketChatFields(f.db, original, f.db.users[2]).unreadMessageCount, 2)
  f.db.notifications[0].read = true
  assert.equal(ticketChatFields(f.db, original, f.db.users[2]).unreadMessageCount, 2)
  await f.send(3)
  assert.equal(f.db.notifications.length, 2)
})

test('pagination, increment cursors and read positions preserve order without clearing on GET', async t => {
  const f = await fixture(t)
  for (let i = 1; i <= 5; i++) await f.send(i)
  const latest = (await f.request('/tickets/t/messages?limit=2', 'c')).body
  assert.deepEqual(latest.items.map(m => m.seq), [4, 5]); assert.equal(latest.hasMore, true)
  assert.deepEqual((await f.request('/tickets/t/messages?beforeSeq=4&limit=2', 'c')).body.items.map(m => m.seq), [2, 3])
  assert.deepEqual((await f.request('/tickets/t/messages?afterSeq=0&limit=2', 'c')).body.items.map(m => m.seq), [1, 2])
  for (const query of ['beforeSeq=2&afterSeq=0', 'limit=101', 'limit=0', 'afterSeq=NaN', 'beforeSeq=-1']) assert.equal((await f.request('/tickets/t/messages?' + query)).status, 400)
  assert.equal((await f.request('/tickets/t/messages/read', 'c', { lastReadSeq: 99 })).status, 400)
  assert.equal((await f.request('/tickets/t/messages/read', 'c', { lastReadSeq: 3 })).body.unreadMessageCount, 2)
  assert.equal((await f.request('/tickets/t/messages/read', 'c', { lastReadSeq: 1 })).body.lastReadSeq, 3)
  assert.equal(f.db.notifications[0].read, false)
})

test('completed is read-only, replay remains harmless, and rate limit excludes retries', async t => {
  const f = await fixture(t)
  await f.send(1)
  f.db.tickets[0].status = 'completed'
  assert.equal((await f.send(2)).body.code, 'TICKET_COMPLETED')
  assert.equal((await f.send(1)).status, 200)
  f.db.tickets[0].status = 'pending_review'
  for (let i = 2; i <= 30; i++) assert.equal((await f.send(i)).status, 201)
  assert.equal((await f.send(1)).status, 200)
  assert.equal((await f.send(31)).status, 429)
  f.advance(); assert.equal((await f.send(31)).status, 201)
  f.db.users[2].expiresAt = '2000-01-01'
  assert.equal((await f.send(32)).body.code, 'COUNSELOR_UNAVAILABLE')
})

test('appointment links require same student and counselor and never reassign another ticket', async t => {
  const f = await fixture(t)
  f.db.appointments.push({ id: 'ok', studentId: 's', counselorId: 'c', status: 'scheduled' }, { id: 'wrong-s', studentId: 'other', counselorId: 'c' }, { id: 'wrong-c', studentId: 's', counselorId: 'c2' }, { id: 'taken', studentId: 's', counselorId: 'c', ticketId: 'another' })
  for (const id of ['wrong-s', 'wrong-c']) assert.equal((await f.request('/tickets/t/appointments', 's', { appointmentId: id })).status, 400)
  assert.equal((await f.request('/tickets/t/appointments', 's', { appointmentId: 'taken' })).status, 409)
  assert.equal((await f.request('/tickets/t/appointments', 's', { appointmentId: 'ok' })).status, 200)
  assert.equal(f.db.appointments[0].ticketId, 't')
  assert.equal((await f.request('/tickets/t/appointments', 'c2', { appointmentId: 'ok' })).status, 404)
  assert.equal(f.db.tickets[0].status, 'pending_review')
})

test('handoff shares only selected server citations and keeps urgent warning and ownership', async t => {
  const f = await fixture(t), user = f.db.users[0]
  f.db.aiConsultations = [{ id: 'session', userId: 's', turns: [{ text: '学生提出的原始问题', result: { topic: '综测咨询', studentSummary: '学生确认前的草稿', action: 'urgent_handoff', citations: [{ id: 'cite', title: '政策', source: 'https://example.edu/policy', excerpt: '不应自动分享的全文', internal: 'hidden' }] } }] }]
  assert.equal((await f.request('/ai/consult/session/ticket-draft', 'other', { turn: 1 })).status, 404)
  assert.equal((await f.request('/ai/consult/session/ticket-draft', 'c', { turn: 1 })).status, 403)
  const draft = (await f.request('/ai/consult/session/ticket-draft', 's', { turn: 1 })).body.item
  assert.equal(draft.urgent, true); assert.ok(draft.warning.includes('不要等待'))
  const input = { consultationSessionId: 'session', consultationTurn: 1, description: '我确认分享的问题描述', shareCitationIds: ['cite'] }
  const snapshot = prepareTicketHandoff(f.db, user, input)
  assert.equal(snapshot.policyReferences[0].excerpt, undefined)
  assert.throws(() => prepareTicketHandoff(f.db, user, { ...input, shareCitationIds: ['fake'] }), { code: 'INVALID_CITATIONS' })
  assert.throws(() => prepareTicketHandoff(f.db, user, { ...input, citations: [] }), { code: 'UNTRUSTED_CITATIONS' })
  assert.equal(prepareTicketHandoff(f.db, user, { ...input, shareCitationIds: undefined }).policyReferences.length, 0)
  f.db.ticketConsultations = [{ ...snapshot, ticketId: 't' }]
  assert.ok(ticketChatFields(f.db, f.db.tickets[0], f.db.users[2]).consultationSnapshot)
  assert.equal(ticketChatFields(f.db, f.db.tickets[0], f.db.users[3]).consultationSnapshot, undefined)
  f.db.aiConsultations[0].turns.push({ text: '更新', result: {} })
  assert.equal((await f.request('/ai/consult/session/ticket-draft', 's', { turn: 1 })).status, 409)
})

test('ticket creation coordinator merges async retries, persists idempotency and frees failed requests', async () => {
  const db = { tickets: [] }, run = createTicketCreationCoordinator({ db, save() {} }), user = { id: 's' }, body = { clientRequestId: 'request-123', description: '问题描述' }
  let release, calls = 0
  const gate = new Promise(resolve => { release = resolve })
  const create = async () => { calls++; await gate; const ticket = { id: 't', studentId: 's' }; db.tickets.push(ticket); return ticket }
  const first = run(user, body, create), second = run(user, { ...body }, create)
  await assert.rejects(run(user, { ...body, description: '另一问题' }, create), { code: 'REQUEST_ID_CONFLICT' })
  release(); const results = await Promise.all([first, second]); assert.equal(calls, 1); assert.equal(results[0].id, results[1].id)
  const restarted = createTicketCreationCoordinator({ db, save() {} })
  assert.equal((await restarted(user, body, create)).id, 't'); assert.equal(calls, 1)
  await assert.rejects(restarted(user, { ...body, description: '其他' }, create), { code: 'REQUEST_ID_CONFLICT' })
  await assert.rejects(run(user, { clientRequestId: 'fail-12345' }, async () => { throw Error('failed') }), /failed/)
  assert.equal((await run(user, { clientRequestId: 'fail-12345' }, async () => ({ id: 'ok' }))).id, 'ok')
})


test('AI provenance is counted only after manual message persistence, with retry idempotency',async t=>{const f=await fixture(t),ticket=f.db.tickets[0];rememberDraft(f.db,{traceId:'draft-trace',actorId:'c',ticket,draft:'建议核对当期通知。',inputVersion:'v',engine:'source-extract-fallback',now:100000});assert.equal(f.db.counselorAssistantEvents,undefined);const body={text:'建议核对当期通知。',clientMessageId:'ai-manual-send-001',assistantTraceId:'draft-trace'};assert.equal((await f.request('/tickets/t/messages','c',body)).status,201);assert.equal((await f.request('/tickets/t/messages','c',body)).status,200);assert.equal(f.db.counselorAssistantEvents.filter(x=>x.event==='assistant.sent').length,1);assert.equal(f.db.counselorAssistantEvents[0].engine,'source-extract-fallback');assert.equal(f.db.counselorAssistantEvents.filter(x=>x.event==='assistant.accepted').length,1);assert.ok(!JSON.stringify([f.db.aiAssistantDrafts,f.db.counselorAssistantEvents]).includes(body.text))})
test('stale source and student-forged trace cannot inflate accepted count',async t=>{const f=await fixture(t),ticket=f.db.tickets[0];rememberDraft(f.db,{traceId:'draft-trace',actorId:'c',ticket,draft:'建议核对当期通知。',inputVersion:'v',now:100000});await f.request('/tickets/t/messages','s',{text:'学生补充情况',clientMessageId:'ai-student-send-001',assistantTraceId:'draft-trace'});assert.equal(f.db.counselorAssistantEvents,undefined);await f.request('/tickets/t/messages','c',{text:'老师核对后自行发送',clientMessageId:'ai-teacher-send-002',assistantTraceId:'draft-trace'});assert.equal(f.db.counselorAssistantEvents[0].sourceChanged,true);assert.equal(f.db.counselorAssistantEvents.filter(x=>x.event==='assistant.accepted').length,0)})
