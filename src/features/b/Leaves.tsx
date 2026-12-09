import { createRequestId } from '../../lib/requestId'
import { useEffect, useId, useRef, useState } from 'react'
import { CalendarDays, ClipboardList, Clock3 } from 'lucide-react'
import { Link } from 'react-router-dom'
import { StudentPageIntro } from '../../components/layout/StudentPageIntro'
import type { BCall } from './Collaboration'
import './leaves.css'
export const leaveStatusLabels = { pending: '待审批', approved: '已同意', rejected: '已驳回' }
type LeaveStatus = keyof typeof leaveStatusLabels
export interface LeaveRecord {
  id: string
  studentName: string
  educationLevel: 'undergraduate' | 'postgraduate'
  approverName: string
  startsOn?: string
  endsOn?: string
  timePrecision?: 'date'
  startsAt: string
  endsAt: string
  reason: string
  status: LeaveStatus
  version: number
  createdAt: string
  decision?: { note: string } | null
}
function LeaveDateField({label, value, min, onChange, disabled}:{label:string;value:string;min:string;onChange:(value:string)=>void;disabled:boolean}) {
  const id=useId(), input=useRef<HTMLInputElement>(null)
  const openPicker=()=>{try{if(input.current?.showPicker)input.current.showPicker();else input.current?.focus()}catch{input.current?.focus()}}
  return <div className="b-date-field"><label htmlFor={id}>{label}</label><div className="b-date-control"><input id={id} ref={input} required type="date" min={min} value={value} disabled={disabled} onClick={openPicker} onChange={e=>onChange(e.target.value)}/><button type="button" className="b-date-trigger" aria-label={'选择'+label} disabled={disabled} onClick={openPicker}><CalendarDays size={22} aria-hidden="true"/><span>选日期</span></button></div></div>
}
function Decision({ item, call, refresh }: { item: any; call: BCall; refresh: () => Promise<void> }) {
  const [note, setNote] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState('')
  const act = async (action: string) => {
    setBusy(true); setError('')
    try { await call(`/b/leaves/${item.id}/decision`, { action, note, version: item.version, requestId: createRequestId() }); await refresh(); window.dispatchEvent(new Event('zhixing:leaves-changed')) }
    catch (e: any) { setError(e.message); await refresh().catch(() => {}) }
    finally { setBusy(false) }
  }
  return <div><label>审批意见<textarea maxLength={1000} value={note} onChange={e => setNote(e.target.value)} /></label>
    {error && <p role="alert">{error}</p>}<div className="b-actions">
      <button disabled={busy || !note.trim()} onClick={() => void act('approved')}>同意请假</button>
      <button disabled={busy || !note.trim()} onClick={() => void act('rejected')}>驳回申请</button>
    </div></div>
}
export function LeavePanel({ role, call, historyOnly = false, leaveId, studentHome = false, historyActions = false }: { role: string; call: BCall; historyOnly?: boolean; leaveId?: string | null; studentHome?: boolean; historyActions?: boolean }) {
  const [items, setItems] = useState<LeaveRecord[]>([]), [options, setOptions] = useState<any[]>([]),
    [level, setLevel] = useState(''), [approverId, setApprover] = useState(''),
    [startsOn, setStart] = useState(''), [endsOn, setEnd] = useState(''), [slot, setSlot] = useState('morning'), [startTime, setStartTime] = useState('08:00'), [endTime, setEndTime] = useState('12:00'), [reason, setReason] = useState(''),
    [error, setError] = useState(''), [busy, setBusy] = useState(false), [loaded, setLoaded] = useState(false)
  const refresh = async () => { setItems((await call('/b/leaves')).items) }
  useEffect(() => {
    let active = true
    void (async () => {
      try {
        const list = await call('/b/leaves')
        const settings = role === 'student' && !historyOnly ? await call('/b/leaves/approvers') : null
        if (!active) return
        setItems(list.items)
        if (settings) { setOptions(settings.items); setLevel(settings.educationLevel); setApprover(settings.items[0]?.id || '') }
        setLoaded(true)
      } catch (e: any) { if (active) setError(e.message) }
    })()
    return () => { active = false }
  }, [role, historyOnly])
  const today = new Intl.DateTimeFormat('sv-SE', {timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date())
  const rangeStart = Date.parse(startsOn+'T'+startTime+':00+08:00')
  const rangeEnd = Date.parse(endsOn+'T'+endTime+':00+08:00')
  const hours = (rangeEnd-rangeStart)/3600000
  const selectSlot = (value:string) => { setSlot(value); const times:Record<string,string[]>={morning:['08:00','12:00'],afternoon:['14:00','18:00'],all:['00:00','23:59']}; if(times[value]){setStartTime(times[value][0]);setEndTime(times[value][1])} }
  const visibleItems = [...(leaveId ? items.filter(item => item.id === leaveId) : items)].sort((a,b)=>Number(b.status==='pending')-Number(a.status==='pending') || Date.parse(a.startsAt)-Date.parse(b.startsAt))
  return <div className="b-leaves">
    {role === 'student' ? <StudentPageIntro service="leaves" title={historyOnly ? '请假审批进度' : '我的请假'}>
      <p>{historyOnly ? '查看审批结果和老师的处理意见。' : '填写请假时间和事由，提交给对应的审批老师。'}</p>
    </StudentPageIntro> : <h2>请假审批</h2>}
    {role === 'student' && historyOnly && <div className="c-actions">
      <Link className="student-progress-back" to="/student/progress">← 返回进度总览</Link>
      <Link className="c-primary" to="/student/leaves">申请请假</Link>
    </div>}
    {!historyOnly && <p>{role === 'student' ? level === 'undergraduate' ? '本科生请假 · 由所选辅导员审批' : level === 'postgraduate' ? '研究生请假 · 由所选班导师审批' : '尚未配置学生类型，请联系管理员。' : '仅展示分配给你且仍在授权范围内的申请。'}</p>}
    {error && <p role="alert">{error}</p>}
    {!loaded && !error && <p>正在加载…</p>}
    {!historyOnly && role === 'student' && loaded && !options.length && <p>暂无可选审批人，请联系管理员配置对应关系。</p>}
    {!historyOnly && role === 'student' && options.length > 0 && <form className="b-leave-form" onSubmit={e => {
      e.preventDefault(); if(!Number.isFinite(rangeStart)||!Number.isFinite(rangeEnd)||rangeEnd<=rangeStart||rangeStart<=Date.now()){setError('请选择未来的开始时间，结束时间需晚于开始时间。');return} setBusy(true); setError('')
      void (async () => {
        try {
          await call('/b/leaves', { approverId, startsAt:new Date(rangeStart).toISOString(), endsAt:new Date(rangeEnd).toISOString(), reason, requestId: createRequestId() })
          setReason(''); await refresh()
        } catch (err: any) { setError(err.message) } finally { setBusy(false) }
      })()
    }}>
      <label>审批人{options.length===1 ? <div className="b-assigned-approver">{options[0].name}<span>已由系统关联</span></div> : <select disabled={busy} value={approverId} onChange={e => setApprover(e.target.value)}>{options.map(u => <option key={u.id} value={u.id}>{u.name}</option>)}</select>}</label>
      <fieldset className="b-leave-dates"><legend>请假时间</legend><div className="b-leave-slots" role="group" aria-label="快捷时段">{[['morning','上午'],['afternoon','下午'],['all','全天'],['custom','自定义']].map(([value,label])=><button type="button" key={value} aria-pressed={slot===value} disabled={busy} onClick={()=>selectSlot(value)}>{label}</button>)}</div><div className="b-leave-date-grid">
        <LeaveDateField label="开始日期" value={startsOn} min={today} disabled={busy} onChange={value=>{setStart(value);if(!endsOn || endsOn<value)setEnd(value)}}/>
        <LeaveDateField label="结束日期" value={endsOn} min={startsOn || today} disabled={busy} onChange={setEnd}/>
      </div><div className="b-leave-date-grid b-leave-times"><label>开始时间<input required type="time" disabled={busy} value={startTime} onChange={e=>{setStartTime(e.target.value);setSlot('custom')}}/></label><label>结束时间<input required type="time" disabled={busy} value={endTime} onChange={e=>{setEndTime(e.target.value);setSlot('custom')}}/></label></div><p className="b-leave-slot-hint">快捷时段为默认时间，可按实际需要调整。</p>{hours>0&&<p className="b-leave-duration" role="status"><Clock3 size={16} aria-hidden="true"/>{startsOn} {startTime} 至 {endsOn} {endTime}</p>}</fieldset>
      <label>请假原因<textarea required maxLength={2000} placeholder="请简要说明请假事由，例如参加考试、就医等。" disabled={busy} value={reason} onChange={e => setReason(e.target.value)} /></label>
      <button className="b-leave-submit" disabled={busy}>{busy ? '正在提交…' : '提交请假申请'}</button>
    </form>}
    {loaded && !visibleItems.length && <div className="b-leave-empty"><ClipboardList size={30} aria-hidden="true"/><div><h3>{leaveId ? '找不到该请假记录' : '暂无请假记录'}</h3><p>{leaveId ? '请返回列表查看其他记录。' : '提交申请后，可在这里查看审批进度。'}</p></div></div>}
    {visibleItems.map(item => <article className={'b-leave-card'+(item.status==='pending'?' is-pending':'')} key={item.id}>
      <h3>{item.status==='pending'&&<i className="pending-leave-dot" aria-label="待审批"/>}{historyOnly ? leaveStatusLabels[item.status] : `${item.studentName} · ${leaveStatusLabels[item.status]}`}</h3>
      <p>{item.educationLevel === 'undergraduate' ? '本科生' : '研究生'} · 审批人：{item.approverName}</p>
      <p className="leave-record-time"><CalendarDays size={18}/><span>{item.timePrecision === 'date' ? item.startsOn + ' 至 ' + item.endsOn + '（含当天）' : new Date(item.startsAt).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'}) + ' 至 ' + new Date(item.endsAt).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'})}</span></p>
      <div className="leave-record-reason"><span>请假原因</span><p>{item.reason}</p></div>
      {item.decision && <p>审批意见：{item.decision.note}</p>}
      {role !== 'student' && item.status === 'pending' && <Decision item={item} call={call} refresh={refresh} />}
    </article>)}
  </div>
}
