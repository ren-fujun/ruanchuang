import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { bTrialFixture } from '../fixtures/b-trial.mjs'
import { campusDate, campusIso, shiftDay, weekStart } from '../../server/appointment-time.mjs'

const probe = createServer().listen(0, '127.0.0.1')
await once(probe, 'listening')
const port = probe.address().port
await new Promise(resolve => probe.close(resolve))
const dir = await mkdtemp(path.join(tmpdir(), 'campus-feedback-'))
const file = path.join(dir, 'store.json')
const data = bTrialFixture()
const hygiene = '一食堂二楼档口操作台卫生问题，生熟混放'
data.departments = [{ id: 'security' }]
data.tickets.push({ ...data.tickets[0], id: 'old-hygiene', title: hygiene,
  description: hygiene, category: '安全保卫', departmentIds: ['security'], studentId: 'stu-lin' })
await writeFile(file, JSON.stringify(data))
const child = spawn(process.execPath, ['server/index.js'], {
  env: { ...process.env, PORT: String(port), ZHIHUI_DATA_FILE: file, B_DEMO: 'false', TRIAL_MODE: 'false', DEEPSEEK_API_KEY: '' },
  stdio: 'inherit', windowsHide: true,
})
const base = `http://127.0.0.1:${port}/api`
const id = () => crypto.randomUUID()
let checks = 0
async function call(url, token, body, status = 200, method = body ? 'POST' : 'GET') {
  const response = await fetch(base + url, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  })
  const result = await response.json()
  assert.equal(response.status, status, url + ' ' + JSON.stringify(result))
  checks++
  return result
}
const login = async (account, role) => (await call('/auth/login', null, { account, password: '123456', role })).token

try {
  for (let i = 0; i < 60; i++) {
    if (await fetch(base + '/health').then(r => r.ok).catch(() => false)) break
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  const student = await login('20230118', 'student')
  const outsideStudent = await login('graduate', 'student')
  const counselor = await login('chenyuan', 'counselor')
  const mentor = await login('mentor', 'mentor')
  const academic = await login('academic', 'academic')
  const { departments } = await call('/departments', counselor)
  assert.deepEqual(departments.map(item => item.id), ['dorm', 'logistics', 'office', 'it', 'psych'])
  const precheck = await call('/ai/precheck', student, { text: hygiene, category: '安全保卫', useLlm: false })
  assert.deepEqual(precheck.analysis.suggestedDepartments, ['logistics'])
  assert.equal(precheck.analysis.category, '餐饮服务')
  assert.ok(precheck.outsideQueue && !precheck.needsTicket && precheck.answer.includes('后勤'))
  await call('/tickets', student, { description: hygiene }, 422)
  await call('/repairs', student, { description: hygiene, requestId: id() }, 422)
  await call('/tickets/old-hygiene', counselor, undefined, 403)
  await call('/issue-bundles', counselor, { ticketIds: ['old-hygiene'] }, 403)
  await call('/tickets/old-hygiene', student)
  const leak = await call('/b/assistant', student, { text: '宿舍漏水怎么办' })
  assert.equal(leak.next.path, '/student/repairs/new')
  assert.match(leak.answer, /楼栋.*房间/)
  assert.match(leak.answer, /4 小时/)
  const follow = await call('/b/assistant', student, { text: '怎么办', conversationId: leak.conversationId })
  assert.equal(follow.topic, 'leak')
  const failed = await call('/b/assistant', student, { text: '补救无效', conversationId: leak.conversationId })
  assert.equal(failed.next.path, '/student/repairs')
  assert.match(failed.answer, /提出一次异议/)
  assert.match((await call('/b/assistant', student, { text: '宿舍作息时间是几点' })).answer, /宿管值班室/)
  assert.equal((await call('/b/assistant', student, { text: '有点事情说不清' })).action, 'handoff')

  const day = shiftDay(campusDate(), 3)
  const range = (start, end) => ({ startsAt: campusIso(day, start), endsAt: campusIso(day, end) })
  const publish = { slots: [range(480, 500), range(500, 530)], requestId: id() }
  const { items: slots } = await call('/appointments/slots', counselor, publish, 201)
  assert.equal(slots.length, 2)
  assert.equal((await call('/appointments/slots', counselor, publish, 201)).items[0].id, slots[0].id)
  await call('/appointments/slots', counselor, { slots: [range(490, 510)], requestId: id() }, 409)
  const url = '/appointments/slots?week=' + weekStart(day)
  assert.ok((await call(url, student)).items.some(item => item.id === slots[0].id && item.available))
  assert.ok(!(await call(url, outsideStudent)).items.some(item => item.id === slots[0].id))
  await call('/appointments', outsideStudent, { slotId: slots[0].id, topic: '权限测试', requestId: id() }, 403)
  const { item: adjusted } = await call('/appointments/slots/' + slots[0].id, counselor,
    { action: 'update', ...range(480, 495), version: slots[0].version, requestId: id() }, 200, 'PATCH')
  const payload = { slotId: adjusted.id, version: adjusted.version, topic: '课表咨询', requestId: id() }
  const { item: booking } = await call('/appointments', student, payload, 201)
  assert.equal((await call('/appointments', student, payload, 201)).item.id, booking.id)
  await call('/appointments', student, { ...payload, requestId: id() }, 409)
  assert.equal((await call(url, student)).items.find(item => item.id === adjusted.id).status, 'booked')
  assert.ok((await call('/appointments', counselor)).items.some(item => item.id === booking.id))
  await call('/appointments/' + booking.id + '/cancel', student, { requestId: id(), version: booking.version, reason: '安排变更' })
  assert.equal((await call(url, student)).items.find(item => item.id === adjusted.id).status, 'available')

  const collab = '/b/cases/case-demo/collaboration'
  const schedule = [
    { at: campusIso(day, 595), ownerId: 'mentor-demo', title: '联系学生', status: 'planned' },
    { at: campusIso(day, 695), ownerId: 'cou-chen', title: '确认安排', status: 'planned' },
  ]
  await call(collab, mentor, { action: 'propose', version: 1, assigneeId: 'cou-chen',
    items: [{ ...schedule[0], ownerId: 'mentor-other' }], requestId: id() }, 400)
  const { item: proposed } = await call(collab, mentor, { action: 'propose', version: 1,
    assigneeId: 'cou-chen', items: schedule, requestId: id() })
  assert.equal(proposed.collaboration.items.length, 2)
  const { item: agreed } = await call(collab, counselor, { action: 'accept', version: proposed.version, requestId: id() })
  const update = { action: 'update_item', itemId: agreed.collaboration.items[0].id, status: 'in_progress', version: agreed.version }
  await call(collab, counselor, { ...update, requestId: id() }, 403)
  const { item: updated } = await call(collab, mentor, { ...update, requestId: id() })
  assert.equal(updated.collaboration.items[0].status, 'in_progress')
  assert.equal((await call('/b/cases', academic)).items[0].collaboration.items, undefined)

  console.log(`PASS ${checks} API requests: department scope, hygiene routing, AI follow-ups, schedule and appointments`)
} finally {
  if (child.exitCode === null) {
    child.kill()
    await once(child, 'exit')
  }
}
