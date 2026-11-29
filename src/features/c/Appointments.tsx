import { useRef, useState } from "react";
import type { PortalRole } from "./config";
import { operationId, write, type Appointment, type AppointmentBookingMode, type AppointmentCategory, type Slot } from "./api";
import { LoadState, Panel, statusLabel, useAction, useCData } from "./ui";
import { request } from "../../lib/api";
import { useSearchParams } from "react-router-dom";
import { AppointmentChat, useAppointmentActivity } from "./AppointmentChat";

type Advice = { category: AppointmentCategory | "unknown"; minutes: number | null; reason: string; engine: "rule" | "model" };
const categoryNames: Record<AppointmentCategory, string> = { consultation: "普通沟通", signature: "签字或盖章", academic: "学业面谈" };
const date = (s?: string) => s ? new Date(s).toLocaleString("zh-CN", { weekday: "short", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "待排班";
const clock = (s: string) => new Date(s).toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" });
const weekStart = (value: string) => { const d = new Date(value); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d; };
const weekLabel = (value: string) => { const d = weekStart(value); return `${d.getMonth() + 1}月${d.getDate()}日当周`; };
const weekDays = (value: string) => Array.from({ length: 7 }, (_, i) => { const d = weekStart(value); d.setDate(d.getDate() + i); return d; });

function WeeklyWindows({ slots, selected, onToggle }: { slots: Slot[]; selected: string[]; onToggle: (id: string) => void }) {
  if (!slots.length) return <p>当前没有开放窗口，请稍后查看。</p>;
  const owner = slots.find(slot => slot.id === selected[0])?.counselorId;
  const weeks = new Map(slots.map(slot => [weekLabel(slot.startsAt), slot.startsAt]));
  return <>
    <p>选择同一位辅导员的最多两个意向窗口，可横向浏览全周。窗口排满后仍可申请候补。</p>
    {[...weeks].map(([week, startsAt]) => <section className="c-appointment-week" key={week}>
      <h3>{week}</h3>
      <div className="c-appointment-days" tabIndex={0} aria-label={`${week}开放预约窗口，可横向滚动`}>
        {weekDays(startsAt).map(day => {
          const daySlots = slots.filter(slot => new Date(slot.startsAt).toDateString() === day.toDateString());
          return <div className="c-appointment-day" key={day.toISOString()}>
            <strong>{day.toLocaleDateString("zh-CN", { weekday: "short", month: "numeric", day: "numeric" })}</strong>
            {daySlots.length ? daySlots.map(slot => {
              const chosen = selected.includes(slot.id);
              const disabled = !slot.available || (!chosen && (selected.length === 2 || (owner && owner !== slot.counselorId)));
              const status = !slot.available ? "已结束" : slot.full ? "普通时段已满" : "可申请";
              const signing = slot.quickSigningAvailable ? "可申请穿插签字" : "穿插签字可候补";
              return <button type="button" key={slot.id} className={`c-appointment-slot ${chosen ? "is-selected" : ""}`} disabled={!!disabled} aria-pressed={chosen} onClick={() => onToggle(slot.id)}>
                <strong>{clock(slot.startsAt)}–{clock(slot.endsAt)}</strong>
                <span>{slot.ownerName}</span><small>{status}</small>
                {slot.available && slot.allowQuickSigning && <small>{signing}</small>}
              </button>;
            }) : <span>未开放</span>}
          </div>;
        })}
      </div>
    </section>)}
  </>;
}

function bookingDetails(appointment: Appointment) {
  const mode = appointment.bookingMode === "quick-signing" ? "短签字" : appointment.bookingMode === "shareable" ? "同意穿插签字" : "独立预约";
  return [appointment.category && categoryNames[appointment.category], appointment.minutes && `${appointment.minutes} 分钟`, mode].filter(Boolean).join(" · ");
}
export function Appointments({ role }: { role: PortalRole }) {
  const [query] = useSearchParams();
  const initialTopic = (query.get('topic') || '').slice(0, 200);
  const student = role === "student";
  const list = useCData<{ items: Appointment[] }>("/appointments");
  const slots = useCData<{ items: Slot[] }>("/appointments/slots");
  const [activeChat, setActiveChat] = useState<string | null>(null);
  const [onlyWaiting, setOnlyWaiting] = useState(false);
  useAppointmentActivity(list.refresh);
  const appointments = list.data?.items || [];
  const waitingCount = appointments.filter(appointment => appointment.needsReply).length;
  const displayed = onlyWaiting ? appointments.filter(appointment => appointment.needsReply || appointment.id === activeChat) : appointments;
  const [selected, setSelected] = useState<string[]>([]);
  const [topic, setTopic] = useState(initialTopic);
  const [minutes, setMinutes] = useState(initialTopic ? "20" : "");
  const [category, setCategory] = useState<AppointmentCategory>(initialTopic ? "academic" : "consultation");
  const [bookingMode, setBookingMode] = useState<AppointmentBookingMode>("exclusive");
  const [allowQuickSigning, setAllowQuickSigning] = useState(false);
  const [starts, setStarts] = useState("");
  const [ends, setEnds] = useState("");
  const [reason, setReason] = useState("");
  const [deadline, setDeadline] = useState<Record<string, string>>({});
  const [outcome, setOutcome] = useState<Record<string, string>>({});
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
  const validRequest = selected.length > 0 && !!topic.trim() && validMinutes && (bookingMode !== "quick-signing" || quickWindowSelected);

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
  return <div className="c-page c-appointments">
    <h1>{student ? "申请预约" : "预约与排班"}</h1>
    <Panel title={student ? "开放预约窗口" : "生成接待窗口"}>
      <form className="c-form" onSubmit={e => {
        e.preventDefault();
        if (student ? !validRequest : !validTime) return;
        void action.run(
          () => student
            ? write("/appointments", { slotIds: selected, topic, minutes: estimate, category, bookingMode, requestId: key.current })
            : write("/appointments/slots", { startsAt: new Date(starts).toISOString(), endsAt: new Date(ends).toISOString(), allowQuickSigning }),
          student ? "申请已提交，等待辅导员排班" : "预约窗口已开放",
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
          <label>预约事项<input required maxLength={200} value={topic} placeholder="例如：签字，预计3分钟" onChange={e => {
            setTopic(e.target.value);
            topicRef.current = e.target.value.trim();
            setAdvice(null);
            setAdviceMessage("");
            setBookingMode("exclusive");
            key.current = operationId();
          }} /></label>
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
          <LoadState resource={slots}><WeeklyWindows slots={slotItems} selected={selected} onToggle={updateSelection} /></LoadState>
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
    </Panel>
    {!student && <Panel title="已开放窗口"><LoadState resource={slots}>
      {slotItems.map(slot => <div className="c-row" key={slot.id}>
        <span className="c-grow">{date(slot.startsAt)}–{clock(slot.endsAt)}
          <small>{slot.available ? (slot.full ? "普通时段已满" : "开放预约") : "已结束"} · {slot.allowQuickSigning ? "允许穿插签字" : "独立安排"}</small>
        </span>
        <button disabled={action.busy || !slot.available} onClick={() => void action.run(() => write("/appointments/batch", { slotId: slot.id }), "排班已生成")}>生成排班</button>
      </div>)}
      {!slotItems.length && <p>尚未开放窗口。</p>}
    </LoadState></Panel>}
    <Panel title={student ? "申请进度与候补结果" : "预约申请与排班结果"}><LoadState resource={list}>
      {!student && <div className="c-appointment-inbox" role="group" aria-label="筛选预约对话">
        <button type="button" aria-pressed={!onlyWaiting} onClick={() => setOnlyWaiting(false)}>全部预约</button>
        <button type="button" aria-pressed={onlyWaiting} onClick={() => setOnlyWaiting(true)}>待回复（{waitingCount}）</button>
      </div>}
      {displayed.length > 0 && <label>取消说明<input className="c-input" maxLength={200} value={reason} onChange={e => setReason(e.target.value)} /></label>}
      {displayed.map(a => {
        const peerName = student ? a.ownerName : a.studentName;
        const chatOpen = activeChat === a.id;
        return <div className="c-appointment-entry" key={a.id}>
          <div className="c-row">
            <span className="c-grow">
              <strong>{a.topic}</strong>
              <small>{date(a.startsAt)}{a.startsAt && a.endsAt ? "–" + clock(a.endsAt) : ""} · {peerName} · {statusLabel(a.status)}</small>
              <small>{bookingDetails(a)}</small>
            </span>
            {!student && (a.status === "pending" || a.status === "waitlisted") && <div className="c-appointment-actions">
              <input aria-label="办理截止时间" type="datetime-local" value={deadline[a.id] || ""} onChange={e => setDeadline(v => ({ ...v, [a.id]: e.target.value }))} />
              <button disabled={action.busy || !deadline[a.id]} onClick={() => void action.run(
                () => write("/appointments/" + a.id + "/confirm-deadline", { deadlineAt: new Date(deadline[a.id]).toISOString(), version: a.version, requestId: operationId() }, "PATCH"),
                "办理期限已设置")}>确认办理期限</button>
            </div>}
            {(a.status === "pending" || a.status === "scheduled" || a.status === "waitlisted") && <button disabled={action.busy} onClick={() => void action.run(
              () => write("/appointments/" + a.id + "/cancel", { version: a.version, reason, requestId: key.current }),
              "预约已取消", () => { key.current = operationId(); setReason(""); })}>取消预约</button>}
          </div>
          {(a.status === "pending" || a.status === "waitlisted" || a.confirmDeadlineAt) && <p>办理截止时间：{a.confirmDeadlineAt ? date(a.confirmDeadlineAt) : "待辅导员设置"}</p>}
          {student && a.outcome && <p>帮扶结果：{a.outcome}</p>}
          {!student && a.status === "scheduled" && <div className="c-appointment-actions">
            <input aria-label="帮扶结果" maxLength={1000} placeholder="填写本次帮扶结果" value={outcome[a.id] || ""} onChange={e => setOutcome(v => ({ ...v, [a.id]: e.target.value }))} />
            <button disabled={action.busy || !outcome[a.id]?.trim()} onClick={() => void action.run(
              () => write("/appointments/" + a.id + "/complete", { outcome: outcome[a.id], version: a.version, requestId: operationId() }, "PATCH"),
              "帮扶结果已记录", () => setOutcome(v => ({ ...v, [a.id]: "" })))}>完成并记录结果</button>
          </div>}
          <div className="c-appointment-chat-actions">
            <button type="button" aria-expanded={chatOpen} aria-controls={chatOpen ? "appointment-chat-" + a.id : undefined}
              onClick={() => setActiveChat(chatOpen ? null : a.id)}>
              {chatOpen ? "收起对话" : student ? "联系辅导员" : "与学生对话"}
            </button>
            {a.unread > 0 && <span>{a.unread} 条未读</span>}
            {!student && a.needsReply && <span className="c-chat-pending">待回复</span>}
          </div>
          {chatOpen && <AppointmentChat id={a.id} peerName={peerName} onChange={list.refresh} />}
        </div>;
      })}
      {!displayed.length && <p>{onlyWaiting ? "目前没有待回复的预约对话。" : "暂无申请记录。"}</p>}
    </LoadState></Panel>
  </div>;
}
