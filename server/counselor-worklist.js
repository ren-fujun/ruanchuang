import { campusDate, campusIso, shiftDay } from './appointment-time.mjs'
import { canViewLeave } from './b/leaves.js'
import { academicFollowUp, canCounselorViewCase } from './b/collaboration.js'
import { needsRepairCoordination, REPAIR_STATUS, REPAIR_STATUS_LABELS } from './repair-workflow.js'
import { STATUS_LABELS } from './ai.js'

export const isTicketOverdue = (ticket, now = Date.now()) =>
  !['completed', 'awaiting_confirm'].includes(ticket.status) && Date.parse(ticket.dueAt) < now

const rank = { high_risk: 0, repair: 1, overdue: 2, leave: 3, review: 4, academic: 5 }

// Tickets are already scoped through canAccessTicket by the dashboard route.
export function counselorWorklist(db, user, tickets, now = Date.now()) {
  const ticketItems = tickets.flatMap(ticket => {
    if (ticket.status === 'completed') return []
    const late = isTicketOverdue(ticket, now)
    const kind = ticket.risk === 'high' ? 'high_risk' : late ? 'overdue' :
      ticket.status === 'pending_review' ? 'review' : null
    if (!kind) return []
    const reason = kind === 'high_risk' ? (late ? '高风险且已超时，优先核实' : '优先核实学生和现场情况') :
      kind === 'overdue' ? '办理超时，跟进经办部门' : '核实诉求并分派'
    return [{
      id: ticket.id, kind, title: ticket.title, studentName: ticket.studentName,
      statusLabel: STATUS_LABELS[ticket.status] || ticket.status, reason,
      at: ticket.updatedAt || ticket.createdAt,
    }]
  })

  const repairItems = (db.repairs || [])
    .filter(repair => repair.counselorId === user.id && needsRepairCoordination(repair, now))
    .map(repair => ({
      id: repair.id, kind: 'repair', title: `${repair.repairType} · ${repair.location}`,
      studentName: repair.studentName, statusLabel: REPAIR_STATUS_LABELS[repair.status],
      reason: repair.status === REPAIR_STATUS.PENDING_COORDINATION ? '后勤已回应学生异议' : '后勤回应已超时，可以介入协调',
      at: repair.updatedAt || repair.createdAt,
    }))

  const leaveItems = (db.b?.leaves || [])
    .filter(item => item.status === 'pending' && canViewLeave(db, item, user))
    .map(item => ({
      id: item.id, kind: 'leave', title: '本科生请假申请', studentName: item.studentName,
      statusLabel: '待审批', reason: '请核对请假时间和事由', at: item.startsAt,
    }))

  const academicItems = (db.b?.cases || []).flatMap(item => {
    if (!canCounselorViewCase(item, user)) return []
    const followUp = academicFollowUp(item, user.id, now)
    if (!followUp) return []
    return [{ id: item.id, kind: 'academic', title: item.course, studentName: item.studentName, ...followUp }]
  })

  const day = campusDate(now)
  const start = Date.parse(campusIso(day, 0)), end = Date.parse(campusIso(shiftDay(day, 1), 0))
  const appointments = (db.appointments || [])
    .filter(item => item.counselorId === user.id && user.studentIds?.includes(item.studentId) && item.status === 'scheduled' &&
      Date.parse(item.startsAt) >= start && Date.parse(item.startsAt) < end)
    .map(({ id, studentName, startsAt, endsAt }) => ({ id, studentName, startsAt, endsAt }))
    .sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt))

  const items = [...ticketItems, ...repairItems, ...leaveItems, ...academicItems]
    .sort((a, b) => rank[a.kind] - rank[b.kind] || (Date.parse(a.at) - Date.parse(b.at) || 0))
  return { items, appointments }
}
