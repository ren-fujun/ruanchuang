import crypto from 'node:crypto'
import express from 'express'
import { CAMPUS_BANDS, campusDate, campusIso, campusMinute, shiftDay } from './appointment-time.mjs'
import { operation } from './b/operations.js'

const error = (res, message, status = 400) => res.status(status).json({ message })
const overlap = (a, b) => a.startsAt < b.endsAt && b.startsAt < a.endsAt
const active = (user) => user && !user.disabled && (!user.expiresAt || Date.parse(user.expiresAt) > Date.now())
const related = (student, owner) =>
  active(owner) && owner.role === 'counselor' && owner.studentIds?.includes(student.id) &&
  (!Array.isArray(student.counselorIds) || student.counselorIds.includes(owner.id))

function readTime(input) {
  if (typeof input?.startsAt !== 'string' || typeof input?.endsAt !== 'string') return null
  if (![input.startsAt, input.endsAt].every(time => /(?:Z|[+-]\d{2}:\d{2})$/i.test(time))) return null
  const start = Date.parse(input.startsAt), end = Date.parse(input.endsAt)
  if (!Number.isFinite(start) || !Number.isFinite(end) || start <= Date.now() || end - start < 5 * 60000 ||
    start % 60000 || end % 60000 || campusDate(start) !== campusDate(end)) return null
  const from = campusMinute(start), to = campusMinute(end)
  if (!CAMPUS_BANDS.some(band => from >= band.start && to <= band.end)) return null
  return { startsAt: new Date(start).toISOString(), endsAt: new Date(end).toISOString() }
}

export function mountAppointments(app, { db, save, requireAuth }) {
  const state = db.appointments ||= { slots: [], bookings: [] }
  const router = express.Router()
  router.use(requireAuth, (req, res, next) => {
    if (!['student', 'counselor'].includes(req.user.role)) return error(res, '当前身份不能使用预约服务。', 403)
    next()
  })
  const bookingFor = slot => state.bookings.find(item => item.slotId === slot.id && item.status === 'scheduled')
  const canSeeSlot = (slot, user) => user.role === 'counselor'
    ? slot.ownerId === user.id
    : related(user, db.users.find(owner => owner.id === slot.ownerId))
  const slotView = slot => {
    const status = bookingFor(slot) ? 'booked' : Date.parse(slot.startsAt) <= Date.now() ? 'past' : 'available'
    return { ...slot, status, available: status === 'available' }
  }
  const commit = (finish, result, status) => {
    finish(structuredClone(result), status)
    save()
  }

  router.get('/slots', (req, res) => {
    let items = state.slots.filter(slot => canSeeSlot(slot, req.user))
    const { week } = req.query
    if (week !== undefined) {
      if (typeof week !== 'string' || !/^20\d{2}-\d{2}-\d{2}$/.test(week) ||
        !Number.isFinite(Date.parse(week + 'T00:00:00Z')) || campusDate(week + 'T00:00:00Z') !== week) {
        return error(res, '请选择有效的课表日期。')
      }
      const start = campusIso(week, 0), end = campusIso(shiftDay(week, 7), 0)
      items = items.filter(slot => slot.startsAt >= start && slot.startsAt < end)
    }
    res.json({ items: items.sort((a, b) => a.startsAt.localeCompare(b.startsAt)).map(slotView) })
  })

  router.post('/slots', (req, res) => {
    if (req.user.role !== 'counselor') return error(res, '仅辅导员可发布接待时段。', 403)
    const finish = operation(req, res, state, 'appointment:publish')
    if (!finish) return
    const input = req.body.slots ?? [req.body]
    if (!Array.isArray(input) || !input.length || input.length > 48) return error(res, '每次可发布 1 至 48 个接待时段。')
    const ranges = input.map(readTime)
    if (ranges.some(range => !range)) return error(res, '时段须晚于现在、至少 5 分钟，并完整落在一个接待大时段内。')
    if (ranges.some((range, index) => ranges.slice(0, index).some(other => overlap(range, other)) ||
      state.slots.some(slot => slot.ownerId === req.user.id && overlap(slot, range)))) {
      return error(res, '接待时段有重叠，请调整后再发布。', 409)
    }
    const items = ranges.map(range => ({ ...range, id: crypto.randomUUID(), version: 1, ownerId: req.user.id, ownerName: req.user.name }))
    state.slots.push(...items)
    commit(finish, { items: items.map(slotView) }, 201)
  })

  router.patch('/slots/:id', (req, res) => {
    const slot = state.slots.find(item => item.id === req.params.id)
    if (req.user.role !== 'counselor') return error(res, '仅辅导员可调整接待时段。', 403)
    const finish = operation(req, res, state, 'appointment:slot:' + req.params.id)
    if (!finish) return
    if (!slot || !canSeeSlot(slot, req.user)) return error(res, '无权调整该时段。', 403)
    if (slot.version !== req.body.version || !slotView(slot).available) return error(res, '时段已更新、已约或已过期，请刷新。', 409)
    if (req.body.action === 'remove') {
      state.slots.splice(state.slots.indexOf(slot), 1)
      return commit(finish, { id: slot.id })
    }
    if (req.body.action !== 'update') return error(res, '请选择调整或撤回。')
    const range = readTime(req.body)
    if (!range) return error(res, '请填写同一接待大时段内有效的起止时间，至少 5 分钟。')
    if (state.slots.some(other => other !== slot && other.ownerId === req.user.id && overlap(other, range))) {
      return error(res, '接待时段有重叠。', 409)
    }
    Object.assign(slot, range, { version: slot.version + 1 })
    commit(finish, { item: slotView(slot) })
  })

  router.get('/', (req, res) => {
    res.json({ items: state.bookings
      .filter(item => (req.user.role === 'student' ? item.studentId : item.ownerId) === req.user.id)
      .sort((a, b) => b.startsAt.localeCompare(a.startsAt)) })
  })

  router.post('/', (req, res) => {
    if (req.user.role !== 'student') return error(res, '仅学生可以申请预约。', 403)
    const { slotId, topic } = req.body || {}
    const slot = state.slots.find(item => item.id === slotId)
    if (!slot || !canSeeSlot(slot, req.user)) return error(res, '时段不在你的预约范围内。', 403)
    const finish = operation(req, res, state, 'appointment:book:' + slotId)
    if (!finish) return
    if (typeof topic !== 'string' || !topic.trim() || topic.length > 200) return error(res, '请填写 200 字以内的预约事项。')
    if (!slotView(slot).available || (req.body.version !== undefined && req.body.version !== slot.version)) {
      return error(res, '时段已被预约、已调整或已过期，请重新选择。', 409)
    }
    if (state.bookings.some(item => item.studentId === req.user.id && item.status === 'scheduled' && overlap(item, slot))) {
      return error(res, '此时段与已有预约重叠。', 409)
    }
    const item = { id: crypto.randomUUID(), version: 1, slotId, status: 'scheduled', topic: topic.trim(),
      startsAt: slot.startsAt, endsAt: slot.endsAt, ownerId: slot.ownerId, ownerName: slot.ownerName,
      studentId: req.user.id, studentName: req.user.name, createdAt: new Date().toISOString() }
    state.bookings.push(item)
    slot.version++
    commit(finish, { item }, 201)
  })

  router.post('/:id/cancel', (req, res) => {
    const item = state.bookings.find(record => record.id === req.params.id)
    if (!item || (req.user.role === 'student' ? item.studentId : item.ownerId) !== req.user.id) {
      return error(res, '无权取消该预约。', 403)
    }
    const finish = operation(req, res, state, 'appointment:cancel:' + item.id)
    if (!finish) return
    const { reason, version } = req.body
    if (item.status !== 'scheduled' || version !== item.version || Date.parse(item.startsAt) <= Date.now()) {
      return error(res, '预约已更新或已开始，请刷新。', 409)
    }
    if (typeof reason !== 'string' || !reason.trim() || reason.length > 200) return error(res, '请填写 200 字以内的取消说明。')
    Object.assign(item, { status: 'cancelled', version: item.version + 1, reason: reason.trim() })
    const slot = state.slots.find(record => record.id === item.slotId)
    if (slot) slot.version++
    commit(finish, { item })
  })

  app.use('/api/appointments', router)
}
