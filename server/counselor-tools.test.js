import test from 'node:test'
import assert from 'node:assert/strict'
import express from 'express'
import { once } from 'node:events'
import { mountPersonalProfile, personalProfile } from './ai/personal-profile.js'
import { mountPolicySearch } from './ai/policy-search.js'
import { counselorCalendar, mountCounselorCalendar, nextFollowUpTime } from './counselor-calendar.js'
import { campusDate, campusIso, shiftDay } from './appointment-time.mjs'
import { createConsultService } from './ai/consult.js'
import { generateWorkspace } from './ai/workspace-assistant.js'

const teacher = { id: 'c1', role: 'counselor', studentIds: ['s1'], school: '合成学校', college: '学院甲' }
const peer = { ...teacher, id: 'c2', studentIds: [] }
const student = { id: 's1', role: 'student', counselorIds: [teacher.id], school: '合成学校', college: '学院甲', grade: '2025' }
const day = campusDate()
const startsAt = campusIso(day, 9 * 60), endsAt = campusIso(day, 9 * 60 + 30)
const policy = { id: 'valid', title: '示例学籍条款', excerpt: '正式条款的逐字摘录。', scope: { school: '合成学校', college: '学院甲', grades: ['2025'] }, source: 'https://example.org/policy', reviewed: true }
const prefs = { enabled: true, focus: 'appointment', style: 'warm', playbooks: [{ area: 'appointment', text: '先整理面谈议题' }], version: 0 }

async function withApp(t) {
  const db = {
    users: [teacher, peer, student], tickets: [],
    appointments: [{ id: 'booking', counselorId: teacher.id, studentId: student.id, topic: '合成约谈', status: 'scheduled', startsAt, endsAt }],
  }
  const app = express()
  app.use(express.json())
  const requireAuth = (req, res, next) => {
    req.user = db.users.find(u => u.id === req.header('x-test-user'))
    return req.user ? next() : res.sendStatus(401)
  }
  mountPersonalProfile(app, { db, save() {}, requireAuth })
  mountCounselorCalendar(app, { db, save() {}, requireAuth })
  let lookup
  mountPolicySearch(app, { requireAuth, retrieve: async (_q, options) => {
    lookup = options
    return { engine: 'bm25-baseline', citations: [
      { ...policy, id: 'wrong-cohort', scope: { ...policy.scope, grades: ['2024'] } },
      { ...policy, id: 'withdrawn', reviewed: false }, { ...policy, id: 'retired', retired: true },
      { ...policy, id: 'historical', effectiveUntil: campusIso(shiftDay(day, -1), 0) },
      { ...policy, id: 'reference', referenceOnly: true }, policy,
    ] }
  } })
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => { server.closeAllConnections(); return new Promise(resolve => server.close(resolve)) })
  const call = (path, id, method = 'GET', body) => fetch('http://127.0.0.1:' + server.address().port + '/api' + path,
    { method, headers: { 'x-test-user': id, 'content-type': 'application/json' }, body: JSON.stringify(body) })
  return { db, call, lookup: () => lookup }
}

test('personal profiles are scoped, revision checked and excluded from stored student chat history', async t => {
  const { db, call } = await withApp(t)
  const saved = await call('/ai/personal-profile', student.id, 'PUT', { ...prefs, userId: teacher.id })
  assert.equal(saved.status, 200)
  assert.equal((await saved.json()).version, 1)
  assert.equal((await (await call('/ai/personal-profile', teacher.id)).json()).enabled, false)
  assert.equal((await call('/ai/personal-profile', student.id, 'PUT', prefs)).status, 409)
  const service = createConsultService({ db, save() {}, retrieve: async () => ({ citations: [] }), generate: async () => ({ ok: false }) })
  const result = await service.consult(student, { text: '怎么预约辅导员？' })
  assert.equal(result.personalNote, prefs.playbooks[0].text)
  assert.equal(db.aiConsultations[0].turns[0].result.personalNote, undefined)
  await call('/ai/personal-profile', student.id, 'PUT', { ...prefs, enabled: false, playbooks: [], version: 1 })
  assert.equal(personalProfile(db, student.id).enabled, false)
})

test('calendar combines private schedules and current authorized bookings without cross-account access', async t => {
  const { db, call } = await withApp(t)
  const fields = { title: '我的虚构班会', startsAt, endsAt }
  const made = await call('/counselor/calendar', teacher.id, 'POST', fields)
  assert.equal(made.status, 201)
  const { item } = await made.json()
  assert.deepEqual(counselorCalendar(db, teacher, day, 1).map(event => event.kind).sort(), ['appointment', 'personal'])
  assert.deepEqual((await (await call('/counselor/calendar?day=' + day, peer.id)).json()).items, [])
  assert.equal((await call('/counselor/calendar', student.id)).status, 403)
  assert.equal((await call('/counselor/calendar/' + item.id, peer.id, 'PATCH', fields)).status, 404)
  assert.equal((await call('/counselor/calendar/' + item.id, teacher.id, 'PATCH', { ...fields, version: 0 })).status, 409)
  assert.equal((await call('/counselor/calendar/' + item.id, teacher.id, 'DELETE', { version: 1 })).status, 200)
  const todo = await call('/counselor/calendar', teacher.id, 'POST', { title: '当日待办', todo: true, allDay: true,
    startsAt: campusIso(day, 0), endsAt: campusIso(shiftDay(day, 1), 0) })
  assert.equal(todo.status, 201)
  const todoEntry = (await todo.json()).item
  assert.equal((await call('/counselor/calendar/' + todoEntry.id + '/completion', peer.id, 'PATCH', { done: true, version: 1 })).status, 404)
  assert.equal((await call('/counselor/calendar/' + todoEntry.id + '/completion', teacher.id, 'PATCH', { done: true, version: 1 })).status, 200)
  assert.equal(counselorCalendar(db, teacher, day, 1).find(entry => entry.id === todoEntry.id).done, true)
  db.users[2] = { ...student, counselorIds: [] }
  assert.ok(counselorCalendar(db, teacher, day, 1).every(entry => entry.kind !== 'appointment'))
})

test('policy lookup returns only reviewed in-scope excerpts and does not take a student grade override', async t => {
  const { call, lookup } = await withApp(t)
  const response = await call('/ai/policy-search?q=' + encodeURIComponent('学籍条款') + '&grade=2024', student.id)
  assert.equal(response.status, 200)
  const result = await response.json()
  assert.equal(lookup().mode, 'lexical')
  assert.equal(lookup().scope.grade, '2025')
  assert.deepEqual(result.items.map(item => item.id), ['valid'])
  assert.equal(result.items[0].excerpt, policy.excerpt)
})

test('today brief includes real calendar items, preserves urgent order and suggests a free time without saving it', async t => {
  const { db, call } = await withApp(t)
  await call('/ai/personal-profile', teacher.id, 'PUT', prefs)
  const personalStart = campusIso(day, 8 * 60)
  const personalEnd = campusIso(day, 9 * 60)
  db.counselorCalendar = [{ id: 'first', counselorId: teacher.id, title: '虚构备课', startsAt: personalStart, endsAt: personalEnd, version: 1 }]
  assert.equal(nextFollowUpTime(db, teacher, Date.parse(campusIso(day, 7 * 60))).startsAt, endsAt)
  db.tickets = [
    { id: 'routine', studentId: student.id, status: 'pending_review', title: '虚构待审核' },
    { id: 'urgent', studentId: student.id, status: 'pending_review', risk: 'high', title: '虚构高风险' },
  ]
  const brief = await generateWorkspace({
    db, actor: teacher, text: '请整理我的待办，列出需要我处理的事项。',
    retrieve() { assert.fail('A day brief does not use policy search') },
    generate() { assert.fail('A day brief does not depend on external generation') },
  })
  assert.equal(brief.engine, 'worklist')
  assert.equal(brief.workItems[0].id, 'urgent')
  assert.equal(brief.workItems[0].scheduleHref, undefined)
  assert.equal(brief.personalization.playbook.text, prefs.playbooks[0].text)
  assert.deepEqual(brief.calendarItems.map(item => item.title), ['虚构备课', '合成约谈'])
  assert.equal(db.counselorCalendar.length, 1)
})
