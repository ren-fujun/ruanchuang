import { appointmentRelationshipActive } from './appointment-access.js'
import crypto from 'node:crypto'
import { appointmentAdvice } from './b/appointment-advice.js'
import { organizeOutcome } from './ai/outcome-draft.js'
import { chatError, validateTicketAppointment } from './ticket-chat.js'
import { mountAppointmentChat } from './appointment-chat.js'

const minute = 60_000
const categories = ['consultation', 'signature', 'academic']
const modes = ['exclusive', 'shareable', 'quick-signing']
const occupiesTime = a => a.status === 'scheduled' || a.status === 'completed'
const overlaps = (a, b) => Date.parse(a.startsAt) < Date.parse(b.endsAt) && Date.parse(a.endsAt) > Date.parse(b.startsAt)
const nextMinute = () => Math.ceil(Date.now() / minute) * minute

function canShare(slot, mode, start, end, booked) {
  if (slot.allowQuickSigning !== true || booked.slotId !== slot.id) return false
  if (mode === 'quick-signing' && booked.bookingMode === 'shareable') {
    return start >= booked.start && end <= booked.end
  }
  return mode === 'shareable' && booked.bookingMode === 'quick-signing' && booked.start >= start && booked.end <= end
}

function findTime(slot, { studentId, minutes, bookingMode, confirmDeadlineAt }, appointments, earliest) {
  if (bookingMode === 'quick-signing' && slot.allowQuickSigning !== true) return null
  const rangeEnd = Math.min(Date.parse(slot.endsAt), confirmDeadlineAt ? Date.parse(confirmDeadlineAt) : Infinity)
  const occupied = appointments
    .filter(a => occupiesTime(a) && (a.counselorId === slot.counselorId || a.studentId === studentId) && overlaps(a, slot))
    .map(a => ({ ...a, start: Date.parse(a.startsAt), end: Date.parse(a.endsAt) }))
  const duration = minutes * minute
  const preferSharing = bookingMode === 'quick-signing' && occupied.some(a => a.slotId === slot.id && a.bookingMode === 'shareable' && a.studentId !== studentId)
  let firstFit = null
  for (let start = Math.max(Date.parse(slot.startsAt), earliest); start + duration <= rangeEnd; start += minute) {
    const end = start + duration
    const intersects = a => start < a.end && end > a.start
    if (occupied.some(a => intersects(a) && (a.studentId === studentId || !canShare(slot, bookingMode, start, end, a)))) continue
    firstFit ??= start
    // Use an eligible conversation first so an independent appointment can use the free time.
    if (!preferSharing || occupied.some(intersects)) {
      firstFit = start
      break
    }
  }
  return firstFit === null ? null : { startsAt: new Date(firstFit).toISOString(), endsAt: new Date(firstFit + duration).toISOString() }
}

export function mountAppointments(app, { db, save, requireAuth, generate, onNotification }) {
  // Older releases stored slots and bookings together. Retain existing reservations and their IDs.
  const legacy = db.appointments
  if (legacy && !Array.isArray(legacy)) {
    if (!Array.isArray(legacy.slots) || !Array.isArray(legacy.bookings)) {
      throw new Error('预约数据结构不完整，请检查部署数据备份。')
    }
    const slotsById = new Map((db.appointmentSlots || []).map(slot => [slot.id, slot]))
    for (const slot of legacy.slots) {
      if (!slotsById.has(slot.id)) slotsById.set(slot.id, { ...slot, counselorId: slot.counselorId || slot.ownerId })
    }
    db.appointmentSlots = [...slotsById.values()]
    db.appointments = legacy.bookings.map(item => ({
      ...item,
      counselorId: item.counselorId || item.ownerId,
      slotIds: item.slotIds || [item.slotId],
      minutes: item.minutes ?? Math.max(1, Math.ceil((Date.parse(item.endsAt) - Date.parse(item.startsAt)) / minute)),
    }))
  }
  const outcomeLocks = new Set()
  const slots = () => db.appointmentSlots ||= [], items = () => db.appointments ||= []
  const owns = (u, a) => u.role === 'student' ? a.studentId === u.id : u.role === 'counselor' && a.counselorId === u.id && appointmentRelationshipActive(db.users, u.id, a.studentId)
  const related = (u, s) => u.role === 'counselor' ? s.counselorId === u.id : u.role === 'student' && appointmentRelationshipActive(db.users, s.counselorId, u.id)
  const bad = (res, message, status = 400) => res.status(status).json({ message })
  const notify = (userId, type, appointmentId, body) => {
    const note = { id: crypto.randomUUID(), userId, type, appointmentId, title: '预约通知', body, tone: 'blue', at: new Date().toISOString(), read: false }
    ;(db.notifications ||= []).push(note)
    onNotification?.(note)
  }
  const summarizeChat = mountAppointmentChat(app, { db, save, requireAuth, items, owns, notify })
  const view = (a, user) => ({ ...a, ownerName: db.users.find(x => x.id === a.counselorId)?.name || '辅导员', studentName: db.users.find(x => x.id === a.studentId)?.name || '学生', ...summarizeChat(a, user) })
  const priority = (a,b) => Date.parse(a.confirmDeadlineAt||'9999-12-31')-Date.parse(b.confirmDeadlineAt||'9999-12-31') || Number(!a.waitlistedAt)-Number(!b.waitlistedAt) || a.createdAt.localeCompare(b.createdAt) || items().indexOf(a)-items().indexOf(b) || a.id.localeCompare(b.id)
  const slotView = s => {
    const earliest = nextMinute()
    const available = Date.parse(s.endsAt) > Date.now()
    const full = !available || !findTime(s, { minutes: 1 }, items(), earliest)
    const allowQuickSigning = s.allowQuickSigning === true
    const quickSigningAvailable = allowQuickSigning && available && (!full || !!findTime(s, { minutes: 1, bookingMode: 'quick-signing' }, items(), earliest))
    return { ...s, available, full, allowQuickSigning, quickSigningAvailable, ownerName: db.users.find(x=>x.id===s.counselorId)?.name||'辅导员' }
  }

  app.get('/api/appointments/availability',requireAuth,(req,res)=>{
    if(!['student','counselor'].includes(req.user.role))return res.sendStatus(403)
    const visible=x=>req.user.role==='counselor'?x.counselorId===req.user.id:appointmentRelationshipActive(db.users,x.counselorId,req.user.id)
    res.json({items:(db.appointmentBusyTimes||[]).filter(visible).map(({id,counselorId,startsAt,endsAt,publicReason})=>({id,counselorId,startsAt,endsAt,publicReason}))})
  })
  app.post('/api/appointments/availability',requireAuth,(req,res)=>{
    if(req.user.role!=='counselor')return res.sendStatus(403)
    const {startsAt,kind,publicReason=''}=req.body||{},start=Date.parse(startsAt),end=start+30*minute
    if(!Number.isFinite(start)||start<=Date.now()||start%1800000||!['free','busy','clear'].includes(kind)||typeof publicReason!=='string'||publicReason.length>80)return bad(res,'请选择未来的半小时时段，公开说明不超过80字。')
    const range={startsAt:new Date(start).toISOString(),endsAt:new Date(end).toISOString()};db.appointmentBusyTimes||=[]
    const occupied=slots().filter(s=>s.counselorId===req.user.id&&overlaps(s,range))
    if(occupied.some(s=>Date.parse(s.startsAt)!==start||Date.parse(s.endsAt)!==end))return bad(res,'该时段已有较长预约窗口，请保留原窗口安排。',409)
    if(occupied.some(s=>items().some(a=>['pending','scheduled','waitlisted'].includes(a.status)&&(a.slotIds||[a.slotId]).includes(s.id))))return bad(res,'该窗口已有预约申请，请先处理预约，不能直接覆盖。',409)
    db.appointmentSlots=slots().filter(s=>!occupied.includes(s));db.appointmentBusyTimes=db.appointmentBusyTimes.filter(s=>s.counselorId!==req.user.id||!overlaps(s,range))
    if(kind==='free')db.appointmentSlots.push({id:crypto.randomUUID(),counselorId:req.user.id,...range,allowQuickSigning:false})
    if(kind==='busy')db.appointmentBusyTimes.push({id:crypto.randomUUID(),counselorId:req.user.id,...range,publicReason:publicReason.trim()})
    save();res.json({saved:true})
  })
  app.get('/api/appointments/slots', requireAuth, (req, res) => res.json({ items: slots().filter(s => related(req.user, s)).map(slotView) }))
  app.post('/api/appointments/slots', requireAuth, (req, res) => {
    if (req.user.role !== 'counselor') return res.sendStatus(403)
    const start = Date.parse(req.body?.startsAt), end = Date.parse(req.body?.endsAt)
    if (!Number.isFinite(start) || !Number.isFinite(end) || start <= Date.now() || end <= start || end-start > 12*3600000 || start%300000 || end%300000) return bad(res,'请选择未来的时间窗口，起止时间需按5分钟对齐。')
    if (req.body.allowQuickSigning !== undefined && typeof req.body.allowQuickSigning !== 'boolean') return bad(res, '请选择是否允许穿插签字。')
    const slot={id:crypto.randomUUID(),counselorId:req.user.id,startsAt:new Date(start).toISOString(),endsAt:new Date(end).toISOString(),allowQuickSigning:req.body.allowQuickSigning === true}
    if((db.appointmentBusyTimes||[]).some(s=>s.counselorId===req.user.id&&overlaps(s,slot)))return bad(res,'该窗口与已标记的忙碌时间冲突。',409)
    if(slots().some(s=>s.counselorId===req.user.id&&overlaps(s,slot))) return bad(res,'开放时段冲突。',409)
    slots().push(slot);save();res.status(201).json({item:slot})
  })
  app.get('/api/appointments', requireAuth, (req,res)=>res.json({items:items().filter(a=>owns(req.user,a)).map(a=>view(a,req.user))}))
  app.post('/api/appointments/advice', requireAuth, async(req,res)=>{if(req.user.role!=='student')return res.sendStatus(403);const text=req.body?.text;if(typeof text!=='string'||!text.trim()||text.length>1000)return bad(res,'请填写1至1000字的事项。');res.json({item:await appointmentAdvice(text.trim())})})
  app.post('/api/appointments', requireAuth, (req,res,next)=>{
    try {
    if(req.user.role!=='student')return res.sendStatus(403)
    const {topic,minutes,requestId,category='consultation',bookingMode='exclusive'}=req.body||{}; const ids=Array.isArray(req.body?.slotIds)?req.body.slotIds:(req.body?.slotId?[req.body.slotId]:[])
    if(!ids.length||ids.length>2||new Set(ids).size!==ids.length)return bad(res,'请选择1至2个意向时段。')
    if(typeof topic!=='string'||!topic.trim()||topic.length>1000||!Number.isInteger(minutes)||minutes<1||minutes>120||typeof requestId!=='string'||!requestId||requestId.length>128)return bad(res,'请填写事项、1至120的整数分钟和请求标识。')
    if (!categories.includes(category) || !modes.includes(bookingMode)) return bad(res, '请选择有效的预约类型。')
    if (bookingMode === 'shareable' && category !== 'consultation') return bad(res, '只有普通沟通可以允许穿插签字。')
    if (bookingMode === 'quick-signing' && (category !== 'signature' || minutes > 5)) return bad(res, '穿插签字仅适用于5分钟以内的单纯签字事项。')
    const consultationSessionId = req.body.consultationSessionId
    const consultationTurn = req.body.consultationTurn
    if (consultationTurn !== undefined && (!consultationSessionId || !Number.isInteger(consultationTurn) || consultationTurn < 1)) return bad(res, '咨询轮次无效。')
    const consultation = consultationSessionId ? (db.aiConsultations || []).find(s => s.id === consultationSessionId && s.userId === req.user.id) : null
    const ticketId = req.body.ticketId
    let linkedTicket
    if (ticketId !== undefined) {
      const ticket = db.tickets?.find(t => t.id === ticketId && t.studentId === req.user.id)
      if (!ticket) throw chatError(404, 'TICKET_NOT_FOUND', '诉求不存在或不属于你。')
      const counselorId = slots().find(s => s.id === ids[0])?.counselorId
      validateTicketAppointment(db, ticket, req.user, { studentId: req.user.id, counselorId })
      linkedTicket = ticket
    }
    const confirmedSummary = req.body.consultationSummary === undefined ? topic.trim() : req.body.consultationSummary
    if (typeof confirmedSummary !== 'string' || !confirmedSummary.trim() || confirmedSummary.length > 2000) return bad(res, '确认摘要须为1至2000字。')
    if (consultationSessionId && (!consultation || !consultation.turns.length || consultation.turns.at(-1).result.action === 'urgent_handoff')) return bad(res, '咨询会话不可用于此预约。', 400)
    const existing=items().find(a=>a.studentId===req.user.id&&a.requestId===requestId);if(existing){const matched=JSON.stringify(existing.slotIds||[existing.slotId])===JSON.stringify(ids)&&existing.topic===topic.trim()&&existing.minutes===minutes&&(existing.category||'consultation')===category&&(existing.bookingMode||'exclusive')===bookingMode&&(existing.consultationSessionId||null)===(consultationSessionId||null)&&(existing.ticketId||null)===(ticketId||null)&&(!consultation || existing.consultationSummary?.studentStatement===confirmedSummary.trim())&&(consultationTurn===undefined||existing.consultationSummary?.sourceTurn===consultationTurn);return matched?res.json({item:view(existing,req.user)}):bad(res,'请求标识已用于其他申请内容。',409)}
    if (consultationTurn !== undefined && consultationTurn !== consultation.turns.length) return bad(res, '咨询内容已更新，请返回咨询页核对最新草稿后再预约。', 409)
    const selected=ids.map(id=>slots().find(s=>s.id===id&&related(req.user,s)&&Date.parse(s.endsAt)>Date.now()))
    if(selected.some(x=>!x)||selected.some(s=>s.counselorId!==selected[0].counselorId))return bad(res,'时段不可用或不属于同一辅导员。',404)
    if (bookingMode === 'quick-signing' && !selected.some(s => s.allowQuickSigning === true)) return bad(res, '请选择至少一个允许穿插签字的窗口。')
    const item={id:crypto.randomUUID(),slotIds:ids,slotId:ids[0],studentId:req.user.id,counselorId:selected[0].counselorId,topic:topic.trim(),minutes,category,bookingMode,requestId,status:'pending',createdAt:new Date().toISOString(),version:1}
    if (ticketId !== undefined) { item.ticketId = ticketId; linkedTicket.chatCounselorId ||= item.counselorId }
    if (consultation) {
      const result = consultation.turns.at(-1).result
      item.consultationSessionId = consultation.id
      item.consultationSummary = structuredClone({ studentStatement: confirmedSummary.trim(), policyReferences: (result.citations || []).map(c => ({ id: c.id, title: c.title, source: c.source, documentId: c.documentId, clauseId: c.clauseId, policyVersion: c.policyVersion })), questions: result.questions || [], materials: result.materials || [], facts: result.context?.facts || [], goal: result.context?.goal && confirmedSummary.includes(result.context.goal) ? result.context.goal : '', evidenceStatus: result.evidenceStatus || 'unverified-legacy', supportedClaims: result.claims || [], sourceTurn: consultation.turns.length, status: 'student-confirmed-draft' })
    }
    items().push(item)
    const queue=items().filter(a=>a.counselorId===item.counselorId&&appointmentRelationshipActive(db.users,a.counselorId,a.studentId)&&['pending','waitlisted'].includes(a.status)&&(a.slotIds||[a.slotId]).some(id=>ids.includes(id))).sort(priority)
    for(const candidate of queue){const previous=candidate.status;place(candidate);if(candidate.status!==previous)notify(candidate.studentId,candidate.status==='scheduled'?'appointment_scheduled':'appointment_waitlisted',candidate.id,candidate.status==='scheduled'?'预约成功，请按已安排的时间参加':'所选时段暂无空位，已加入候补')}
    notify(item.counselorId,'appointment_request',item.id,item.status==='scheduled'?'新增预约已自动安排时间':'新增预约已进入候补');save();res.status(201).json({item:view(item,req.user)})
    } catch (error) { if (error.status) res.status(error.status).json({ code: error.code, message: error.message }); else next(error) }
  })
  const place = a => {
    const earliest = nextMinute()
    for (const slotId of a.slotIds || [a.slotId]) {
      const slot = slots().find(s => s.id === slotId && s.counselorId === a.counselorId)
      if (!slot) continue
      const time = findTime(slot, a, items(), earliest)
      if (time) {
        Object.assign(a, time, { slotId, status: 'scheduled', version: a.version + 1 })
        return true
      }
    }
    if (a.status !== 'waitlisted') {
      a.status = 'waitlisted'
      a.version++
      a.waitlistedAt = new Date().toISOString()
    }
    return false
  }
  app.post('/api/appointments/batch',requireAuth,(req,res)=>{if(req.user.role!=='counselor')return res.sendStatus(403);const slot=slots().find(s=>s.id===req.body?.slotId&&s.counselorId===req.user.id);if(!slot)return res.sendStatus(404)
    const cand=items().filter(a=>(a.slotIds||[a.slotId]).includes(slot.id)&&a.counselorId===req.user.id&&appointmentRelationshipActive(db.users, req.user.id, a.studentId)&&['pending','waitlisted'].includes(a.status)).sort(priority)
    cand.forEach(a=>{const old=a.status;place(a);if(a.status!==old)notify(a.studentId,a.status==='scheduled'?'appointment_scheduled':'appointment_waitlisted',a.id,a.status==='scheduled'?'预约已安排时间':'预约已加入候补')});save();res.json({items:cand.map(a=>view(a,req.user))})
  })
  app.patch('/api/appointments/:id/confirm-deadline',requireAuth,(req,res)=>{const a=items().find(x=>x.id===req.params.id&&owns(req.user,x));if(!a)return res.sendStatus(404);if(req.user.role!=='counselor')return res.sendStatus(403);if(req.body?.version!==a.version)return bad(res,'预约版本已更新。',409);if(!['pending','waitlisted'].includes(a.status))return bad(res,'当前状态不能设置办理期限。',409);const d=Date.parse(req.body?.deadlineAt);if(!Number.isFinite(d)||d<=Date.now())return bad(res,'办理期限需为未来时间。');a.confirmDeadlineAt=new Date(d).toISOString();a.version++;notify(a.studentId,'confirmation_deadline',a.id,'辅导员更新了事项办理期限');save();res.json({item:view(a,req.user)})})
  app.post('/api/appointments/:id/outcome-draft', requireAuth, async (req, res, next) => {
    if (req.user.role !== 'counselor') return res.sendStatus(403)
    const a = items().find(x => x.id === req.params.id && owns(req.user, x))
    if (!a) return res.sendStatus(404)
    if (req.body?.version !== a.version || a.status !== 'scheduled') return bad(res, '预约状态已更新，请刷新后重试。', 409)
    const notes = req.body?.notes
    if (typeof notes !== 'string' || !notes.trim() || notes.length > 1000) return bad(res, '请填写1至1000字的处理要点。')
    if (outcomeLocks.has(a.id)) return bad(res, '正在整理，请稍候。', 409)
    const version = a.version
    outcomeLocks.add(a.id)
    try {
      const item = await organizeOutcome({ notes: notes.trim(), db, save, generate, actorId: req.user.id })
      if (a.version !== version || a.status !== 'scheduled') return bad(res, '预约状态已更新，草稿未应用。', 409)
      return res.json({ item })
    } catch (error) { return next(error) }
    finally { outcomeLocks.delete(a.id) }
  })
  app.patch('/api/appointments/:id/complete',requireAuth,(req,res)=>{const a=items().find(x=>x.id===req.params.id&&owns(req.user,x));if(!a)return res.sendStatus(404);if(req.user.role!=='counselor')return res.sendStatus(403);if(req.body?.version!==a.version)return bad(res,'预约版本已更新。',409);if(a.status!=='scheduled')return bad(res,'只有已确认预约可以完成。',409);const outcome=req.body?.outcome;if(typeof outcome!=='string'||!outcome.trim()||outcome.length>2000)return bad(res,'请填写帮扶结果。');a.status='completed';a.outcome=outcome.trim();a.completedAt=new Date().toISOString();a.version++;notify(a.studentId,'appointment_completed',a.id,'辅导员已完成帮扶记录');save();res.json({item:view(a,req.user)})})
  app.post('/api/appointments/:id/cancel',requireAuth,(req,res)=>{const a=items().find(x=>x.id===req.params.id&&owns(req.user,x));if(!a)return res.sendStatus(404);if(req.body?.version!==undefined&&req.body.version!==a.version)return bad(res,'预约版本已更新。',409);if(!['pending','scheduled','waitlisted'].includes(a.status))return bad(res,'预约当前无法取消。',409);const wasScheduled=a.status==='scheduled';const reason=req.body?.reason;if(reason!==undefined&&(typeof reason!=='string'||reason.length>200))return bad(res,'取消说明不能超过200字。');a.status='cancelled';a.version++;notify(req.user.id===a.studentId?a.counselorId:a.studentId,'appointment_cancelled',a.id,'预约已取消');a.cancelledAt=new Date().toISOString();a.cancelReason=reason?.trim()||'';if(wasScheduled){const waiting=items().filter(x=>x.counselorId===a.counselorId&&x.status==='waitlisted'&&(x.slotIds||[x.slotId]).includes(a.slotId)&&appointmentRelationshipActive(db.users, a.counselorId, x.studentId)).sort(priority);for(const next of waiting)if(place(next)){notify(next.studentId,'appointment_scheduled',next.id,'空出的时段已安排给你')}}save();res.json({item:view(a,req.user)})})
}
