import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  ArrowLeftRight,
  BadgeCheck,
  Building2,
  CalendarDays,
  ChevronRight,
  ClipboardCheck,
  ClipboardList,
  DoorOpen,
  HeartHandshake,
  Info,
  LifeBuoy,
  LogOut,
  MapPin,
  Phone,
  Settings,
  ShieldCheck,
  Sparkles,
  Star,
  UserRound,
  Users,
  Workflow,
} from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { useApi } from '../lib/useApi'
import { BRAND_SLOGAN } from '../lib/brand'
import { departmentCount, departments } from '../../server/departments.js'
import { useToast } from '../context/ToastContext'
import type { Department } from '../types'
import { PageHeader } from '../components/layout/AppShell'
import { Avatar, BrandMark, Sheet } from '../components/ui'
import './student/personal.css'

export function ProfilePage() {
  const { user, signOut } = useAuth()
  const navigate = useNavigate()
  const { toast } = useToast()
  const isStudent = user?.role === 'student'
  const { data } = useApi<any>(isStudent ? '/student/home' : '/counselor/dashboard')
  const { data: deptData } = useApi<{ departments: Department[] }>('/departments')
  const [switchOpen, setSwitchOpen] = useState(false)
  const [aboutOpen, setAboutOpen] = useState(false)
  const [privacyOpen, setPrivacyOpen] = useState(false)
  const [helpOpen, setHelpOpen] = useState(false)
  const [departmentsOpen, setDepartmentsOpen] = useState(false)

  if (!user) return null

  const studentStats = [
    { label: '累计诉求', value: data?.stats?.total ?? '—', icon: ClipboardList, tone: 'lilac' },
    { label: '正在推进', value: data?.stats?.active ?? '—', icon: Workflow, tone: 'peach' },
    { label: '已办结', value: data?.stats?.completed ?? '—', icon: ClipboardCheck, tone: 'sage' },
  ]
  const counselorStats = [
    { label: '在册学生', value: user.studentCount ?? 286 },
    { label: '待我审核', value: data?.stats?.pending ?? '—' },
    { label: '按时办结', value: `${data?.stats?.onTimeRate ?? 96}%` },
  ]
  const enrollment = [user.major, user.className].filter(Boolean).join(' · ')

  const handleSwitch = async () => {
    await signOut()
    navigate('/login', { replace: true })
  }

  const showComingSoon = (label: string) => {
    toast(`${label}将在下一版本开放，当前演示版聚焦诉求协同主流程。`, 'info')
  }

  return (
    <div className={`page profile-page${isStudent ? ' student-personal-page student-personal-profile' : ''}`}>
      {isStudent ? (
        <>
          <PageHeader title="我的" icon={UserRound} />
          <section className="student-identity-card" aria-label="学生信息">
            <div className="student-identity-main">
              <Avatar name={user.name} tone={user.avatarTone} size={60} className="student-identity-avatar" />
              <div className="student-identity-copy">
                <h2>{user.name}</h2>
                <p>{enrollment || '专业未填写'} · 学号 {user.studentNo || '未填写'}</p>
              </div>
            </div>
            <div className="student-identity-meta">
              <span><Building2 size={15} aria-hidden="true" />{user.college || '学院未填写'}</span>
              {user.counselor && <span><UserRound size={15} aria-hidden="true" />辅导员 {user.counselor}</span>}
            </div>
          </section>

          <ul className="student-personal-stats" aria-label="诉求概况">
            {studentStats.map(({ label, value, icon: Icon, tone }) => (
              <li className={`student-personal-stat tone-${tone}`} key={label}>
                <Icon size={17} strokeWidth={1.8} aria-hidden="true" />
                <strong>{value}</strong>
                <span>{label}</span>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <>
          <PageHeader
            title="我的"
            right={
              <button className="icon-button" onClick={() => setAboutOpen(true)} aria-label="设置">
                <Settings size={19} />
              </button>
            }
          />

          <section className="profile-hero">
            <div className="profile-hero-grid" />
            <div className="profile-topline">
              <span className="profile-role-chip"><Sparkles size={13} /> 辅导员身份</span>
              <span className="profile-verified"><BadgeCheck size={13} /> 已认证</span>
            </div>
            <div className="profile-main">
              <Avatar name={user.name} tone={user.avatarTone} size={72} online />
              <div className="profile-identity">
                <h1>{user.name}</h1>
                <p>{user.title}</p>
                <span>{user.scope}</span>
              </div>
            </div>
            <div className="profile-tags">
              <span><MapPin size={12} />{user.college}</span>
              <span><Users size={12} />{user.studentCount} 名学生</span>
            </div>
            <span className="profile-hero-orbit" />
          </section>

          <section className="profile-stats">
            {counselorStats.map((item) => (
              <div key={item.label}>
                <strong>{item.value}</strong>
                <span>{item.label}</span>
              </div>
            ))}
          </section>

          <section className="duty-card">
            <div className="duty-icon"><CalendarDays size={19} /></div>
            <div>
              <span className="eyebrow">ON DUTY</span>
              <strong>{user.onDuty}</strong>
              <p>值班期间，高风险工单将优先推送至你的手机。</p>
            </div>
            <span className="duty-live"><i />在岗</span>
          </section>
        </>
      )}

      <section className="profile-section">
        <div className="profile-section-title">
          {isStudent ? <h2>我的服务</h2> : <strong>协同工作</strong>}
        </div>
        <div className="menu-card">
          {isStudent ? (
            <>
              <button onClick={() => navigate('/student/tickets')}>
                <span className="menu-icon"><ClipboardList size={18} aria-hidden="true" /></span>
                <span className="menu-copy"><strong>我的诉求</strong><small>查看提交记录和办理进度</small></span>
                <ChevronRight size={16} aria-hidden="true" />
              </button>
              <button onClick={() => navigate('/student/progress/appointments')}>
                <span className="menu-icon"><CalendarDays size={18} aria-hidden="true" /></span>
                <span className="menu-copy"><strong>我的预约</strong><small>查看约谈申请与排班结果</small></span>
                <ChevronRight size={16} aria-hidden="true" />
              </button>
              <button onClick={() => navigate('/student/progress/leaves')}>
                <span className="menu-icon"><ClipboardCheck size={18} aria-hidden="true" /></span>
                <span className="menu-copy"><strong>我的请假</strong><small>查看申请记录和审批结果</small></span>
                <ChevronRight size={16} aria-hidden="true" />
              </button>
              <button onClick={() => navigate('/student/tickets?filter=completed')}>
                <span className="menu-icon"><Star size={18} aria-hidden="true" /></span>
                <span className="menu-copy"><strong>我的评价</strong><small>回看每一次服务的反馈</small></span>
                <ChevronRight size={16} aria-hidden="true" />
              </button>
            </>
          ) : (
            <>
              <button onClick={() => navigate('/counselor/dorm-check')}>
                <span className="menu-icon mint"><DoorOpen size={17} /></span>
                <span className="menu-copy"><strong>宿舍查寝</strong><small>夜间查寝打卡与异常记录</small></span>
                <ChevronRight size={16} />
              </button>
              <button onClick={() => navigate('/counselor/tickets?status=pending_review')}>
                <span className="menu-icon mint"><ClipboardCheck size={17} /></span>
                <span className="menu-copy"><strong>待我审核</strong><small>{data?.stats?.pending ?? 0} 条新诉求等待复核</small></span>
                <span className="menu-count">{data?.stats?.pending ?? 0}</span>
                <ChevronRight size={16} />
              </button>
              <button onClick={() => setDepartmentsOpen(true)}>
                <span className="menu-icon blue"><Building2 size={17} /></span>
                <span className="menu-copy"><strong>协同部门</strong><small>{departmentCount} 个部门 · 权责字典</small></span>
                <ChevronRight size={16} />
              </button>
              <button onClick={() => showComingSoon('值班日历')}>
                <span className="menu-icon peach"><CalendarDays size={17} /></span>
                <span className="menu-copy"><strong>值班与提醒</strong><small>高风险工单优先推送设置</small></span>
                <ChevronRight size={16} />
              </button>
            </>
          )}
        </div>
      </section>

      <section className="profile-section">
        <div className="profile-section-title">
          {isStudent ? <h2>账号与支持</h2> : <strong>账号与支持</strong>}
        </div>
        <div className="menu-card">
          {isStudent && (
            <>
              <button onClick={() => setHelpOpen(true)}>
                <span className="menu-icon"><LifeBuoy size={18} aria-hidden="true" /></span>
                <span className="menu-copy"><strong>帮助与反馈</strong><small>常见问题与人工入口</small></span>
                <ChevronRight size={16} aria-hidden="true" />
              </button>
              <button onClick={() => setPrivacyOpen(true)}>
                <span className="menu-icon"><ShieldCheck size={18} aria-hidden="true" /></span>
                <span className="menu-copy"><strong>隐私与安全</strong><small>了解谁可以看到我的诉求</small></span>
                <ChevronRight size={16} aria-hidden="true" />
              </button>
            </>
          )}
          <button onClick={() => setAboutOpen(true)}>
            <span className="menu-icon neutral"><Info size={17} aria-hidden="true" /></span>
            <span className="menu-copy"><strong>关于知行桥</strong><small className="profile-version">版本 1.0.0 · {isStudent ? '学生工作台' : '移动协同端'}</small></span>
            <ChevronRight size={16} />
          </button>
          <button onClick={() => setSwitchOpen(true)}>
            <span className="menu-icon neutral">{isStudent ? <LogOut size={18} aria-hidden="true" /> : <ArrowLeftRight size={17} aria-hidden="true" />}</span>
            <span className="menu-copy"><strong>{isStudent ? '退出登录' : '切换演示身份'}</strong><small>{isStudent ? '返回学生端登录页' : '进入学生诉求端'}</small></span>
            <ChevronRight size={16} aria-hidden="true" />
          </button>
        </div>
      </section>

      {!isStudent && (
        <>
          <button className="signout-button" onClick={() => setSwitchOpen(true)}>
            <LogOut size={16} />
            退出当前身份
          </button>
          <footer className="profile-footer">
            <BrandMark size={28} tone="dark" />
            <span>{BRAND_SLOGAN}</span>
          </footer>
        </>
      )}

      <Sheet
        open={switchOpen}
        onClose={() => setSwitchOpen(false)}
        title={isStudent ? '退出登录？' : '要离开当前身份吗？'}
        eyebrow={isStudent ? undefined : 'SWITCH IDENTITY'}
        footer={
          <>
            <button className="secondary-button" onClick={() => setSwitchOpen(false)}>留在原地</button>
            <button className="primary-button" onClick={handleSwitch}>{isStudent ? '退出登录' : '切换身份'}</button>
          </>
        }
      >
        <div className="switch-sheet">
          <span className="switch-icon"><ArrowLeftRight size={24} /></span>
          <p>{isStudent ? '退出后会回到学生端登录页，你可以使用试用账号重新登录。' : '退出后将回到身份选择页。演示数据会保留，你可以随时用另一个视角重新进入。'}</p>
        </div>
      </Sheet>

      <Sheet
        open={aboutOpen}
        onClose={() => setAboutOpen(false)}
        title="知行桥"
        eyebrow="ABOUT ZHIHUI"
      >
        <div className="about-sheet">
          <BrandMark size={64} tone="dark" />
          <h3>{BRAND_SLOGAN}</h3>
          <p>以辅导员为流转中枢、AI 为调度引擎的学院级学生事务协同督办平台。移动端聚焦学生诉求表达与辅导员审核督办。</p>
          <div className="about-meta">
            <span>版本 1.0.0</span>
            <span>2026 · 移动协同端</span>
          </div>
          <div className="about-depts">
            {departments.map(({ id, short }) => (
              <span key={id}>{short}</span>
            ))}
          </div>
        </div>
      </Sheet>

      <Sheet
        open={privacyOpen}
        onClose={() => setPrivacyOpen(false)}
        title="你的诉求，被这样保护"
        eyebrow="PRIVACY & SAFETY"
      >
        <div className="privacy-sheet">
          <div>
            <ShieldCheck size={18} />
            <span><strong>最小可见</strong><p>学生仅可见本人工单，部门仅可见分派给自己的工单。</p></span>
          </div>
          <div>
            <HeartHandshake size={18} />
            <span><strong>敏感信息保护</strong><p>心理支持类工单默认隐藏联系方式，仅辅导员与心理中心可见。</p></span>
          </div>
          <div>
            <Sparkles size={18} />
            <span><strong>AI 有边界</strong><p>AI 仅用于摘要、分类与风险提示，不替代人工判断，不自动对外发送。</p></span>
          </div>
          <div>
            <Phone size={18} />
            <span><strong>紧急求助</strong><p>如你或同学处于紧急危险中，请立即拨打 120 / 110，或联系辅导员。</p></span>
          </div>
        </div>
      </Sheet>

      <Sheet
        open={helpOpen}
        onClose={() => setHelpOpen(false)}
        title="需要一点帮助？"
        eyebrow="HELP & FEEDBACK"
      >
        <div className="help-sheet">
          <div className="help-faq">
            <strong>诉求提交后多久会被看到？</strong>
            <p>辅导员通常在 2 小时内完成首次审核；紧急与高风险工单会触发优先提醒。</p>
          </div>
          <div className="help-faq">
            <strong>可以撤回或修改诉求吗？</strong>
            <p>审核前可在工单详情补充说明；如需撤回，请直接联系辅导员。</p>
          </div>
          <a href="tel:057188208125" className="help-contact">
            <span><Phone size={17} /></span>
            <div><strong>联系学生工作办公室</strong><small>工作日 9:00–17:00</small></div>
            <ChevronRight size={16} />
          </a>
          <button className="help-feedback" onClick={() => toast('反馈入口已记录，感谢你的建议。', 'success')}>
            提交产品建议
          </button>
        </div>
      </Sheet>

      <Sheet
        open={departmentsOpen}
        onClose={() => setDepartmentsOpen(false)}
        title="协同部门与权责"
        eyebrow="RESPONSIBILITY DICTIONARY"
      >
        <div className="department-sheet">
          {(deptData?.departments || []).map((department) => (
            <div className="department-sheet-row" key={department.id}>
              <span
                className="department-symbol"
                style={{ background: department.soft, color: department.color }}
              >
                {department.short.slice(0, 1)}
              </span>
              <div>
                <strong>{department.name}</strong>
                <span>{department.contact}</span>
              </div>
              <em>{department.sla / 60}h SLA</em>
            </div>
          ))}
        </div>
      </Sheet>
    </div>
  )
}
