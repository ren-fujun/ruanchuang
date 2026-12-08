import { Link } from 'react-router-dom'
import {
  ArrowUpRight,
  Bell,
  BookOpen,
  CalendarDays,
  ChevronRight,
  ClipboardCheck,
  CreditCard,
  FileText,
  GraduationCap,
  HeartHandshake,
  Plus,
  Sparkles,
  Wifi,
  Wrench,
  type LucideIcon,
} from 'lucide-react'
import { Avatar, BrandMark, EmptyState, SkeletonPage } from '../../components/ui'
import { useAuth } from '../../context/AuthContext'
import { BRAND_SLOGAN } from '../../lib/brand'
import { greeting, todayLabel } from '../../lib/format'
import { useApi } from '../../lib/useApi'
import type { StudentHomeData } from '../../types'

const services = [
  { name: '宿舍报修', description: '漏水、照明、门锁', kind: 'repair', to: '/student/repairs/new' },
  { name: '心理咨询', description: '聊聊困扰，寻求支持', kind: 'support', to: `/student/new?category=${encodeURIComponent('心理支持')}` },
  { name: '学籍证明', description: '在读证明和学籍材料', kind: 'records', to: `/student/new?category=${encodeURIComponent('学籍教务')}` },
  { name: '校园网络', description: '连不上网、网络不稳', kind: 'network', to: `/student/new?category=${encodeURIComponent('网络服务')}` },
]

const personalLinks = [
  { title: '我的请假', to: '/student/leaves', Icon: ClipboardCheck },
  { title: '我的预约', to: '/student/appointments', Icon: CalendarDays },
  { title: '报修进度', to: '/student/repairs', Icon: Wrench },
  { title: '我的学业', to: '/student/academic', Icon: GraduationCap },
]

const knowledgeIcons: Record<string, LucideIcon> = {
  'credit-card': CreditCard,
  wrench: Wrench,
  'file-text': FileText,
  heart: HeartHandshake,
  'graduation-cap': GraduationCap,
  wifi: Wifi,
  'book-open': BookOpen,
  'shield-alert': Sparkles,
}

export function StudentHome() {
  const { user } = useAuth()
  const { data, loading, error, reload } = useApi<StudentHomeData>('/student/home')

  if (loading && !data) return <SkeletonPage />
  if (error && !data) {
    return (
      <div className="page">
        <EmptyState
          title="暂时无法加载学生服务"
          body={error}
          action={<button className="primary-button small" onClick={reload}>重新加载</button>}
        />
      </div>
    )
  }
  if (!data || !user) return null

  const { stats, knowledge, aiTip, unread } = data

  return (
    <div className="page student-campus-home">
      <header className="campus-masthead">
        <div className="campus-brand">
          <BrandMark size={34} />
          <span><strong>知行桥</strong><small>{BRAND_SLOGAN}</small></span>
        </div>
        <div className="campus-account-actions">
          <Link className="campus-inbox" to="/student/messages" aria-label={unread > 0 ? `消息，${unread} 条未读` : '消息'}>
            <Bell size={19} />
            {unread > 0 && <span aria-hidden="true" />}
          </Link>
          <Link className="campus-profile" to="/student/profile" aria-label="个人中心">
            <Avatar name={user.name} tone={user.avatarTone} size={44} />
          </Link>
        </div>
      </header>

      <section className="campus-hero" aria-labelledby="campus-welcome">
        <div className="campus-hero-content">
          <p className="campus-dateline"><span>{todayLabel()}</span><span>{greeting()}，{user.name.slice(-2)}</span></p>
          <h1 id="campus-welcome">校园里的大小事，<br />在这里办。</h1>
          <p>报修、请假、约谈，从这里开始。</p>
          <div className="campus-hero-actions">
            <Link className="campus-ask" to="/student/assistant">
              <Sparkles size={17} aria-hidden="true" /> AI 咨询与追问 <ArrowUpRight size={15} aria-hidden="true" />
            </Link>
            <Link className="campus-start" to="/student/new"><Plus size={17} aria-hidden="true" /> 发起诉求</Link>
          </div>
        </div>
        <div className="campus-hero-visual" aria-hidden="true">
          <img className="campus-hero-photo" src="/student-campus/campus-morning.jpg" alt="" fetchPriority="high" />
          <img className="campus-hero-art" src="/student-campus/campus-bridge-lavender.webp" alt="" />
        </div>
      </section>

      <section className="campus-section" aria-labelledby="campus-services">
        <h2 id="campus-services">快速发起</h2>
        <div className="campus-service-grid">
          {services.map(({ name, description, kind, to }) => (
            <Link className={`campus-service campus-service--${kind}`} key={kind} to={to}>
              <span className={`campus-service-art campus-service-art--${kind}`} aria-hidden="true" />
              <ArrowUpRight className="campus-service-arrow" size={17} aria-hidden="true" />
              <strong>{name}</strong>
              <span>{description}</span>
            </Link>
          ))}
        </div>
      </section>

      <div className="campus-home-columns">
        <section className="campus-section" aria-labelledby="campus-personal">
          <h2 id="campus-personal">我的办理</h2>
          <div className="campus-paper-card">
            <div className="campus-personal-links" aria-label="事务入口">
              {personalLinks.map(({ title, to, Icon }) => (
                <Link key={to} to={to}>
                  <span className="campus-small-icon"><Icon size={17} aria-hidden="true" /></span>
                  {title}<ChevronRight size={14} aria-hidden="true" />
                </Link>
              ))}
            </div>
            <div className="campus-stats-head"><strong>我的诉求</strong><span>近 14 天</span></div>
            <div className="campus-stats">
              <Link to="/student/tickets?filter=active"><strong>{stats.active}</strong><span>办理中</span></Link>
              <Link to="/student/tickets?filter=awaiting_confirm"><strong>{stats.awaiting}</strong><span className="campus-stat-warning">待确认</span></Link>
              <Link to="/student/tickets?filter=completed"><strong>{stats.completed}</strong><span className="campus-stat-success">已办结</span></Link>
            </div>
            {stats.awaiting > 0 && <Link className="campus-reminder" to="/student/tickets?filter=awaiting_confirm">
              <ClipboardCheck size={17} aria-hidden="true" /><span>{aiTip}</span><ChevronRight size={14} aria-hidden="true" />
            </Link>}
          </div>
        </section>

        {knowledge.length > 0 && <section className="campus-section" aria-labelledby="campus-guide">
          <h2 id="campus-guide">办事指南</h2>
          <div className="campus-paper-card campus-guide-list">
            {knowledge.slice(0, 4).map(item => {
              const Icon = knowledgeIcons[item.icon] || BookOpen
              return (
                <Link key={item.id} to={`/student/new?category=${encodeURIComponent(item.category)}&hint=${encodeURIComponent(item.title)}`}>
                  <span className="campus-small-icon"><Icon size={18} aria-hidden="true" /></span>
                  <span className="campus-guide-label"><strong>{item.title}</strong><small>{item.category}</small></span>
                  <ChevronRight size={15} aria-hidden="true" />
                </Link>
              )
            })}
          </div>
        </section>}
      </div>
    </div>
  )
}
