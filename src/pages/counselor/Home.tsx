import { CounselorInsights } from './Insights'
import { ReviewDemoGuide } from './ReviewDemoGuide'
import { WorkspaceAssistant } from './WorkspaceAssistant'
import { useState } from 'react'
import { Link, Outlet, useLocation, useSearchParams } from 'react-router-dom'
import {
  ArrowRight, BookOpen, CalendarDays, ChartNoAxesCombined, ClipboardCheck, Clock3, Inbox, ShieldAlert, Wrench,
} from 'lucide-react'
import { useApi } from '../../lib/useApi'
import type { CounselorDashboard, CounselorWorkItem } from '../../types'
import { EmptyState, SkeletonPage } from '../../components/ui'

const category = {
  high_risk: { label: '高风险', icon: ShieldAlert, filter: 'risk' },
  repair: { label: '报修协调', icon: Wrench, filter: 'repair' },
  overdue: { label: '工单超时', icon: Clock3, filter: 'tickets' },
  review: { label: '工单待审', icon: Inbox, filter: 'tickets' },
  leave: { label: '请假审批', icon: ClipboardCheck, filter: 'leave' },
  academic: { label: '学业跟进', icon: BookOpen, filter: 'academic' },
} as const

const filters = [
  ['all', '全部'],
  ['risk', '高风险'],
  ['repair', '报修协调'],
  ['tickets', '工单跟进'],
  ['leave', '请假审批'],
  ['academic', '学业跟进'],
] as const

const campusDay = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai', month: 'long', day: 'numeric', weekday: 'short',
})
const campusTime = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
})
const shortDate = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
})

function workHref(item: CounselorWorkItem) {
  const id = encodeURIComponent(item.id)
  switch (item.kind) {
    case 'repair': return '/counselor/repairs/' + id
    case 'leave': return '/counselor/leaves?leave=' + id
    case 'academic': return '/counselor/academic?case=' + id
    default: return '/counselor/tickets/' + id
  }
}

function CounselorOverview() {
  const { data, loading, error, reload } = useApi<CounselorDashboard>('/counselor/dashboard')
  const [filter, setFilter] = useState<(typeof filters)[number][0]>('all')
  const [expanded, setExpanded] = useState(false)

  if (loading && !data) return <SkeletonPage />
  if (!data || error) return (
    <EmptyState title="工作概览加载失败" body={error || '暂时无法读取工作台。'}
      action={<button className="primary-button" onClick={reload}>重新加载</button>} />
  )

  const { stats, worklist } = data
  const { items, appointments } = worklist
  const matching = filter === 'all' ? items : items.filter(item => category[item.kind].filter === filter)
  const metrics = [
    ['在办高风险', stats.highRisk, '?status=active&risk=high'],
    ['协同处理中', stats.processing, '?status=processing'],
    ['超时待督办', stats.overdue, '?overdue=true'],
    ['已办结工单', stats.completed, '?status=completed'],
  ] as const

  return (
    <div className="page overview-page">
      <header className="overview-heading">
        <h1>工作概览</h1>
        <div className="overview-heading-actions">
          <time className="overview-date"><CalendarDays size={16} aria-hidden="true" />{campusDay.format(new Date())}</time>
          <button className="secondary-button" onClick={reload} disabled={loading}>{loading ? '刷新中…' : '刷新'}</button>
        </div>
      </header>

      <div className="overview-grid">
        <section className="overview-panel overview-worklist" aria-labelledby="worklist-heading">
          <div className="overview-section-head">
            <h2 id="worklist-heading">今日待我处理 <small>{items.length}</small></h2>
            <Link to="/counselor/repairs?status=coordination">查看待协调报修 <ArrowRight size={14} aria-hidden="true" /></Link>
          </div>
          <div className="overview-filters" role="group" aria-label="待办筛选">
            {filters.map(([key, label]) => (
              <button type="button" key={key} aria-pressed={filter === key}
                onClick={() => { setFilter(key); setExpanded(false) }}>
                {label}
              </button>
            ))}
          </div>
          <div className="overview-work-rows">
            {(expanded ? matching : matching.slice(0, 7)).map(item => {
              const { icon: Icon, label } = category[item.kind]
              return (
                <Link key={item.kind + '-' + item.id} className={'overview-work-row kind-' + item.kind} to={workHref(item)}>
                  <span className="overview-work-icon"><Icon size={18} aria-hidden="true" /></span>
                  <span className="overview-work-main">
                    <strong>{item.title}</strong>
                    <span>{item.studentName} · {item.reason}</span>
                    {item.kind === 'leave' && <span>开始于 {shortDate.format(new Date(item.at))}</span>}
                  </span>
                  <span className="overview-work-state">
                    <span>{label}</span>
                    <small>{item.statusLabel}</small>
                  </span>
                  <ArrowRight size={16} className="overview-row-arrow" aria-hidden="true" />
                </Link>
              )
            })}
            {!matching.length && <p className="overview-empty">{filter === 'all' ? '当前没有待处理事项。' : '当前没有这类待办。'}</p>}
          </div>
          {matching.length > 7 && (
            <button type="button" className="text-button overview-more" onClick={() => setExpanded(value => !value)}>
              {expanded ? '收起列表' : '显示全部 ' + matching.length + ' 项'}
            </button>
          )}
        </section>

        <aside className="overview-aside" aria-label="预约与工单概况">
          <section className="overview-panel" aria-labelledby="today-appointments-heading">
            <div className="overview-section-head">
              <h2 id="today-appointments-heading">今日预约 <small>{appointments.length}</small></h2>
              <Link to="/counselor/appointments?view=today">预约与排班 <ArrowRight size={14} aria-hidden="true" /></Link>
            </div>
            {appointments.length ? (
              <ul className="overview-appointments">
                {appointments.slice(0, 4).map(appointment => (
                  <li key={appointment.id}>
                    <time dateTime={appointment.startsAt}>{campusTime.format(new Date(appointment.startsAt))}–{campusTime.format(new Date(appointment.endsAt))}</time>
                    <span>{appointment.studentName}</span>
                  </li>
                ))}
              </ul>
            ) : <p className="overview-empty">今天没有预约。</p>}
          </section>
          <section className="overview-panel" aria-labelledby="ticket-overview-heading">
            <div className="overview-section-head"><h2 id="ticket-overview-heading">工单概况</h2></div>
            <div className="overview-summary">
              {metrics.map(([label, value, query]) => (
                <Link to={'/counselor/tickets' + query} key={label}>
                  <span>{label}</span><strong>{value}</strong><ArrowRight size={15} aria-hidden="true" />
                </Link>
              ))}
            </div>
            <Link to="/counselor/home?view=insights" className="overview-insights-link"><ChartNoAxesCombined size={16} aria-hidden="true" />查看协同洞察<ArrowRight size={15} aria-hidden="true" /></Link>
          </section>
        </aside>
      </div>
    </div>
  )
}

export function CounselorOverviewTabs() {
  const { pathname, search } = useLocation()
  const observing = pathname === '/counselor/home' && new URLSearchParams(search).get('view') === 'insights'
  return <>
    <div className="page counselor-overview-tabs">
      <nav className="work-tools-shortcuts" aria-label="总览视图">
        <Link to="/counselor/home" aria-current={pathname === '/counselor/home' && !observing ? 'page' : undefined}>工作概览</Link>
        <Link to="/counselor/home?view=insights" aria-current={observing ? 'page' : undefined}>协同观察</Link>
        <Link to="/counselor/tickets" aria-current={pathname === '/counselor/tickets' ? 'page' : undefined}>工单管理</Link>
        <Link to="/counselor/repairs" aria-current={pathname === '/counselor/repairs' ? 'page' : undefined}>报修监督</Link>
      </nav>
    </div>
    <Outlet />
  </>
}

export function CounselorHome() {
  const [params] = useSearchParams()
  return <>
    {params.get('view') === 'insights' ? <CounselorInsights /> : <>
      <div className="page"><ReviewDemoGuide /><nav className="work-tools-shortcuts" aria-label="快捷工作入口">
        <Link className="work-tools-link" to="/counselor/assistant">打开个人 AI 助手</Link>
        <Link className="work-tools-link" to="/counselor/calendar">查看我的日程</Link>
      </nav></div>
      <CounselorOverview />
      <div className="page"><WorkspaceAssistant /></div>
    </>}
  </>
}
