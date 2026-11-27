import crypto from 'node:crypto'
import { appointmentAdvice } from './b/appointment-advice.js'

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

export function mountAppointments(app, { db, save, requireAuth }) {
  const slots = () => db.appointmentSlots ||= [], items = () => db.appointments ||= [], messages = () => db.appointmentMessages ||= []
  const owns = (u, a) => u.role === 'student' ? a.studentId === u.id : u.role === 'counselor' && a.counselorId === u.id && (u.studentIds || []).includes(a.studentId)
  const related = (u, s) => u.role === 'counselor' ? s.counselorId === u.id : u.role === 'student' && (db.users.find(x => x.id === s.counselorId)?.studentIds || []).includes(u.id)
  const bad = (res, message, status = 400) => res.status(status).json({ message })
  const view = (a, user) => ({ ...a, ownerName: db.users.find(x => x.id === a.counselorId)?.name || '辅导员', studentName: db.users.find(x => x.id === a.studentId)?.name || '学生', unread: user ? messages().filter(m => m.appointmentId === a.id && m.fromId !== user.id && !m.readAt).length : 0 })
  const notify = (userId, type, appointmentId, body) => { (db.notifications ||= []).push({ id: crypto.randomUUID(), userId, type, appointmentId, title: '预约通知', body, tone: 'blue', at: new Date().toISOString(), read: false }) }
  // Stable sorting preserves submission order when timestamps match.
  const priority = (a,b) => Date.parse(a.confirmDeadlineAt||'9999-12-31')-Date.parse(b.confirmDeadlineAt||'9999-12-31') || Number(!a.waitlistedAt)-Number(!b.waitlistedAt) || a.createdAt.localeCompare(b.createdAt)
  const slotView = s => {
    const earliest = nextMinute()
    const available = Date.parse(s.endsAt) > Date.now()
    const full = !available || !findTime(s, { minutes: 1 }, items(), earliest)
    const allowQuickSigning = s.allowQuickSigning === true
    const quickSigningAvailable = allowQuickSigning && available && (!full || !!findTime(s, { minutes: 1, bookingMode: 'quick-signing' }, items(), earliest))
    return { ...s, available, full, allowQuickSigning, quickSigningAvailable, ownerName: db.users.find(x=>x.id===s.counselorId)?.name||'辅导员' }
  }
  app.get('/api/appointments/slots', requireAuth, (req, res) => res.json({ items: slots().filter(s => related(req.user, s)).map(slotView) }))
  app.post('/api/appointments/slots', requireAuth, (req, res) => {
    if (req.user.role !== 'counselor') return res.sendStatus(403)
    const start = Date.parse(req.body?.startsAt), end = Date.parse(req.body?.endsAt)
    if (!Number.isFinite(start) || !Number.isFinite(end) || start <= Date.now() || end <= start || end-start > 12*3600000 || start%300000 || end%300000) return bad(res,'请选择未来的时间窗口，起止时间需按5分钟对齐。')
    if (req.body.allowQuickSigning !== undefined && typeof req.body.allowQuickSigning !== 'boolean') return bad(res, '请选择是否允许穿插签字。')
    const slot={id:crypto.randomUUID(),counselorId:req.user.id,startsAt:new Date(start).toISOString(),endsAt:new Date(end).toISOString(),allowQuickSigning:req.body.allowQuickSigning === true}
    if(slots().some(s=>s.counselorId===req.user.id&&overlaps(s,slot))) return bad(res,'开放时段冲突。',409)
    slots().push(slot);save();res.status(201).json({item:slot})
  })
  app.get('/api/appointments', requireAuth, (req,res)=>res.json({items:items().filter(a=>owns(req.user,a)).map(a=>view(a,req.user))}))
  app.post('/api/appointments/advice', requireAuth, async(req,res)=>{if(req.user.role!=='student')return res.sendStatus(403);const text=req.body?.text;if(typeof text!=='string'||!text.trim()||text.length>1000)return bad(res,'请填写1至1000字的事项。');res.json({item:await appointmentAdvice(text.trim())})})
  app.post('/api/appointments', requireAuth, (req,res)=>{
    if(req.user.role!=='student')return res.sendStatus(403)
    const {topic,minutes,requestId,category='consultation',bookingMode='exclusive'}=req.body||{}; const ids=Array.isArray(req.body?.slotIds)?req.body.slotIds:(req.body?.slotId?[req.body.slotId]:[])
    if(!ids.length||ids.length>2||new Set(ids).size!==ids.length)return bad(res,'请选择1至2个意向时段。')
    if(typeof topic!=='string'||!topic.trim()||topic.length>1000||!Number.isInteger(minutes)||minutes<1||minutes>120||typeof requestId!=='string'||!requestId||requestId.length>128)return bad(res,'请填写事项、1至120的整数分钟和请求标识。')
    if (!categories.includes(category) || !modes.includes(bookingMode)) return bad(res, '请选择有效的预约类型。')
    if (bookingMode === 'shareable' && category !== 'consultation') return bad(res, '只有普通沟通可以允许穿插签字。')
    if (bookingMode === 'quick-signing' && (category !== 'signature' || minutes > 5)) return bad(res, '穿插签字仅适用于5分钟以内的单纯签字事项。')
    const existing=items().find(a=>a.studentId===req.user.id&&a.requestId===requestId);if(existing){const matched=JSON.stringify(existing.slotIds||[existing.slotId])===JSON.stringify(ids)&&existing.topic===topic.trim()&&existing.minutes===minutes&&(existing.category||'consultation')===category&&(existing.bookingMode||'exclusive')===bookingMode;return matched?res.json({item:view(existing,req.user)}):bad(res,'请求标识已用于其他申请内容。',409)}
    const selected=ids.map(id=>slots().find(s=>s.id===id&&related(req.user,s)&&Date.parse(s.endsAt)>Date.now()))
    if(selected.some(x=>!x)||selected.some(s=>s.counselorId!==selected[0].counselorId))return bad(res,'时段不可用或不属于同一辅导员。',404)
    if (bookingMode === 'quick-signing' && !selected.some(s => s.allowQuickSigning === true)) return bad(res, '请选择至少一个允许穿插签字的窗口。')
    const item={id:crypto.randomUUID(),slotIds:ids,slotId:ids[0],studentId:req.user.id,counselorId:selected[0].counselorId,topic:topic.trim(),minutes,category,bookingMode,requestId,status:'pending',createdAt:new Date().toISOString(),version:1}
    items().push(item);notify(item.counselorId,'appointment_request',item.id,'收到新的预约申请');save();res.status(201).json({item:view(item,req.user)})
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
    const cand=items().filter(a=>(a.slotIds||[a.slotId]).includes(slot.id)&&a.counselorId===req.user.id&&(req.user.studentIds||[]).includes(a.studentId)&&['pending','waitlisted'].includes(a.status)).sort(priority)
    cand.forEach(a=>{const old=a.status;place(a);if(a.status!==old)notify(a.studentId,a.status==='scheduled'?'appointment_scheduled':'appointment_waitlisted',a.id,a.status==='scheduled'?'预约已安排时间':'预约已加入候补')});save();res.json({items:cand.map(a=>view(a,req.user))})
  })
  app.patch('/api/appointments/:id/confirm-deadline',requireAuth,(req,res)=>{const a=items().find(x=>x.id===req.params.id&&owns(req.user,x));if(!a)return res.sendStatus(404);if(req.user.role!=='counselor')return res.sendStatus(403);if(req.body?.version!==a.version)return bad(res,'预约版本已更新。',409);if(!['pending','waitlisted'].includes(a.status))return bad(res,'当前状态不能设置办理期限。',409);const d=Date.parse(req.body?.deadlineAt);if(!Number.isFinite(d)||d<=Date.now())return bad(res,'办理期限需为未来时间。');a.confirmDeadlineAt=new Date(d).toISOString();a.version++;notify(a.studentId,'confirmation_deadline',a.id,'辅导员更新了事项办理期限');save();res.json({item:view(a,req.user)})})
  app.patch('/api/appointments/:id/complete',requireAuth,(req,res)=>{const a=items().find(x=>x.id===req.params.id&&owns(req.user,x));if(!a)return res.sendStatus(404);if(req.user.role!=='counselor')return res.sendStatus(403);if(req.body?.version!==a.version)return bad(res,'预约版本已更新。',409);if(a.status!=='scheduled')return bad(res,'只有已确认预约可以完成。',409);const outcome=req.body?.outcome;if(typeof outcome!=='string'||!outcome.trim()||outcome.length>2000)return bad(res,'请填写帮扶结果。');a.status='completed';a.outcome=outcome.trim();a.completedAt=new Date().toISOString();a.version++;notify(a.studentId,'appointment_completed',a.id,'辅导员已完成帮扶记录');save();res.json({item:view(a,req.user)})})
  app.post('/api/appointments/:id/cancel',requireAuth,(req,res)=>{const a=items().find(x=>x.id===req.params.id&&owns(req.user,x));if(!a)return res.sendStatus(404);if(req.body?.version!==undefined&&req.body.version!==a.version)return bad(res,'预约版本已更新。',409);if(!['pending','scheduled','waitlisted'].includes(a.status))return bad(res,'预约当前无法取消。',409);const wasScheduled=a.status==='scheduled';const reason=req.body?.reason;if(reason!==undefined&&(typeof reason!=='string'||reason.length>200))return bad(res,'取消说明不能超过200字。');a.status='cancelled';a.version++;notify(req.user.id===a.studentId?a.counselorId:a.studentId,'appointment_cancelled',a.id,'预约已取消');a.cancelledAt=new Date().toISOString();a.cancelReason=reason?.trim()||'';if(wasScheduled){const waiting=items().filter(x=>x.counselorId===a.counselorId&&x.status==='waitlisted'&&(x.slotIds||[x.slotId]).includes(a.slotId)&&(db.users.find(u=>u.id===a.counselorId)?.studentIds||[]).includes(x.studentId)).sort(priority);for(const next of waiting)if(place(next)){notify(next.studentId,'appointment_scheduled',next.id,'空出的时段已安排给你')}}save();res.json({item:view(a,req.user)})})
  app.get('/api/appointments/:id/messages',requireAuth,(req,res)=>{const a=items().find(x=>x.id===req.params.id&&owns(req.user,x));if(!a)return res.sendStatus(404);const found=messages().filter(m=>m.appointmentId===a.id);found.filter(m=>m.fromId!==req.user.id&&!m.readAt).forEach(m=>m.readAt=new Date().toISOString());save();res.json({items:found.map(m=>({...m,senderName:db.users.find(u=>u.id===m.fromId)?.name||'参与者'}))})})
  app.post('/api/appointments/:id/messages',requireAuth,(req,res)=>{const a=items().find(x=>x.id===req.params.id&&owns(req.user,x));if(!a)return res.sendStatus(404);const text=req.body?.text;if(typeof text!=='string'||!text.trim()||text.length>2000)return bad(res,'留言须为1至2000字。');const item={id:crypto.randomUUID(),appointmentId:a.id,fromId:req.user.id,text:text.trim(),at:new Date().toISOString(),readAt:null};messages().push(item);notify(req.user.id===a.studentId?a.counselorId:a.studentId,'appointment_message',a.id,'收到新的预约留言');save();res.status(201).json({item})})
}
