import { useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { CalendarDays, ChevronLeft, ChevronRight, Plus } from 'lucide-react'
import { campusDate, campusMinute, minuteLabel, shiftDay, weekStart } from '../../../server/appointment-time.mjs'
import { useApi } from '../../lib/useApi'
import { request } from '../../lib/api'
import './work-tools.css'

type Entry = {
  id: string; title: string; startsAt: string; endsAt: string; kind: 'personal' | 'appointment' | 'busy'
  status?: string; version?: number; href?: string; todo?: boolean; allDay?: boolean; done?: boolean
}
type Draft = { id?: string; version?: number; title: string; day: string; start: string; end: string; todo: boolean; allDay: boolean }
const weekdays = ['周一', '周二', '周三', '周四', '周五', '周六', '周日']
const category = { personal: '日程', appointment: '学生预约', busy: '接待忙碌' }
const timeLabel = (time: string) => minuteLabel(campusMinute(time))
const dayLabel = (day: string) => day.slice(5).replace('-', '/')
const matchesDay = (entry: Entry, day: string) => Date.parse(entry.startsAt) < Date.parse(shiftDay(day, 1) + 'T00:00:00+08:00') &&
  Date.parse(entry.endsAt) > Date.parse(day + 'T00:00:00+08:00')

export function CounselorCalendar() {
  const [params] = useSearchParams()
  const today = campusDate()
  const targetDay = params.get('day') || ''
  const initialDay = /^20\d{2}-\d{2}-\d{2}$/.test(targetDay) && Number.isFinite(Date.parse(targetDay)) && campusDate(targetDay) === targetDay ? targetDay : today
  const [start, setStart] = useState(() => weekStart(initialDay))
  const days = weekdays.map((label, i) => ({ label, day: shiftDay(start, i) }))
  const { data, loading, error, reload, setData } = useApi<{ start: string; items: Entry[] }>('/counselor/calendar?day=' + start)
  const editor = useRef<HTMLDivElement>(null)
  const [draft, setDraft] = useState<Draft | null>(() => {
    const title = params.get('title')
    const first = params.get('start'), last = params.get('end')
    return title && first && last && /^\d{2}:\d{2}$/.test(first) && /^\d{2}:\d{2}$/.test(last)
      ? { day: initialDay, title: title.slice(0, 100), start: first, end: last, todo: true, allDay: false } : null
  })
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [problem, setProblem] = useState('')
  const items = data?.start === start ? data.items : []

  function openDraft(next: Draft) {
    setDraft(next)
    setProblem('')
    requestAnimationFrame(() => {
      editor.current?.scrollIntoView({ block: 'nearest' })
      editor.current?.querySelector('input')?.focus({ preventScroll: true })
    })
  }

  async function submit() {
    if (!draft) return
    setBusy(true)
    setProblem('')
    try {
      const at = (day: string, time: string) => day + 'T' + time + ':00+08:00'
      const allDay = draft.todo && draft.allDay
      await request('/counselor/calendar' + (draft.id ? '/' + encodeURIComponent(draft.id) : ''), {
        method: draft.id ? 'PATCH' : 'POST',
        body: JSON.stringify({
          title: draft.title, startsAt: at(draft.day, allDay ? '00:00' : draft.start),
          endsAt: allDay ? at(shiftDay(draft.day, 1), '00:00') : at(draft.day, draft.end),
          todo: draft.todo, allDay, version: draft.version,
        }),
      })
      setStart(weekStart(draft.day))
      setDraft(null)
      setNotice(draft.todo ? '待办已保存。' : '日程已保存。')
      reload()
    } catch (e) {
      setProblem(e instanceof Error ? e.message : '保存失败，请重试。')
    } finally {
      setBusy(false)
    }
  }

  async function changeEntry(entry: Entry, action: 'complete' | 'delete', done?: boolean) {
    if (action === 'delete' && !window.confirm('删除这一项安排？')) return
    setBusy(true)
    setProblem('')
    const update = (changes: Partial<Entry>) => setData(current => current &&
      { ...current, items: current.items.map(item => item.id === entry.id && item.kind === 'personal' ? { ...item, ...changes } : item) })
    if (action === 'complete') update({ done })
    try {
      const base = '/counselor/calendar/' + encodeURIComponent(entry.id)
      const result = await request<{ done: boolean; version: number }>(
        action === 'complete' ? base + '/completion' : base,
        { method: action === 'complete' ? 'PATCH' : 'DELETE', body: JSON.stringify({ version: entry.version, done }) },
      )
      if (action === 'complete') update({ done: result.done, version: result.version })
      else reload()
      setNotice(action === 'delete' ? '已删除。' : done ? '已完成待办。' : '已重新打开待办。')
    } catch (error) {
      if (action === 'complete') update({ done: entry.done })
      setProblem(error instanceof Error ? error.message : '操作失败，请重试。')
    } finally {
      setBusy(false)
    }
  }

  return <main className="page work-tools">
    <header className="work-tools-header">
      <div><span className="work-tools-icon"><CalendarDays aria-hidden="true" /></span><h1>我的日程</h1></div>
      <Link className="work-tools-link" to="/counselor/appointments">预约与排班</Link>
    </header>
    <section className="work-tools-panel" aria-label="每周日历">
      <div className="work-week-toolbar">
        <strong>{start.replaceAll('-', '/')} – {dayLabel(shiftDay(start, 6))}</strong>
        <div><button type="button" aria-label="上一周" onClick={() => setStart(shiftDay(start, -7))}><ChevronLeft size={18} /></button>
          <button type="button" onClick={() => { setStart(weekStart(today)); requestAnimationFrame(() => document.getElementById('work-day-' + today)?.scrollIntoView({ block: 'nearest' })) }}>本周</button>
          <button type="button" aria-label="下一周" onClick={() => setStart(shiftDay(start, 7))}><ChevronRight size={18} /></button></div>
      </div>
    </section>
    {draft && <div ref={editor}>
      <form className="work-tools-panel work-tools-form" onSubmit={event => { event.preventDefault(); void submit() }}>
        <h2>{draft.id ? '编辑安排' : '添加安排'}</h2>
        <label>事项名称<input required maxLength={100} value={draft.title} onChange={e => setDraft({ ...draft, title: e.target.value })} /></label>
        <div className="work-tools-field-pair">
          <label>日期<input type="date" required value={draft.day} onChange={e => setDraft({ ...draft, day: e.target.value })} /></label>
          <label>类型<select value={draft.todo ? 'todo' : 'event'} onChange={e => setDraft({ ...draft, todo: e.target.value === 'todo' })}>
            <option value="todo">待办</option><option value="event">定时日程</option>
          </select></label>
        </div>
        {draft.todo && <label className="work-tools-check"><input type="checkbox" checked={!draft.allDay} onChange={e => setDraft({ ...draft, allDay: !e.target.checked })} />为待办设置时间</label>}
        {(!draft.todo || !draft.allDay) && <div className="work-tools-field-pair">
          <label>开始时间<input type="time" required value={draft.start} onChange={e => setDraft({ ...draft, start: e.target.value })} /></label>
          <label>结束时间<input type="time" required value={draft.end} onChange={e => setDraft({ ...draft, end: e.target.value })} /></label>
        </div>}
        <p className="work-tools-muted">个人安排仅自己可见。学生接待时段在预约与排班中设置。</p>
        <div className="work-tools-actions">
          <button className="primary-button" disabled={busy || !draft.title.trim()}>{busy ? '保存中…' : draft.todo ? '保存待办' : '保存日程'}</button>
          <button type="button" disabled={busy} onClick={() => setDraft(null)}>取消</button>
        </div>
      </form>
    </div>}
    {problem && <p role="alert">{problem}</p>}
    {notice && <p role="status">{notice}</p>}
    {error && <p role="alert">{error} <button type="button" onClick={reload}>重试</button></p>}
    {loading && data?.start !== start && <p role="status">正在加载本周安排…</p>}
    <div className="work-days" aria-label="本周每日待办与日程">
      {days.map(date => {
        const entries = items.filter(entry => matchesDay(entry, date.day))
        const title = date.label + ' ' + dayLabel(date.day)
        return <section id={'work-day-' + date.day} className={'work-day' + (date.day === today ? ' is-today' : '')} key={date.day} aria-label={title}>
          <header><h2>{date.label} <time dateTime={date.day} aria-current={date.day === today ? 'date' : undefined}>{dayLabel(date.day)}</time></h2>
            <button type="button" aria-label={title + '添加待办'} disabled={busy}
              onClick={() => openDraft({ title: '', day: date.day, start: '09:00', end: '09:30', todo: true, allDay: true })}><Plus size={16} aria-hidden="true" /></button>
          </header>
          {entries.length === 0 ? <p className="work-tools-muted">暂无安排</p> : <ul>
            {entries.map(entry => <li className={entry.done ? 'is-done' : ''} key={entry.kind + ':' + entry.id}>
              <p className="work-tools-muted">{entry.allDay ? '待办' : timeLabel(entry.startsAt) + '–' + timeLabel(entry.endsAt) + ' · ' + (entry.todo ? '待办' : category[entry.kind])}</p>
              {entry.todo ? <label className="work-todo"><input type="checkbox" checked={Boolean(entry.done)} disabled={busy}
                onChange={event => void changeEntry(entry, 'complete', event.target.checked)} /><span>{entry.title}</span></label>
                : entry.href ? <Link className="work-tools-link" to={entry.href}>{entry.title}</Link> : <strong>{entry.title}</strong>}
              {entry.kind === 'personal' && <div className="work-tools-actions">
                <button disabled={busy} type="button" aria-label={'编辑 ' + entry.title} onClick={() => openDraft({
                  id: entry.id, version: entry.version, day: campusDate(entry.startsAt), title: entry.title,
                  start: entry.allDay ? '09:00' : timeLabel(entry.startsAt), end: entry.allDay ? '09:30' : timeLabel(entry.endsAt),
                  todo: Boolean(entry.todo), allDay: Boolean(entry.allDay),
                })}>编辑</button>
                <button disabled={busy} type="button" aria-label={'删除 ' + entry.title} onClick={() => void changeEntry(entry, 'delete')}>删除</button>
              </div>}
            </li>)}
          </ul>}
        </section>
      })}
    </div>
  </main>
}
