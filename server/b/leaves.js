import crypto from 'node:crypto'
import { operation, notice } from './operations.js'
import { campusDate, campusIso, shiftDay } from '../appointment-time.mjs'

export function leaveDateRange(body, now = Date.now()) {
  const hasDays = Object.hasOwn(body, 'startsOn') || Object.hasOwn(body, 'endsOn')
  if (hasDays) {
    const validDay = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value+'T00:00:00Z')) && new Date(value+'T00:00:00Z').toISOString().slice(0,10) === value
    if (Object.hasOwn(body, 'startsAt') || Object.hasOwn(body, 'endsAt') || !validDay(body.startsOn) || !validDay(body.endsOn) || body.startsOn < campusDate(now) || body.endsOn < body.startsOn) throw new Error('请选择今天或之后的开始日期，结束日期不能早于开始日期。')
    return { startsOn: body.startsOn, endsOn: body.endsOn, timePrecision: 'date', startsAt: campusIso(body.startsOn, 0), endsAt: campusIso(shiftDay(body.endsOn, 1), 0) }
  }
  const {startsAt, endsAt} = body
  if (![startsAt, endsAt].every(value => typeof value === 'string' && Number.isFinite(Date.parse(value))) || Date.parse(startsAt) <= now || Date.parse(endsAt) <= Date.parse(startsAt)) throw new Error('请填写未来开始时间和晚于开始的结束时间。')
  return { startsAt: new Date(startsAt).toISOString(), endsAt: new Date(endsAt).toISOString() }
}

const roles = ['student', 'counselor', 'mentor']
export function leaveApprovers(db, student) {
  const undergraduate = student.educationLevel === 'undergraduate'
  const graduate = student.educationLevel === 'postgraduate'
  if (!undergraduate && !graduate) return []
  const ids = undergraduate ? student.counselorIds : student.classAdvisorIds
  return db.users.filter(u => !u.disabled && (!u.expiresAt || (Number.isFinite(Date.parse(u.expiresAt)) && Date.parse(u.expiresAt) > Date.now())) && Array.isArray(ids) && ids.includes(u.id) &&
    (undergraduate ? u.role === 'counselor' : u.role === 'mentor' && u.classAdvisor === true))
}

export function canViewLeave(db, item, user) {
  if (user.role === 'student') return item.studentId === user.id
  if (item.approverId !== user.id) return false
  const student = db.users.find(x => x.id === item.studentId && !x.disabled)
  return Boolean(student && leaveApprovers(db, student).some(x => x.id === user.id))
}

export function mountLeaves(r, { db, save, state, audit }) {
  state.leaves ||= []
  const fail = (res, message, status = 400) => res.status(status).json({ message })
  const visible = (item, user) => canViewLeave(db, item, user)
  const guard = (req, res, next) => roles.includes(req.user.role) && !req.user.disabled
    ? next() : fail(res, '无权访问请假业务', 403)
  r.get('/leaves/approvers', guard, (req, res) => {
    if (req.user.role !== 'student') return fail(res, '仅学生可选择审批人', 403)
    res.json({ educationLevel: req.user.educationLevel || null,
      items: leaveApprovers(db, req.user).map(({ id, name }) => ({ id, name })),
      configured: ['undergraduate', 'postgraduate'].includes(req.user.educationLevel) })
  })
  r.get('/leaves', guard, (req, res) => res.json({ items: state.leaves.filter(x => visible(x, req.user)) }))
  r.post('/leaves', guard, (req, res) => {
    if (req.user.role !== 'student') return fail(res, '仅学生可申请请假', 403)
    const { approverId, reason } = req.body || {}
    if (!leaveApprovers(db, req.user).some(u => u.id === approverId)) return fail(res, '审批人不在授权范围，请联系管理员配置学生关系', 403)
    const finish = operation(req, res, state, 'leave:create'); if (!finish) return
    let range
    try { range = leaveDateRange(req.body || {}) } catch (error) { return fail(res, error.message) }
    if (typeof reason !== 'string' || !reason.trim() || reason.length > 2000) return fail(res, '请填写不超过2000字的请假原因。')
    if (state.leaves.some(x => x.studentId === req.user.id && ['pending', 'approved'].includes(x.status) && Date.parse(x.startsAt) < Date.parse(range.endsAt) && Date.parse(x.endsAt) > Date.parse(range.startsAt))) return fail(res, '该时间段已有待批或已批准申请', 409)
    const item = { id: crypto.randomUUID(), studentId: req.user.id, studentName: req.user.name,
      educationLevel: req.user.educationLevel, approverId,
      approverName: db.users.find(x => x.id === approverId).name,
      ...range, reason: reason.trim(),
      status: 'pending', version: 1, createdAt: new Date().toISOString(), decision: null }
    state.leaves.push(item)
    notice(db, approverId, '新的请假待审批', '请进入请假审批查看授权申请。')
    audit(req, 'leave_created', item.id)
    finish({ item }, 201); save()
  })
  r.post('/leaves/:id/decision', guard, (req, res) => {
    const item = state.leaves.find(x => x.id === req.params.id)
    if (req.user.role === 'student' || !item || !visible(item, req.user)) return fail(res, '无权审批该申请', 403)
    const finish = operation(req, res, state, 'leave:decision:' + item.id); if (!finish) return
    if (item.status !== 'pending' || item.version !== req.body.version) return fail(res, '申请已处理或版本冲突，请刷新', 409)
    const { action, note } = req.body
    if (!['approved', 'rejected'].includes(action) || typeof note !== 'string' || !note.trim() || note.length > 1000)
      return fail(res, '请提供审批决定和不超过1000字的意见')
    const next = { ...item, status: action, version: item.version + 1,
      decision: { action, note: note.trim(), actor: req.user.id, at: new Date().toISOString() } }
    state.leaves[state.leaves.indexOf(item)] = next
    notice(db, item.studentId, '请假审批结果已更新', '请进入我的请假查看审批意见。')
    audit(req, 'leave_' + action, item.id)
    finish({ item: next }); save()
  })
}
