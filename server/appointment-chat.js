import crypto from 'node:crypto'

const onlineFor = 60_000
const updateWait = 15_000

export function mountAppointmentChat(app, { db, save, requireAuth, items, owns, notify }) {
  const presence = new Map()
  const waiting = new Map()
  const thread = id => (db.appointmentMessages || []).filter(message => message.appointmentId === id)
  const otherId = (appointment, user) => user.id === appointment.studentId ? appointment.counselorId : appointment.studentId
  const online = id => (presence.get(id)?.until || 0) > Date.now()
  const canContact = appointment => {
    const counselor = db.users.find(person => person.id === appointment.counselorId)
    const student = db.users.find(person => person.id === appointment.studentId)
    return !!student && !student.disabled && !!counselor && !counselor.disabled && owns(counselor, appointment)
  }
  function state(appointment, user) {
    const messages = thread(appointment.id)
    const canSend = canContact(appointment)
    const peerOnline = canSend && online(otherId(appointment, user))
    const readCount = messages.filter(message => message.readAt).length
    const revision = `${messages.at(-1)?.id || 'empty'}.${readCount}.${Number(peerOnline)}.${Number(canSend)}`
    return { messages, canSend, peerOnline, revision }
  }

  function conversation(req, res, next) {
    const appointment = items().find(item => item.id === req.params.id && owns(req.user, item))
    if (!appointment) return res.sendStatus(404)
    res.set('Cache-Control', 'no-store')
    next(appointment)
  }

  function messageView(message, user) {
    return {
      id: message.id, text: message.text, at: message.at, readAt: message.readAt || null,
      own: message.fromId === user.id,
      senderName: db.users.find(person => person.id === message.fromId)?.name || '参与者',
    }
  }

  function wake(id) {
    for (const respond of waiting.get(id) || []) respond()
  }

  function presenceChanged(id) {
    if (!waiting.size) return
    for (const appointment of items()) {
      if (appointment.studentId === id || appointment.counselorId === id) wake(appointment.id)
    }
  }

  app.post('/api/appointments/presence', requireAuth, (req, res) => {
    if (req.user.role !== 'student' && req.user.role !== 'counselor') return res.sendStatus(403)
    const id = req.user.id
    const wasOnline = online(id)
    clearTimeout(presence.get(id)?.timer)
    const entry = { until: Date.now() + onlineFor, timer: setTimeout(() => {
      presence.delete(id)
      presenceChanged(id)
    }, onlineFor) }
    entry.timer.unref()
    presence.set(id, entry)
    if (!wasOnline) presenceChanged(id)
    res.json({ ok: true })
  })

  app.get('/api/appointments/:id/messages', requireAuth, (req, res) => conversation(req, res, appointment => {
    const { messages, ...status } = state(appointment, req.user)
    res.json({ items: messages.map(message => messageView(message, req.user)), ...status })
  }))

  app.get('/api/appointments/:id/messages/updates', requireAuth, (req, res) => conversation(req, res, appointment => {
    const { since } = req.query
    if (typeof since !== 'string' || !since || since.length > 128) return res.status(400).json({ message: '会话版本无效。' })
    const id = appointment.id
    const changed = () => since !== state(appointment, req.user).revision
    if (changed()) return res.json({ changed: true })
    // A held request returns a change signal only. Every message fetch authenticates again.
    const listeners = waiting.get(id) || new Set()
    const timer = setTimeout(respond, updateWait)
    function cleanup() {
      clearTimeout(timer)
      listeners.delete(respond)
      if (!listeners.size && waiting.get(id) === listeners) waiting.delete(id)
    }
    function respond() {
      cleanup()
      res.json({ changed: changed() })
    }
    listeners.add(respond)
    waiting.set(id, listeners)
    res.once('close', cleanup)
  }))

  app.patch('/api/appointments/:id/messages/read', requireAuth, (req, res) => conversation(req, res, appointment => {
    const ids = req.body?.ids
    if (!Array.isArray(ids) || !ids.length || ids.length > 50 || ids.some(id => typeof id !== 'string' || id.length > 128)) {
      return res.status(400).json({ message: '请选择要确认的消息。' })
    }
    const selected = new Set(ids)
    const at = new Date().toISOString()
    let count = 0
    for (const message of thread(appointment.id)) {
      if (selected.has(message.id) && message.fromId !== req.user.id && !message.readAt) {
        message.readAt = at
        count++
      }
    }
    if (count) { save(); wake(appointment.id) }
    res.json({ count })
  }))

  app.post('/api/appointments/:id/messages', requireAuth, (req, res) => conversation(req, res, appointment => {
    if (!canContact(appointment)) return res.status(409).json({ message: '辅导员关联已变更，此预约保留历史消息。' })
    const { text, requestId } = req.body || {}
    if (typeof text !== 'string' || !text.trim() || text.length > 2000) return res.status(400).json({ message: '消息须为1至2000字。' })
    if (requestId !== undefined && (typeof requestId !== 'string' || !requestId || requestId.length > 128)) {
      return res.status(400).json({ message: '请求标识无效。' })
    }
    const prior = requestId && thread(appointment.id).find(message => message.fromId === req.user.id && message.requestId === requestId)
    if (prior) {
      if (prior.text !== text.trim()) return res.status(409).json({ message: '请求标识已用于另一条消息。' })
      return res.json({ item: messageView(prior, req.user) })
    }
    const item = { id: crypto.randomUUID(), appointmentId: appointment.id, fromId: req.user.id, text: text.trim(), at: new Date().toISOString(), readAt: null, requestId }
    const messages = db.appointmentMessages ||= []
    messages.push(item)
    notify(otherId(appointment, req.user), 'appointment_message', appointment.id, '收到新的预约消息')
    save()
    wake(appointment.id)
    res.status(201).json({ item: messageView(item, req.user) })
  }))

  return function summarize(appointment, user) {
    const messages = thread(appointment.id)
    return {
      unread: messages.filter(message => message.fromId !== user.id && !message.readAt).length,
      needsReply: user.role === 'counselor' && messages.at(-1)?.fromId === appointment.studentId,
    }
  }
}
