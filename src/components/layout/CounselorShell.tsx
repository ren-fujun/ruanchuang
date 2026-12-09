import { useEffect, useRef, useState } from 'react'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import {
  Bell,
  BookOpen,
  CalendarDays,
  ChartNoAxesCombined,
  ChevronDown,
  ChevronRight,
  DoorOpen,
  LayoutDashboard,
  Menu,
  MessageSquareText,
  Search,
  Sparkles,
  X,
} from 'lucide-react'
import { useAuth } from '../../context/AuthContext'
import { useApi } from '../../lib/useApi'
import { BRAND_SLOGAN } from '../../lib/brand'
import { Avatar, BrandMark } from '../ui'
import { TrialFeedback } from '../../features/c/TrialFeedback'

const navigationGroups = [
  { title: '工作事务', items: [
    { to: '/counselor/home', label: '总览', icon: LayoutDashboard },
    { to: '/counselor/calendar', label: '我的日程', icon: CalendarDays },
  ] },
  { title: '学生日常', items: [
    { to: '/counselor/academic', label: '学业跟进', icon: BookOpen },
    { to: '/counselor/leaves', label: '请假审批', icon: ChartNoAxesCombined },
    { to: '/counselor/appointments', label: '预约与排班', icon: CalendarDays },
    { to: '/counselor/dorm-check', label: '宿舍查寝', icon: DoorOpen },
  ] },
]
const navigation = navigationGroups.flatMap(group => group.items)
const auxiliaryNavigation = [
{ to: '/counselor/assistant', label: '个人 AI 助手', icon: Sparkles },
{ to: '/counselor/policy-search', label: '政策查询', icon: BookOpen },
  { to: '/counselor/assistant/memory', label: '个人记忆', icon: Sparkles },
  { to: '/counselor/memories', label: '处理记忆', icon: BookOpen },
  { to: '/counselor/notice-faq', label: '通知答疑', icon: MessageSquareText },
  { to: '/counselor/knowledge', label: '知识纠错', icon: BookOpen },
]

export function CounselorShell() {
  const { user } = useAuth()
  const location = useLocation()
  const navigate = useNavigate()
  const [menuOpen, setMenuOpen] = useState(false)
  const [toolsOpen, setToolsOpen] = useState(() =>
    auxiliaryNavigation.some(item => location.pathname.startsWith(item.to)),
  )
  const [search, setSearch] = useState('')
  const menuButton = useRef<HTMLButtonElement>(null)
  const sidebar = useRef<HTMLElement>(null)
  const content = useRef<HTMLElement>(null)
  const { data, reload } = useApi<{ unread: number;notifications:{id:string;appointmentId?:string;type:string;read:boolean}[] }>('/notifications')
  const {data:leaveData,reload:reloadLeaves}=useApi<{items:{status:string}[]}>('/b/leaves')
  const pendingLeaves=leaveData?.items.filter(x=>x.status==='pending').length||0
  const {data:appointmentData,reload:reloadAppointments}=useApi<{items:{id:string;status:string}[]}>('/appointments')
  const {data:academicData,reload:reloadAcademic}=useApi<{items:{status:string,examCycle?:{needsContact:boolean;archived:boolean},records:{type:string}[]}[]}>('/b/cases')
  const pendingAppointments=new Set((data?.notifications||[]).filter(n=>!n.read&&n.type==='appointment_request'&&appointmentData?.items.some(a=>a.id===n.appointmentId&&['pending','scheduled','waitlisted'].includes(a.status))).map(n=>n.appointmentId)).size
  const pendingAcademic=academicData?.items.filter(x=>x.status!=='completed'&&!x.examCycle?.archived&&(x.examCycle?.needsContact??([...x.records].reverse().find(r=>['contact_note','contact_attempt'].includes(r.type))?.type!=='contact_note'))).length||0
  const reminders:Record<string,{count:number,label:string}>={'/counselor/leaves':{count:pendingLeaves,label:'请假待审批'},'/counselor/appointments':{count:pendingAppointments,label:'新增预约'},'/counselor/academic':{count:pendingAcademic,label:'学业事项待联系'}}
  useEffect(()=>{const update=()=>{reloadAppointments();reloadAcademic();reload()};window.addEventListener('focus',update);window.addEventListener('zhixing:academic-changed',update);const timer=setInterval(update,30000);update();return()=>{window.removeEventListener('focus',update);window.removeEventListener('zhixing:academic-changed',update);clearInterval(timer)}},[reloadAppointments,reloadAcademic,location.pathname])
  useEffect(()=>{const update=()=>reloadLeaves();window.addEventListener('focus',update);window.addEventListener('zhixing:leaves-changed',update);const timer=setInterval(update,30000);return()=>{window.removeEventListener('focus',update);window.removeEventListener('zhixing:leaves-changed',update);clearInterval(timer)}},[reloadLeaves])
  const current = [...auxiliaryNavigation, ...navigation].find((item) =>
    location.pathname.startsWith(item.to),
  )
  const overviewNames: Record<string, { list: string; detail: string }> = {
    tickets: { list: '工单管理', detail: '工单详情' },
    repairs: { list: '报修监督', detail: '报修详情' },
  }
  const [, , section, recordId] = location.pathname.split('/')
  const overviewSection = overviewNames[section]
  const overviewPageName = recordId ? overviewSection?.detail : overviewSection?.list
  const pageName =
    location.pathname === '/counselor/profile'
      ? '个人中心'
      : location.pathname === '/counselor/messages'
        ? '消息中心'
        : overviewPageName || current?.label || '工单详情'
  const unread = data?.unread || 0

  useEffect(() => {
    document.body.classList.add('theme-counselor')
    return () => document.body.classList.remove('theme-counselor')
  }, [])

  useEffect(() => {
    setMenuOpen(false)
    if (auxiliaryNavigation.some(item => location.pathname.startsWith(item.to))) setToolsOpen(true)
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior })
  }, [location.pathname, location.search])

  useEffect(() => {
    const refresh = () => reload()
    window.addEventListener('zhihui:refresh-unread', refresh)
    return () => window.removeEventListener('zhihui:refresh-unread', refresh)
  }, [reload])

  useEffect(() => {
    if (!menuOpen) return
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    sidebar.current?.querySelector<HTMLButtonElement>('button')?.focus()
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenuOpen(false)
      if (event.key !== 'Tab') return
      const focusable = sidebar.current?.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled])',
      )
      if (!focusable?.length) return
      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }
    const desktop = window.matchMedia('(min-width: 1000px)')
    const closeOnDesktop = () => {
      if (desktop.matches) setMenuOpen(false)
    }
    desktop.addEventListener('change', closeOnDesktop)
    document.addEventListener('keydown', closeOnEscape)
    return () => {
      document.body.style.overflow = previousOverflow
      document.removeEventListener('keydown', closeOnEscape)
      desktop.removeEventListener('change', closeOnDesktop)
      menuButton.current?.focus()
    }
  }, [menuOpen])

  useEffect(() => {
    const root = content.current
    if (!root || window.matchMedia('(prefers-reduced-motion: reduce)').matches)
      return
    const observed = new Set<Element>()
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-revealed')
            observer.unobserve(entry.target)
          }
        })
      },
      { threshold: 0.06 },
    )
    const discover = () => {
      root
        .querySelectorAll(
          '[data-reveal], .insight-chart-card, .insight-donut-card, .dept-performance',
        )
        .forEach((element) => {
          if (observed.has(element)) return
          observed.add(element)
          element.classList.add('reveal-ready')
          observer.observe(element)
        })
    }
    discover()
    const updates = new MutationObserver(discover)
    updates.observe(root, { childList: true, subtree: true })
    let frame = 0
    const parallax = () => {
      if (frame) return
      frame = window.requestAnimationFrame(() => {
        root.style.setProperty(
          '--parallax-offset',
          `${Math.min(window.scrollY * 0.06, 26)}px`,
        )
        frame = 0
      })
    }
    window.addEventListener('scroll', parallax, { passive: true })
    return () => {
      observer.disconnect()
      updates.disconnect()
      window.removeEventListener('scroll', parallax)
      window.cancelAnimationFrame(frame)
    }
  }, [location.pathname])

  return (
    <div className="counselor-workspace role-counselor">
      <a className="workspace-skip" href="#workspace-content">
        跳转到主要内容
      </a>
      {menuOpen && (
        <button
          className="workspace-backdrop"
          aria-label="关闭导航"
          onClick={() => setMenuOpen(false)}
        />
      )}
      <aside
        ref={sidebar}
        className={`workspace-sidebar ${menuOpen ? 'is-open' : ''}`}
        aria-label="辅导员工作台导航"
      >
        <div className="workspace-brand">
          <NavLink to="/counselor/home">
            <BrandMark size={38} />
            <span>
              <strong>知行桥</strong>
              <small>校园协同督办</small>
            </span>
          </NavLink>
          <button
            className="workspace-mobile-close"
            aria-label="关闭导航"
            onClick={() => setMenuOpen(false)}
          >
            <X size={20} />
          </button>
        </div>
        <div className="workspace-context">
          <span className="workspace-context-icon">
            <DoorOpen size={17} />
          </span>
          <div>
            <strong>{user?.college || '学院工作空间'}</strong>
            <span>学工事务协同</span>
          </div>
        </div>
        <nav className="workspace-navigation" aria-label="辅导员主导航">
          {navigationGroups.map(group => <div key={group.title}>
            <p className="workspace-nav-group">{group.title}</p>
            {group.items.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              className={({ isActive }) => (isActive || to === '/counselor/home' && overviewSection ? 'active' : '')}
            >
              <Icon size={19} strokeWidth={1.7} />
              <span>{label}</span>{reminders[to]?.count>0&&<span className="sidebar-leave-alert" aria-label={reminders[to].count+'条'+reminders[to].label}><i/>{reminders[to].count}</span>}
            </NavLink>
            ))}
          </div>)}
          <button type="button" className="workspace-tools-toggle" aria-expanded={toolsOpen}
            aria-controls="workspace-auxiliary-tools" onClick={() => setToolsOpen(open => !open)}>
            <span>AI 个性化</span><ChevronDown size={16} aria-hidden="true" />
          </button>
          <div id="workspace-auxiliary-tools" className="workspace-tools-list" hidden={!toolsOpen}>
            {toolsOpen && auxiliaryNavigation.map(({ to, label, icon: Icon }) => (
              <NavLink key={to} to={to} className={({ isActive }) => (isActive ? 'active' : '')}>
                <Icon size={19} strokeWidth={1.7} />
                <span>{label}</span>{reminders[to]?.count>0&&<span className="sidebar-leave-alert" aria-label={reminders[to].count+'条'+reminders[to].label}><i/>{reminders[to].count}</span>}
              </NavLink>
            ))}
          </div>
        </nav>
        <div className="workspace-sidebar-footer">
          <div className="workspace-account">
            <Avatar name={user?.name || '辅导员'} tone="sage" size={36} />
            <span>
              <strong>{user?.name}</strong>
              <small>辅导员</small>
            </span>
            </div>
        </div>
      </aside>
      <div className="workspace-main">
        <header className="workspace-topbar">
          <div className="workspace-breadcrumb">
            <button
              ref={menuButton}
              className="workspace-menu-button"
              aria-label="打开导航"
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen(true)}
            >
              <Menu size={20} />
            </button>
            <span>学工协同</span>
            <ChevronRight size={14} />
            <strong>{pageName}</strong>
          </div>
          <div className="workspace-topbar-actions">
            <form
              className="workspace-search"
              role="search"
              onSubmit={(event) => {
                event.preventDefault()
                navigate(
                  `/counselor/tickets${search.trim() ? `?q=${encodeURIComponent(search.trim())}` : ''}`,
                )
              }}
            >
              <Search size={16} />
              <input
                aria-label="搜索工单或学生"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="搜索工单或学生…"
              />
              <button type="submit" aria-label="提交搜索">
                <ChevronRight size={15} />
              </button>
            </form>
            <NavLink
              className="workspace-mobile-search"
              to="/counselor/tickets?search=1"
              aria-label="搜索工单"
            >
              <Search size={19} />
            </NavLink>
            <NavLink
              className="workspace-notifications"
              to="/counselor/messages"
              aria-label={`消息中心，${unread} 条未读`}
            >
              <Bell size={19} strokeWidth={1.7} />
              {unread > 0 && <i />}
            </NavLink>
          </div>
        </header>
        <main
          ref={content}
          className="workspace-content"
          id="workspace-content"
          tabIndex={-1}
        >
          <div className="workspace-ambient" aria-hidden="true" />
          <Outlet />
          <TrialFeedback />
          <footer className="workspace-footer">
            <span>知行桥</span>
            <span>{BRAND_SLOGAN}</span>
          </footer>
        </main>
      </div>
    </div>
  )
}

