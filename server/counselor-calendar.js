import { randomUUID } from 'node:crypto'
import { campusDate, campusIso, shiftDay, weekStart } from './appointment-time.mjs'
import { appointmentRelationshipActive } from './appointment-access.js'
import { isAcademicPersonActive } from './academic-relations.js'

const asTime = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{3})?)?(?:Z|\+08:00)$/.test(value)
  ? Date.parse(value) : NaN
const overlaps = (event, start, end) => Date.parse(event.startsAt) < end && Date.parse(event.endsAt) > start

export function counselorCalendar(db, user, startDay, days = 7) {
  const start = Date.parse(campusIso(startDay, 0))
  const end = Date.parse(campusIso(shiftDay(startDay, days), 0))
  const privateEvents = (db.counselorCalendar || [])
    .filter(event => event.counselorId === user.id && overlaps(event, start, end))
    .map(({ counselorId, ...event }) => ({ ...event, kind: 'personal' }))
  const appointments = (Array.isArray(db.appointments) ? db.appointments : [])
    .filter(event => event.counselorId === user.id && ['scheduled', 'completed'].includes(event.status) &&
      overlaps(event, start, end) && appointmentRelationshipActive(db.users, user.id, event.studentId))
    .map(({ id, topic, startsAt, endsAt, status }) => ({
      id, title: topic, startsAt, endsAt, kind: 'appointment', status,
      href: '/counselor/appointments?chat=' + encodeURIComponent(id),
    }))
  const busy = (db.appointmentBusyTimes || [])
    .filter(event => event.counselorId === user.id && overlaps(event, start, end))
    .map(({ id, publicReason, startsAt, endsAt }) => ({
      id, title: publicReason || '接待时段已标记忙碌', startsAt, endsAt, kind: 'busy', href: '/counselor/appointments',
    }))
  return [...appointments, ...busy, ...privateEvents].sort((a, b) =>
    Date.parse(a.startsAt) - Date.parse(b.startsAt) || a.id.localeCompare(b.id))
}

export function nextFollowUpTime(db, user, now = Date.now()) {
  const day = campusDate(now)
  const agenda = counselorCalendar(db, user, day, 1)
  for (let minute = 8 * 60; minute <= 17 * 60 + 30; minute += 30) {
    const startsAt = campusIso(day, minute)
    const endsAt = campusIso(day, minute + 30)
    const start = Date.parse(startsAt), end = Date.parse(endsAt)
    if (start > now && !agenda.some(event => !event.allDay && overlaps(event, start, end))) return { day, startsAt, endsAt }
  }
  return null
}

export function mountCounselorCalendar(app, { db, save, requireAuth }) {
  const allowed = (req, res, next) => req.user.role === 'counselor' && isAcademicPersonActive(req.user)
    ? next() : res.status(403).json({ message: '仅辅导员可以查看自己的日程。' })
  app.get('/api/counselor/calendar', requireAuth, allowed, (req, res) => {
    const day = req.query.day ?? campusDate()
    if (typeof day !== 'string' || !/^20\d{2}-\d\d-\d\d$/.test(day) ||
        !Number.isFinite(Date.parse(day)) || campusDate(day) !== day) {
      return res.status(400).json({ message: '请选择有效日期。' })
    }
    const start = weekStart(day)
    res.set('Cache-Control', 'no-store').json({ start, items: counselorCalendar(db, req.user, start) })
  })

  function write(req, res, previous) {
    const { title, startsAt, endsAt, version, todo = false, allDay = false } = req.body || {}
    const start = asTime(startsAt)
    const end = asTime(endsAt)
    if (typeof title !== 'string' || !title.trim() || title.length > 100 ||
        typeof todo !== 'boolean' || typeof allDay !== 'boolean' || allDay && !todo ||
        !Number.isFinite(start) || !Number.isFinite(end) || end <= start || end - start > 24 * 60 * 60 * 1000 ||
        allDay && (start !== Date.parse(campusIso(campusDate(start), 0)) || end !== start + 24 * 60 * 60 * 1000)) {
      return res.status(400).json({ message: '请填写日程名称和有效起止时间，单项最长 24 小时。' })
    }
    if (previous && previous.version !== version) return res.status(409).json({ message: '日程已更新，请刷新后重试。' })
    const entries = db.counselorCalendar ||= []
    if (!previous && entries.filter(event => event.counselorId === req.user.id).length >= 500) {
      return res.status(409).json({ message: '个人日程已达 500 项，请清理旧日程后再添加。' })
    }
    const event = {
      id: previous?.id || randomUUID(), counselorId: req.user.id, title: title.trim(),
      startsAt: new Date(start).toISOString(), endsAt: new Date(end).toISOString(),
      todo, allDay, done: todo && previous?.done === true, version: (previous?.version || 0) + 1,
    }
    if (previous) entries.splice(entries.indexOf(previous), 1, event)
    else entries.push(event)
    save()
    const { counselorId, ...item } = event
    res.status(previous ? 200 : 201).json({ item: { ...item, kind: 'personal' } })
  }

  const owned = req => (db.counselorCalendar || []).find(event => event.id === req.params.id && event.counselorId === req.user.id)
  app.post('/api/counselor/calendar', requireAuth, allowed, (req, res) => write(req, res))
  app.patch('/api/counselor/calendar/:id', requireAuth, allowed, (req, res) => {
    const event = owned(req)
    return event ? write(req, res, event) : res.sendStatus(404)
  })
  app.patch('/api/counselor/calendar/:id/completion', requireAuth, allowed, (req, res) => {
    const event = owned(req)
    if (!event || !event.todo) return res.sendStatus(404)
    if (typeof req.body?.done !== 'boolean') return res.status(400).json({ message: '待办完成状态无效。' })
    if (event.version !== req.body.version) return res.status(409).json({ message: '待办已更新，请刷新后重试。' })
    event.done = req.body.done
    event.version++
    save()
    res.json({ done: event.done, version: event.version })
  })
  app.delete('/api/counselor/calendar/:id', requireAuth, allowed, (req, res) => {
    const event = owned(req)
    if (!event) return res.sendStatus(404)
    if (event.version !== req.body?.version) return res.status(409).json({ message: '日程已更新，请刷新后重试。' })
    db.counselorCalendar = db.counselorCalendar.filter(item => item !== event)
    save()
    res.json({ deleted: true })
  })
}
