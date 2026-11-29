import { useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { CalendarDays, ChevronLeft, ChevronRight, Plus } from 'lucide-react'
import { AppointmentDuration } from '../b/AppointmentDuration'
import { CAMPUS_BANDS, campusDate, campusIso, campusMinute, minuteLabel, shiftDay, weekStart } from '../../../server/appointment-time.mjs'
import type { PortalRole } from './config'
import { operationId, write, type Appointment, type Slot } from './api'
import { LoadState, Panel, statusLabel, useAction, useCData } from './ui'
import './appointments.css'

type Band = (typeof CAMPUS_BANDS)[number]
type Range = { id: string; start: string; end: string }
type Draft = { day: string; band: Band; ranges: Range[]; slot?: Slot }
const weekdays = ['周一', '周二', '周三', '周四', '周五', '周六', '周日']
const asMinute = (value: string) => {
  const [hour, minute] = value.split(':').map(Number)
  return hour * 60 + minute
}
const makeRange = (start: number, end: number): Range => ({ id: operationId(), start: minuteLabel(start), end: minuteLabel(end) })
const timeRange = ({ startsAt, endsAt }: Pick<Slot, 'startsAt' | 'endsAt'>) =>
  `${minuteLabel(campusMinute(startsAt))}–${minuteLabel(campusMinute(endsAt))}`
const nextMinute = (day: string, band: Band) =>
  day === campusDate() ? Math.max(band.start, Math.floor(campusMinute(Date.now()) / 5) * 5 + 5) : band.start
const availableBand = (day: string, band: Band) => day >= campusDate() && nextMinute(day, band) + 5 <= band.end

function ScheduleGrid({ week, items, student, selectedId, busy, choose }: {
  week: string; items: Slot[]; student: boolean; selectedId: string; busy: boolean;
  choose: (day: string, band: Band, slot?: Slot) => void;
}) {
  const days = weekdays.map((label, index) => ({ label, date: shiftDay(week, index) }))
  return <div className="appointment-schedule">
    <p className="appointment-scroll-hint">左右滑动查看整周</p>
    <div className="appointment-scroll" role="region" tabIndex={0} aria-label="一周预约课表，可横向滚动">
      <table className="appointment-grid">
        <thead><tr><th scope="col">时段</th>{days.map(day =>
          <th key={day.date} scope="col">{day.label}<small>{day.date.slice(5)}</small></th>)}</tr></thead>
        <tbody>{CAMPUS_BANDS.map(band => (
          <tr key={band.label}>
            <th scope="row">{band.label}<small>{minuteLabel(band.start)}–{minuteLabel(band.end)}</small></th>
            {days.map(day => {
              const entries = items.filter(slot => campusDate(slot.startsAt) === day.date &&
                campusMinute(slot.startsAt) >= band.start && campusMinute(slot.startsAt) < band.end)
              return <td key={day.date}>
                {entries.map(slot => {
                  const label = slot.status === 'booked' ? '已约' : slot.status === 'past' ? '已过期' : '可预约'
                  return <button key={slot.id} type="button" className="appointment-slot"
                    disabled={!slot.available || busy} aria-pressed={selectedId === slot.id}
                    aria-label={`${day.date} ${timeRange(slot)} ${slot.ownerName} ${label}`}
                    onClick={() => choose(day.date, band, slot)}>
                    <strong>{timeRange(slot)}</strong>
                    <small>{!slot.available ? label : student ? slot.ownerName : '可约 · 调整'}</small>
                  </button>
                })}
                {!student && availableBand(day.date, band) && <button type="button" className="appointment-add" disabled={busy}
                  aria-label={`${day.date} ${band.label}新增接待时段`} onClick={() => choose(day.date, band)}>
                  <Plus size={14} /> 添加
                </button>}
                {student && !entries.length && <span aria-label="无时段">—</span>}
              </td>
            })}
          </tr>
        ))}</tbody>
      </table>
    </div>
  </div>
}

function SlotEditor({ draft, busy, change, publish, remove }: {
  draft: Draft; busy: boolean; change: (ranges: Range[]) => void; publish: () => void; remove: () => void;
}) {
  const [interval, setInterval] = useState(30)
  const first = nextMinute(draft.day, draft.band)
  const lastRange = draft.ranges.at(-1)
  const next = lastRange ? asMinute(lastRange.end) : first
  const valid = draft.ranges.length > 0 && draft.ranges.every(({ start, end }) =>
    asMinute(start) >= first && asMinute(end) <= draft.band.end && asMinute(end) - asMinute(start) >= 5)
  function split() {
    const ranges: Range[] = []
    for (let start = first; start + interval <= draft.band.end; start += interval) {
      ranges.push(makeRange(start, start + interval))
    }
    change(ranges)
  }
  return <form className="c-form" onSubmit={event => { event.preventDefault(); if (valid) publish() }}>
    <h3>{draft.day} {draft.band.label} · {draft.slot ? '调整接待时段' : '新增接待时段'}</h3>
    {!draft.slot && <div className="appointment-split">
      <label>拆分间隔<select value={interval} onChange={event => setInterval(Number(event.target.value))}>
        {[15, 30, 45, 60].map(minutes => <option key={minutes} value={minutes}>{minutes} 分钟</option>)}
      </select></label>
      <button type="button" className="c-outline" onClick={split} disabled={busy || first + interval > draft.band.end}>按间隔拆分</button>
    </div>}
    {draft.ranges.map((range, index) => (
      <div className="appointment-range" key={range.id}>
        {(['start', 'end'] as const).map(field => (
          <label key={field}>{field === 'start' ? '开始时间' : '结束时间'}
            <input type="time" required value={range[field]} disabled={busy}
              aria-label={`第 ${index + 1} 段${field === 'start' ? '开始' : '结束'}时间`}
              min={minuteLabel(first)} max={minuteLabel(draft.band.end)}
              onChange={event => change(draft.ranges.map(item => item.id === range.id ? { ...item, [field]: event.target.value } : item))} />
          </label>
        ))}
        {!draft.slot && <button type="button" className="c-outline" disabled={busy} aria-label={`删除第 ${index + 1} 段`}
          onClick={() => change(draft.ranges.filter(item => item.id !== range.id))}>删除</button>}
      </div>
    ))}
    {!valid && !!draft.ranges.length && <p className="c-error">每段至少 5 分钟，且须位于所选大时段的剩余时间内。</p>}
    <div className="appointment-editor-actions">
      {!draft.slot && next + 5 <= draft.band.end && <button type="button" className="c-outline" disabled={busy}
        onClick={() => change([...draft.ranges, makeRange(next, Math.min(next + interval, draft.band.end))])}>添加小段</button>}
      <button className="c-primary" disabled={!valid || busy}>{draft.slot ? '保存调整' : '发布接待时段'}</button>
      {draft.slot && <button type="button" className="c-outline" disabled={busy} onClick={remove}>撤回时段</button>}
    </div>
  </form>
}

export function Appointments({ role }: { role: PortalRole }) {
  const student = role === 'student'
  const [params] = useSearchParams()
  const todayOnly = !student && params.get('view') === 'today'
  const recordsRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (todayOnly) {
      const frame = requestAnimationFrame(() => recordsRef.current?.focus())
      return () => cancelAnimationFrame(frame)
    }
  }, [todayOnly])
  const [week, setWeek] = useState(() => weekStart())
  const [selectedId, setSelectedId] = useState('')
  const [topic, setTopic] = useState('')
  const [draft, setDraft] = useState<Draft | null>(null)
  const [reason, setReason] = useState('')
  const list = useCData<{ items: Appointment[] }>('/appointments')
  const slots = useCData<{ items: Slot[] }>(`/appointments/slots?week=${week}`)
  const selected = slots.data?.items.find(slot => slot.id === selectedId && slot.available)
  const key = useRef(operationId())
  const editor = useRef<HTMLDivElement>(null)
  const action = useAction(() => { list.reload(); slots.reload() })
  const bookings = list.data?.items ?? []
  const today = campusDate()
  const visibleBookings = todayOnly
    ? bookings.filter(item => item.status === 'scheduled' && campusDate(item.startsAt) === today)
      .sort((a, b) => a.startsAt.localeCompare(b.startsAt))
    : bookings
  const changed = () => { key.current = operationId() }

  function changeWeek(next: string) {
    setWeek(next)
    setSelectedId('')
    setDraft(null)
    changed()
  }

  function choose(day: string, band: Band, slot?: Slot) {
    if (student && slot) {
      setSelectedId(slot.id)
    } else if (!student) {
      const start = slot ? campusMinute(slot.startsAt) : nextMinute(day, band)
      const end = slot ? campusMinute(slot.endsAt) : Math.min(start + 30, band.end)
      setDraft({ day, band, slot, ranges: [makeRange(start, end)] })
    }
    changed()
    requestAnimationFrame(() => editor.current?.focus())
  }

  function saveDraft(current: Draft, remove = false) {
    const ranges = remove ? [] : current.ranges.map(({ start, end }) => ({
      startsAt: campusIso(current.day, asMinute(start)),
      endsAt: campusIso(current.day, asMinute(end)),
    }))
    const slot = current.slot
    const payload = { ...(!remove && ranges[0]), action: remove ? 'remove' : 'update', version: slot?.version, requestId: key.current }
    void action.run(() => slot
      ? write('/appointments/slots/' + slot.id, payload, 'PATCH')
      : write('/appointments/slots', { slots: ranges, requestId: key.current }),
    remove ? '接待时段已撤回' : slot ? '接待时段已更新' : '接待时段已发布',
    () => { setDraft(null); changed() })
  }

  return <div className="c-page appointment-page">
    <h1>{student ? '申请预约' : '预约与排班'}</h1>
    <Panel title={student ? '选择预约时段' : '每周接待课表'}>
      <div className="appointment-tools">
        <span className="appointment-date"><CalendarDays size={16} /> {week} 至 {shiftDay(week, 6)}</span>
        <div className="appointment-week-controls">
          <button className="c-outline" disabled={action.busy} aria-label="上一周" onClick={() => changeWeek(shiftDay(week, -7))}><ChevronLeft size={17} /></button>
          <button className="c-outline" disabled={action.busy} onClick={() => changeWeek(weekStart())}>本周</button>
          <button className="c-outline" disabled={action.busy} aria-label="下一周" onClick={() => changeWeek(shiftDay(week, 7))}><ChevronRight size={17} /></button>
        </div>
      </div>
      <p className="appointment-hint">{student ? '选择可约时段后填写事项。灰色时段已约或已过期。' : '点击大时段添加小段，也可点已发布的空闲时段进行调整。'} 校园时间（UTC+8）</p>
      <LoadState resource={slots}>
        <ScheduleGrid week={week} items={slots.data?.items ?? []} student={student}
          selectedId={student ? selectedId : draft?.slot?.id ?? ''} busy={action.busy} choose={choose} />
      </LoadState>
      <div ref={editor} tabIndex={-1} className="appointment-editor">
        {student ? <form className="c-form" onSubmit={event => {
          event.preventDefault()
          if (!selected || !topic.trim()) return
          void action.run(() => write('/appointments', {
            slotId: selected.id, version: selected.version, topic, requestId: key.current,
          }), '预约已提交', () => { setSelectedId(''); setTopic(''); changed() })
        }}>
          <p>{selected ? `已选：${campusDate(selected.startsAt)} ${timeRange(selected)} · ${selected.ownerName}`
            : selectedId ? '该时段已不可约，请重新选择。' : '请先选择一个可约时段。'}</p>
          <label>预约事项<input required maxLength={200} value={topic} disabled={!selected || action.busy}
            onChange={event => { setTopic(event.target.value); changed() }} /></label>
          <AppointmentDuration key={topic.trim()} topic={topic.trim()} disabled={!selected || action.busy} />
          <p className="appointment-hint">接待时间以所选课表时段为准。</p>
          <button className="c-primary" disabled={!selected || !topic.trim() || action.busy}>提交预约</button>
        </form> : draft && <SlotEditor draft={draft} busy={action.busy}
          change={ranges => { setDraft({ ...draft, ranges }); changed() }}
          publish={() => saveDraft(draft)} remove={() => saveDraft(draft, true)} />}
        {action.feedback}
      </div>
    </Panel>
    <div ref={recordsRef} tabIndex={-1}>
    <Panel title={todayOnly ? "今日预约记录" : "预约记录"}>
      {todayOnly && <Link className="text-button" to="/counselor/appointments">查看全部预约</Link>}
      <LoadState resource={list}>
        {visibleBookings.some(item => item.status === 'scheduled' && Date.parse(item.startsAt) > Date.now()) && <label>
          取消说明 <input className="c-input" maxLength={200} value={reason} onChange={event => { setReason(event.target.value); changed() }} />
        </label>}
        {visibleBookings.map(item => <div className="c-row" key={item.id}>
          <span className="c-grow"><strong>{item.topic}</strong>
            <small>{campusDate(item.startsAt)} · {timeRange(item)} · {student ? item.ownerName : item.studentName} · {statusLabel(item.status)}</small>
          </span>
          {item.status === 'scheduled' && Date.parse(item.startsAt) > Date.now() && <button className="c-outline"
            disabled={action.busy || !reason.trim()} onClick={() => void action.run(
              () => write('/appointments/' + item.id + '/cancel', { version: item.version, reason, requestId: key.current }),
              '预约已取消', () => { changed(); setReason('') },
            )}>取消预约</button>}
        </div>)}
        {!visibleBookings.length && <p>{todayOnly ? '今天没有预约。' : '暂无预约记录。'}</p>}
      </LoadState>
    </Panel>
    </div>
  </div>
}
