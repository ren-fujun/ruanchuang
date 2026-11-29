import { createHash } from 'node:crypto'
import webPush from 'web-push'

const portalRoles = new Set(['student', 'counselor'])
const lifetime = 5 * 60 * 1000
const sessionId = token => createHash('sha256').update(token).digest('hex')
const active = item => !!item && !item.disabled &&
  (!item.expiresAt || Date.parse(item.expiresAt) > Date.now())

function validSubscription(input) {
  if (typeof input?.endpoint !== 'string' || input.endpoint.length > 2048) return false
  if (!/^[\w-]{87}$/.test(input.keys?.p256dh || '') || !/^[\w-]{22}$/.test(input.keys?.auth || '')) return false
  try {
    const url = new URL(input.endpoint)
    const allowed = url.hostname === 'fcm.googleapis.com' ||
      url.hostname === 'updates.push.services.mozilla.com' ||
      /^[a-z0-9-]+\.notify\.windows\.com$/.test(url.hostname)
    return allowed && url.protocol === 'https:' && !url.port && !url.username && !url.password && !url.hash
  } catch { return false }
}

function alertView(note, role) {
  if (note.alertKind === 'student_high_risk' && role === 'counselor' && /^ZX[\w-]+$/.test(note.ticketId || '')) {
    return { id: note.id, kind: note.alertKind, at: note.at, path: '/counselor/tickets/' + note.ticketId }
  }
  if (note.type === 'appointment_message' && /^[\w-]+$/.test(note.appointmentId || '')) {
    const path = role === 'student' ? '/student/progress/appointments' : '/counselor/appointments'
    return { id: note.id, kind: 'appointment_message', at: note.at, path: path + '?chat=' + note.appointmentId }
  }
  return null
}

export function createNotificationAlerts({
  db, save, send = webPush.sendNotification,
  vapid = {
    subject: process.env.PUSH_VAPID_SUBJECT,
    publicKey: process.env.PUSH_VAPID_PUBLIC_KEY,
    privateKey: process.env.PUSH_VAPID_PRIVATE_KEY,
  },
}) {
  const enabled = Boolean(vapid.subject && vapid.publicKey && vapid.privateKey)
  const subscriptions = () => db.pushSubscriptions ||= []
  const remove = predicate => {
    const records = subscriptions()
    const kept = records.filter(item => !predicate(item))
    if (kept.length !== records.length) {
      db.pushSubscriptions = kept
      save()
    }
  }
  const removeSession = token => remove(item => item.sessionId === sessionId(token))

  function mount(app, requireAuth) {
    function allow(req, res, next) {
      if (!portalRoles.has(req.user.role) || req.user.mustChangePassword) return res.sendStatus(403)
      res.set('Cache-Control', 'no-store')
      next()
    }
    app.get('/api/notification-alerts', requireAuth, allow, (req, res) => {
      const since = Date.now() - lifetime
      const items = db.notifications
        .filter(note => note.userId === req.user.id && !note.read && Date.parse(note.at) >= since)
        .map(note => alertView(note, req.user.role))
        .filter(Boolean)
        .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
        .slice(0, 64)
      res.json({ items })
    })
    app.get('/api/notification-alerts/push', requireAuth, allow, (req, res) => {
      res.json({ publicKey: enabled ? vapid.publicKey : null })
    })
    app.post('/api/notification-alerts/push', requireAuth, allow, (req, res) => {
      if (!enabled) return res.status(503).json({ message: '此部署尚未启用后台通知。' })
      if (!validSubscription(req.body)) return res.status(400).json({ message: '浏览器的通知订阅无效或不受支持。' })
      const { endpoint, keys: { p256dh, auth } } = req.body
      const record = { endpoint, keys: { p256dh, auth }, userId: req.user.id, sessionId: sessionId(req.headers.authorization.slice(7)) }
      remove(item => item.endpoint === endpoint)
      const current = subscriptions().filter(item => item.userId === req.user.id)
      if (current.length >= 8) remove(item => item === current[0])
      subscriptions().push(record)
      save()
      res.json({ ok: true })
    })
    app.delete('/api/notification-alerts/push', requireAuth, allow, (req, res) => {
      remove(item => item.userId === req.user.id && item.endpoint === req.body?.endpoint)
      res.json({ ok: true })
    })
  }

  function publish(note) {
    if (!enabled) return
    const user = db.users.find(person => person.id === note.userId)
    if (!active(user) || user.mustChangePassword || !portalRoles.has(user.role)) return
    const alert = alertView(note, user.role)
    if (!alert) return
    const activeSessions = new Set(db.sessions.filter(session => session.userId === user.id && active(session)).map(session => sessionId(session.token)))
    remove(item => item.userId === user.id && !activeSessions.has(item.sessionId))
    for (const record of subscriptions()) {
      if (record.userId !== user.id) continue
      const { endpoint, keys } = record
      void Promise.resolve().then(() => send({ endpoint, keys }, JSON.stringify(alert), {
        vapidDetails: vapid, TTL: 3600, urgency: alert.kind === 'student_high_risk' ? 'high' : 'normal', timeout: 5000,
      })).catch(error => {
        if ([404, 410].includes(error.statusCode)) remove(item => item === record)
        else console.warn('WEB_PUSH_DELIVERY_FAILED', Number(error.statusCode) || 'network')
      })
    }
  }

  return { mount, publish, removeSession }
}
