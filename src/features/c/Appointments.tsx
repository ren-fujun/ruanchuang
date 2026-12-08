import { AppointmentAdvice } from './AppointmentAdvice';
import { AvailabilityGrid } from './AvailabilityGrid';
import './staff-appointments.css';
import { CalendarDays, ArrowLeft } from "lucide-react";
import "./student-appointments.css";
import { useEffect, useRef, useState } from "react";
import type { PortalRole } from "./config";
import { operationId, write, type Appointment, type AppointmentBookingMode, type AppointmentCategory, type Slot } from "./api";
import { LoadState, Panel, statusLabel, useAction, useCData } from "./ui";
import { request } from "../../lib/api";
import { Link, useSearchParams } from "react-router-dom";
import { AppointmentChat, useAppointmentActivity } from "./AppointmentChat";
import { AppointmentWeek } from "./AppointmentWeek";
import { StudentPageIntro } from "../../components/layout/StudentPageIntro";

type Advice = { category: AppointmentCategory | "unknown"; minutes: number | null; reason: string; engine: "rule" | "model" };
const categoryNames: Record<AppointmentCategory, string> = { consultation: "普通沟通", signature: "签字或盖章", academic: "学业面谈" };
const date = (s?: string) => s ? new Date(s).toLocaleString("zh-CN", { weekday: "short", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "待排班";
function OutcomeEditor({ appointment, onSaved }: { appointment: Appointment; onSaved: () => void }) {
  const [notes, setNotes] = useState(''), [busy, setBusy] = useState(false), [message, setMessage] = useState('');
  const revision = useRef(0), current = useRef(appointment);
  current.current = appointment;
  const action = useAction(onSaved);
  async function organize() {
    const input = notes, rev = revision.current, version = appointment.version;
    setBusy(true); setMessage('');
    try {
      const { item } = await write<{ item: { draft: string; engine: string } }>(`/appointments/${appointment.id}/outcome-draft`, { notes: input, version });
      if (revision.current !== rev || current.current.version !== version) { setMessage('内容或预约已变化，保留当前输入。'); return; }
      if (item.engine === 'model-organized') { setNotes(item.draft); revision.current++; setMessage('已整理原始要点，请核对后确认保存。'); }
      else setMessage('本次保留原始要点，可直接编辑并保存。');
    } catch { setMessage('暂时无法整理，原始输入已保留。'); }
    finally { setBusy(false); }
  }
  return <div className="c-appointment-actions c-outcome-editor"><label>帮扶结果<textarea aria-label="帮扶结果" maxLength={2000} placeholder="填写处理要点，可用分号或换行分隔" value={notes} onChange={e => { revision.current++; setNotes(e.target.value); }} /></label><button disabled={busy || action.busy || !notes.trim() || notes.length > 1000} onClick={() => void organize()}>{busy ? '正在整理…' : '整理处理要点'}</button>{message && <p role="status">{message}</p>}<button disabled={busy || action.busy || !notes.trim()} onClick={() => void action.run(() => write(`/appointments/${appointment.id}/complete`, { outcome: notes, version: appointment.version, requestId: operationId() }, 'PATCH'), '帮扶结果已记录', () => { revision.current++; setNotes(''); })}>完成并记录结果</button>{action.feedback}</div>;
}
const clock = (s: string) => new Date(s).toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" });
function bookingDetails(appointment: Appointment) {
  const mode = appointment.bookingMode === "quick-signing" ? "短签字" : appointment.bookingMode === "shareable" ? "同意穿插签字" : "独立预约";
  return [appointment.category && categoryNames[appointment.category], appointment.minutes && `${appointment.minutes} 分钟`, mode].filter(Boolean).join(" · ");
}
export function Appointments({ role, historyOnly = false }: { role: PortalRole; historyOnly?: boolean }) {
  const [query, setQuery] = useSearchParams();
  const requestedChat = query.get("chat");
  const initialTopic = (query.get('topic') || '').slice(0, 200);
  const initialMinutes = Number(query.get('minutes'));
  const consultationSessionId = historyOnly ? '' : query.get('consultationSessionId') || '';
  const ticketId = historyOnly ? '' : query.get('ticketId') || '';
  const consultationTurnText = query.get('consultationTurn');
  const consultationTurn = consultationTurnText === null ? undefined : Number(consultationTurnText);
  const [consultationSummary, setConsultationSummary] = useState(() => sessionStorage.getItem(`consultation-draft:${consultationSessionId}`) || initialTopic);
  const validInitialMinutes = Number.isInteger(initialMinutes) && initialMinutes >= 1 && initialMinutes <= 120;
  const student = role === "student";
  const list = useCData<{ items: Appointment[] }>("/appointments");
  const slots = useCData<{ items: Slot[] }>(historyOnly ? null : "/appointments/slots");
  const [activeChat, setActiveChat] = useState<string | null>(null);
  const [onlyWaiting, setOnlyWaiting] = useState(false);
  useAppointmentActivity(list.refresh);
  const appointments = list.data?.items || [];
  const readRequests=useRef(new Set<string>());
  useEffect(()=>{if(student||!list.data)return;let active=true;const visible=new Set(list.data.items.map(a=>a.id));void request<{notifications:{id:string;type:string;appointmentId?:string;read:boolean}[]}>('/notifications').then(async({notifications})=>{if(!active)return;const fresh=notifications.filter(n=>!n.read&&n.type==='appointment_request'&&visible.has(n.appointmentId||'')&&!readRequests.current.has(n.id));await Promise.all(fresh.map(async n=>{await request('/notifications/'+encodeURIComponent(n.id)+'/read',{method:'POST',body:'{}'});readRequests.current.add(n.id)}));if(active&&fresh.length)window.dispatchEvent(new Event('zhihui:refresh-unread'))}).catch(()=>{});return()=>{active=false}},[student,list.data]);

  const waitingCount = appointments.filter(appointment => appointment.needsReply).length;
  const displayed = onlyWaiting ? appointments.filter(appointment => appointment.needsReply || appointment.id === activeChat) : appointments;
  useEffect(() => {
    if (requestedChat) setActiveChat(requestedChat);
  }, [requestedChat]);
  const notifiedChatReady = requestedChat === activeChat && list.data?.items.some(item => item.id === activeChat);
  useEffect(() => {
    if (notifiedChatReady) document.getElementById("appointment-chat-" + requestedChat)?.scrollIntoView({ block: "center" });
  }, [notifiedChatReady, requestedChat]);
  function toggleChat(id: string) {
    setActiveChat(activeChat === id ? null : id);
    if (requestedChat) setQuery(current => {
      const next = new URLSearchParams(current);
      next.delete("chat");
      return next;
    }, { replace: true });
  }
  const [selected, setSelected] = useState<string[]>([]);
  const [topic, setTopic] = useState(initialTopic);
  const [minutes, setMinutes] = useState(validInitialMinutes ? String(initialMinutes) : initialTopic ? "20" : "");
  const [category, setCategory] = useState<AppointmentCategory>(initialTopic ? "academic" : "consultation");
  const [bookingMode, setBookingMode] = useState<AppointmentBookingMode>("exclusive");
  const [allowQuickSigning, setAllowQuickSigning] = useState(false);
  const [starts, setStarts] = useState("");
  const [ends, setEnds] = useState("");
  const [reason, setReason] = useState("");
  const [cancelling,setCancelling]=useState<string|null>(null);
  const [deadline, setDeadline] = useState<Record<string, string>>({});
  const [adviceBusy, setAdviceBusy] = useState(false);
  const [advice, setAdvice] = useState<Advice | null>(null);
  const [adviceMessage, setAdviceMessage] = useState("");
  const key = useRef(operationId());
  const topicRef = useRef(initialTopic.trim());
  const action = useAction(() => { list.reload(); slots.reload(); });
  const slotItems = slots.data?.items || [];
  const hasQuickWindow = (ids: string[]) => slotItems.some(slot => ids.includes(slot.id) && slot.allowQuickSigning && slot.available);
  const estimate = Number(minutes);
  const validMinutes = Number.isInteger(estimate) && estimate >= 1 && estimate <= 120;
  const quickWindowSelected = hasQuickWindow(selected);
  const validTime = Date.parse(starts) > Date.now() && Date.parse(ends) > Date.parse(starts) && Date.parse(starts) % 300000 === 0 && Date.parse(ends) % 300000 === 0;
  const validRequest = selected.length > 0 && !!topic.trim() && (!consultationSessionId || !!consultationSummary.trim()) && validMinutes && (bookingMode !== "quick-signing" || quickWindowSelected);

  function updateSelection(id: string) {
    const updated = selected.includes(id) ? selected.filter(value => value !== id) : [...selected, id];
    setSelected(updated);
    if (!hasQuickWindow(updated)) setBookingMode("exclusive");
    key.current = operationId();
  }

  function updateCategory(value: AppointmentCategory) {
    setCategory(value);
    setBookingMode("exclusive");
    key.current = operationId();
  }

  async function suggest() {
    const requestedTopic = topic.trim();
    if (!requestedTopic) { setAdviceMessage("请先描述预约事项，再获取建议。"); return; }
    setAdviceBusy(true);
    setAdvice(null);
    setAdviceMessage("");
    try {
      const result = await request<{ item: Advice }>("/appointments/advice", { method: "POST", body: JSON.stringify({ text: requestedTopic }) });
      if (topicRef.current === requestedTopic) setAdvice(result.item);
    } catch {
      if (topicRef.current === requestedTopic) setAdviceMessage("暂时无法生成建议，可以直接填写预计时长。");
    } finally {
      setAdviceBusy(false);
    }
  }

  function applyAdvice() {
    if (advice?.minutes == null) return;
    setMinutes(String(advice.minutes));
    if (advice.category !== "unknown") setCategory(advice.category);
    setBookingMode("exclusive");
    key.current = operationId();
  }
  return <div className={ "c-page c-appointments" + (student ? " student-appointments" : "") }>
    {student ? <StudentPageIntro service="appointments" title={historyOnly ? "预约沟通进度" : "申请预约"} /> : <h1>{historyOnly ? "预约沟通进度" : "预约与排班"}</h1>}
    {historyOnly && <div className="c-actions">
      <Link className="student-progress-back" to="/student/progress">← 返回进度总览</Link>
      <Link className="c-primary" to="/student/appointments">查看周课表</Link>
    </div>}
    {!historyOnly && student && <Panel title="选择预约时段">
      <p>已开放时段有空位即可预约成功，满额自动候补，无需辅导员再次确认。</p>
      <form className="c-form" onSubmit={e => {
        e.preventDefault();
        if (student ? !validRequest : !validTime) return;
        void action.run(
          () => student
            ? write("/appointments", { slotIds: selected, topic, minutes: estimate, category, bookingMode, ...(consultationSessionId ? { consultationSessionId, consultationSummary, consultationTurn } : {}), ...(ticketId ? { ticketId } : {}), requestId: key.current })
            : write("/appointments/slots", { startsAt: new Date(starts).toISOString(), endsAt: new Date(ends).toISOString(), allowQuickSigning }),
          student ? "已提交：有空位自动预约，满额进入候补，请查看下方结果" : "预约窗口已开放",
          () => {
            key.current = operationId();
            setTopic("");
            topicRef.current = "";
            setSelected([]);
            setMinutes("");
            setCategory("consultation");
            setBookingMode("exclusive");
            setAdvice(null);
            setAdviceMessage("");
            setStarts("");
            setEnds("");
            setAllowQuickSigning(false);
          },
        );
      }}>
        {student ? <>
          <LoadState resource={slots}><AppointmentWeek slots={slotItems} selected={selected} onToggle={updateSelection} /></LoadState>
          <label>预约事项<input required maxLength={200} value={topic} placeholder="例如：签字，预计3分钟" onChange={e => {
            setTopic(e.target.value);
            topicRef.current = e.target.value.trim();
            setAdvice(null);
            setAdviceMessage("");
            setBookingMode("exclusive");
            key.current = operationId();
          }} /></label>
          {consultationSessionId && <label>确认给老师的诉求摘要<textarea required maxLength={2000} value={consultationSummary} onChange={e => { setConsultationSummary(e.target.value); key.current = operationId(); }} /></label>}
          <div className="c-appointment-actions">
            <button type="button" disabled={adviceBusy || !topic.trim()} onClick={() => void suggest()}>{adviceBusy ? "正在生成建议…" : "获取 AI 时长建议"}</button>
            {advice?.minutes != null && <button type="button" onClick={applyAdvice}>采用建议</button>}
          </div>
          {(advice || adviceMessage) && <p role="status">{advice
            ? [advice.engine === "model" ? "模型建议" : "规则建议", advice.category !== "unknown" && categoryNames[advice.category], advice.minutes != null && advice.minutes + " 分钟", advice.reason].filter(Boolean).join(" · ")
            : adviceMessage}</p>}
          <div className="c-appointment-fields">
            <label>事项类型<select value={category} onChange={e => updateCategory(e.target.value as AppointmentCategory)}>
              {Object.entries(categoryNames).map(([value, name]) => <option value={value} key={value}>{name}</option>)}
            </select></label>
            <label>预计时长（分钟）<input type="number" min="1" max="120" step="1" required value={minutes} placeholder="如 3 或 10" onChange={e => {
              setMinutes(e.target.value);
              if (bookingMode === "quick-signing" && (Number(e.target.value) < 1 || Number(e.target.value) > 5)) setBookingMode("exclusive");
              key.current = operationId();
            }} /></label>
          </div>
          {quickWindowSelected && category === "consultation" && <label className="c-choice">
            <input type="checkbox" checked={bookingMode === "shareable"} onChange={e => {
              setBookingMode(e.target.checked ? "shareable" : "exclusive");
              key.current = operationId();
            }} />
            <span>我同意沟通过程中穿插短签字<small>涉及个人情况时，请保留独立预约。</small></span>
          </label>}
          {quickWindowSelected && category === "signature" && validMinutes && estimate <= 5 && <label className="c-choice">
            <input type="checkbox" checked={bookingMode === "quick-signing"} onChange={e => {
              setBookingMode(e.target.checked ? "quick-signing" : "exclusive");
              key.current = operationId();
            }} />
            <span>只需签字或盖章，可接受穿插办理<small>系统会从允许穿插的窗口里安排时间，排不开时进入候补。</small></span>
          </label>}
        </> : <>
          <label>开始时间<input required type="datetime-local" step="300" value={starts} onChange={e => setStarts(e.target.value)} /></label>
          <label>结束时间<input required type="datetime-local" step="300" value={ends} onChange={e => setEnds(e.target.value)} /></label>
          <label className="c-choice">
            <input type="checkbox" checked={allowQuickSigning} onChange={e => setAllowQuickSigning(e.target.checked)} />
            <span>允许穿插签字<small>仅在学生同意的普通沟通中安排，每次最多5分钟。同一时间只安排一位签字学生。</small></span>
          </label>
          {starts && ends && !validTime && <p role="alert">请选择未来的窗口，结束时间须晚于开始，起止时间按5分钟对齐。</p>}
        </>}
        {action.feedback}<button className="c-primary" disabled={action.busy || (student ? !validRequest : !validTime)}>{student ? "提交申请（" + selected.length + "/2）" : "开放预约窗口"}</button>
      </form>
    </Panel>}
    {student&&!historyOnly&&<details className="student-busy-overview"><summary>查看老师公开的忙碌时段</summary><AvailabilityGrid slots={slotItems} readOnly onSaved={()=>{}}/></details>}
    {!student && <Panel title="接待时间 · 半小时排班"><LoadState resource={slots}><AvailabilityGrid slots={slotItems} appointments={appointments} onSaved={()=>slots.reload()}/>
    </LoadState></Panel>}
    <Panel title={student ? "预约沟通记录" : "预约申请与排班结果"}><LoadState resource={list}>
      {historyOnly && action.feedback}
      {!student && <div className="c-appointment-inbox" role="group" aria-label="筛选预约对话">
        <button type="button" aria-pressed={!onlyWaiting} onClick={() => setOnlyWaiting(false)}>全部预约</button>
        <button type="button" aria-pressed={onlyWaiting} onClick={() => setOnlyWaiting(true)}>待回复（{waitingCount}）</button>
      </div>}

      {displayed.map(a => {
        const peerName = student ? a.ownerName : a.studentName;
        const chatOpen = activeChat === a.id;
        return <div className="c-appointment-entry booking-simple" key={a.id}>
          <div className="c-row">
            <span className="c-grow">
              <strong className="booking-topic">{a.topic}</strong>
              <div className="booking-time"><CalendarDays size={18}/>{date(a.startsAt)}{a.startsAt && a.endsAt ? "–"+clock(a.endsAt):""}</div><small>{peerName} · {statusLabel(a.status)}</small>

            </span>

            {['pending','scheduled','waitlisted'].includes(a.status)&&<button type="button" className="appointment-cancel-trigger" onClick={()=>{setCancelling(cancelling===a.id?null:a.id);setReason('')}}>取消预约</button>}
          </div>
          {cancelling===a.id&&<div className="appointment-cancel-box"><strong>取消本次预约</strong><label>原因说明（选填）<textarea maxLength={200} value={reason} onChange={e=>setReason(e.target.value)} placeholder="向对方说明时间变动或其他原因"/></label><div><button type="button" disabled={action.busy} onClick={()=>void action.run(()=>write('/appointments/'+a.id+'/cancel',{version:a.version,reason,requestId:key.current}),'预约已取消',()=>{key.current=operationId();setReason('');setCancelling(null)})}>确认取消</button><button type="button" onClick={()=>setCancelling(null)}>保留预约</button></div></div>}

          {!student && a.consultationSummary && <section className="c-consultation-summary"><strong>学生确认的咨询交接摘要</strong><p>学生陈述：{a.consultationSummary.studentStatement}</p>{a.consultationSummary.goal&&<p>希望获得的帮助：{a.consultationSummary.goal}</p>}{a.consultationSummary.policyReferences?.map((r,i)=><p key={i}>依据：{r.title} · {r.source}</p>)}{a.consultationSummary.materials?.map((m,i)=><p key={`material-${i}`}>依据中的材料要求：{m.text}</p>)}{a.consultationSummary.questions?.length ? <p>待确认问题：{a.consultationSummary.questions.join("；")}</p> : null}</section>}
          {(a as Appointment & {cancelReason?:string}).cancelReason&&<p className="appointment-cancel-reason">取消原因：{(a as Appointment & {cancelReason?:string}).cancelReason}</p>}
          {student && a.outcome && <p>帮扶结果：{a.outcome}</p>}
          {!student&&<AppointmentAdvice appointment={a}/>}
          <div className="c-appointment-chat-actions">
            <button type="button" aria-expanded={chatOpen} aria-controls={chatOpen ? "appointment-chat-" + a.id : undefined}
              onClick={() => toggleChat(a.id)}>
              {chatOpen ? "收起对话" : student ? "联系辅导员" : "与学生对话"}
            </button>
            {a.unread > 0 && <span>{a.unread} 条未读</span>}
            {!student && a.needsReply && <span className="c-chat-pending">待回复</span>}
          </div>
          {chatOpen && <AppointmentChat id={a.id} peerName={peerName} onChange={list.refresh} />}
        </div>;
      })}
      {!displayed.length && <div className="student-record-empty"><CalendarDays size={30} aria-hidden="true"/><div><h3>{onlyWaiting ? "暂无待回复对话" : "暂无预约记录"}</h3><p>{onlyWaiting ? "收到新消息后，可在这里继续沟通。" : "提交预约后，可在这里查看安排、候补状态和沟通进度。"}</p></div></div>}
    </LoadState></Panel>
  </div>;
}
