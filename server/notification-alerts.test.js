import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { setImmediate } from 'node:timers/promises'
import vm from 'node:vm'
import express from 'express'
import { createNotificationAlerts } from './notification-alerts.js'

test('alert subscriptions bind to a login and deliver private payloads to the owner only', async t => {
  const users = [{ id: 'student-one', role: 'student' }, { id: 'counselor-one', role: 'counselor' }]
  const db = { users, sessions: [
    { token: 'student-session', userId: users[0].id },
    { token: 'counselor-session', userId: users[1].id },
  ], notifications: [] }
  const sent = []
  const app = express()
  app.use(express.json())
  const alerts = createNotificationAlerts({
    db,
    save() {},
    vapid: { subject: 'mailto:test@example.org', publicKey: 'mock-public', privateKey: 'mock-private' },
    send(subscription, payload, options) { sent.push({ subscription, payload: JSON.parse(payload), urgency: options.urgency }) },
  })
  alerts.mount(app, (req, res, next) => {
    const session = db.sessions.find(item => 'Bearer ' + item.token === req.headers.authorization)
    if (!session) return res.sendStatus(401)
    req.user = db.users.find(user => user.id === session.userId)
    next()
  })
  const listener = app.listen(0, '127.0.0.1')
  t.after(() => { listener.closeAllConnections(); listener.close() })
  await new Promise(resolve => listener.once('listening', resolve))
  const api = 'http://127.0.0.1:' + listener.address().port + '/api/notification-alerts'
  const call = (token, suffix = '', method = 'GET', body) => fetch(api + suffix, {
    method, headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const endpoint = 'https://fcm.googleapis.com/fcm/send/'
  const subscription = name => ({ endpoint: endpoint + name, keys: { p256dh: 'A'.repeat(87), auth: 'B'.repeat(22) } })
  assert.equal((await call('student-session', '/push', 'POST', {
    ...subscription('student'), endpoint: 'https://fcm.googleapis.com.example.org/probe',
  })).status, 400)
  assert.equal((await call('student-session', '/push', 'POST', subscription('student'))).status, 200)
  assert.equal((await call('counselor-session', '/push', 'POST', subscription('counselor'))).status, 200)

  const flagged = { id: 'n1', alertKind: 'student_high_risk', userId: users[1].id, ticketId: 'ZX100',
    at: new Date().toISOString(), read: false, title: 'private title', body: 'private details' }
  db.notifications.push(flagged)
  alerts.publish(flagged)
  await setImmediate()
  assert.equal(sent.length, 1)
  assert.equal(sent[0].urgency, 'high')
  assert.equal(sent[0].subscription.endpoint, endpoint + 'counselor')
  assert.deepEqual(sent[0].payload, {
    id: 'n1', kind: 'student_high_risk', at: flagged.at, path: '/counselor/tickets/ZX100',
  })
  assert.deepEqual(await (await call('student-session')).json(), { items: [] })
  assert.deepEqual(await (await call('counselor-session')).json(), { items: [sent[0].payload] })

  const message = { ...flagged, alertKind: undefined, type: 'appointment_message', appointmentId: 'appt-test', userId: users[0].id }
  alerts.publish(message)
  await setImmediate()
  assert.equal(sent.at(-1).payload.path, '/student/progress/appointments?chat=appt-test')
  assert.equal(sent.at(-1).urgency, 'normal')
  alerts.removeSession('student-session')
  alerts.publish(message)
  await setImmediate()
  assert.equal(sent.length, 2)
})

test('background worker shows a generic alert and opens the intended conversation', async () => {
  const handlers = new Map()
  const received = []
  const opened = []
  const worker = await readFile(new URL('../public/notification-worker.js', import.meta.url), 'utf8')
  vm.runInNewContext(worker, {
    URL,
    self: {
      location: { origin: 'https://zhixing.test' },
      registration: { async showNotification(title, options) { received.push({ title, ...options }) } },
      clients: { async matchAll() { return [] }, async openWindow(url) { opened.push(url) } },
      addEventListener(name, handler) { handlers.set(name, handler) },
    },
  })
  const run = async (name, properties) => {
    let pending
    handlers.get(name)({ ...properties, waitUntil(work) { pending = work } })
    await pending
  }
  await run('push', { data: { json: () => ({ id: 'x', kind: 'appointment_message', path: '/counselor/appointments?chat=test' }) } })
  assert.equal(received[0].body, '打开知行桥查看详情。')
  await run('notificationclick', { notification: { ...received[0], close() {} } })
  assert.deepEqual(opened, ['https://zhixing.test/counselor/appointments?chat=test'])
  await run('push', { data: { json: () => ({ id: 'y', kind: 'appointment_message', path: 'https://external.example/' }) } })
  assert.equal(received.length, 1)
})
