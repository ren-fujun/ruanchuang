import { useLayoutEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import {
  ArrowDown, ArrowDownRight, ArrowLeft, ArrowRight, ArrowUpRight, ChevronDown, CircleCheck,
  ClipboardList, GraduationCap, Route, Sparkles, Wrench, X,
} from 'lucide-react'
import { BrandMark } from '../../components/ui'
import { BRAND_SLOGAN, BRAND_SLOGAN_LINES } from '../../lib/brand'
import './landing.css'

const features = [
  {
    id: 'repair',
    title: '报修直达',
    summary: '学生提交后直接送达后勤，进度随时可查。',
    detail: '后勤领取并反馈维修结果。学生可确认解决或提出一次异议，辅导员可以查看双方反馈并协调结案。',
    steps: ['学生提交', '后勤处理', '学生确认'],
    icon: Wrench,
  },
  {
    id: 'leave',
    title: '按身份请假',
    summary: '本科生和研究生走各自的审批路径。',
    detail: '本科生从授权名单中选择辅导员，研究生选择班导师。学生能在请假页面查看处理结果和审批意见。',
    steps: ['学生申请', '辅导员或班导师审批', '结果回传'],
    icon: ClipboardList,
  },
  {
    id: 'academic',
    title: '学业协同',
    summary: '教务分发学业名单，导师和辅导员协商跟进。',
    detail: '教务处核对名单后分发事项。导师和辅导员按学生情况商定跟进安排，正式结果由教务处回写。',
    steps: ['教务分发', '协商跟进', '结果回写'],
    icon: GraduationCap,
  },
] as const

type Feature = (typeof features)[number]
type Overlay = Feature['id'] | 'trial'

export function transitionLanding(update: () => void) {
  if (document.startViewTransition && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    document.startViewTransition(() => flushSync(update))
  } else {
    update()
  }
}

function trackPointer(event: PointerEvent<HTMLElement>) {
  if (event.pointerType !== 'mouse') return
  const { currentTarget, clientX, clientY } = event
  const interactive = event.target instanceof Element && event.target.closest('a, button, input, summary, dialog')
  currentTarget.dataset.pointer = interactive ? 'control' : 'custom'
  currentTarget.style.setProperty('--mouse-x', `${clientX}px`)
  currentTarget.style.setProperty('--mouse-y', `${clientY}px`)
  currentTarget.style.setProperty('--glow-y', `${clientY + currentTarget.scrollTop}px`)
  currentTarget.style.setProperty('--pointer-tilt', `${(clientX / currentTarget.clientWidth - 0.5) * 14}deg`)
}

function trackControl(event: PointerEvent<HTMLElement>) {
  if (event.pointerType !== 'mouse') return
  const { currentTarget, clientX, clientY } = event
  const rect = currentTarget.getBoundingClientRect()
  const x = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width))
  const y = Math.max(0, Math.min(1, (clientY - rect.top) / rect.height))
  currentTarget.style.setProperty('--local-x', `${x * 100}%`)
  currentTarget.style.setProperty('--local-y', `${y * 100}%`)
  currentTarget.style.setProperty('--shift-x', `${(x - 0.5) * 10}px`)
  currentTarget.style.setProperty('--shift-y', `${(y - 0.5) * 8}px`)
  currentTarget.style.setProperty('--tilt-x', `${(0.5 - y) * 7}deg`)
  currentTarget.style.setProperty('--tilt-y', `${(x - 0.5) * 7}deg`)
}

export function LandingSkeleton({ label }: { label: string }) {
  return (
    <div className="landing-skeleton" role="status" aria-label={label}>
      <span aria-hidden="true" /><span aria-hidden="true" /><span aria-hidden="true" />
    </div>
  )
}

function FeatureCard({
  feature,
  active,
  onOpen,
  student,
}: {
  feature: Feature
  active: boolean
  onOpen: (overlay: Overlay, opener: HTMLElement) => void
  student: boolean
}) {
  const Icon = feature.icon
  const hintId = `landing-hint-${feature.id}`
  return (
    <div className="landing-feature-item" id={feature.id}>
      <button
        className={`landing-feature landing-feature-${feature.id}`}
        aria-haspopup="dialog"
        aria-describedby={hintId}
        onPointerMove={student ? undefined : trackControl}
        onClick={(event) => onOpen(feature.id, event.currentTarget)}
      >
        <span className="landing-feature-top">
          <span className="landing-feature-icon" style={{ viewTransitionName: active ? 'none' : `landing-${feature.id}` }}>
            <Icon size={23} aria-hidden="true" />
          </span>
          <ArrowUpRight size={19} className="landing-feature-arrow" aria-hidden="true" />
        </span>
        <strong>{feature.title}</strong>
        <span className="landing-feature-summary">{feature.summary}</span>
        {!student && <span className="landing-feature-link" aria-hidden="true">查看流程 <ArrowRight size={14} /></span>}
      </button>
      <span id={hintId} className="landing-card-hint" role="tooltip">打开{feature.title}流程说明</span>
    </div>
  )
}

export function Landing({ children, student = false }: { children: ReactNode; student?: boolean }) {
  const [overlay, setOverlay] = useState<Overlay | null>(null)
  const selected = features.find(({ id }) => id === overlay)
  const menu = useRef<HTMLDetailsElement>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  const opener = useRef<HTMLElement | null>(null)

  useLayoutEffect(() => {
    const node = dialog.current
    if (overlay && node && !node.open) node.showModal()
    if (!overlay && node?.open) {
      node.close()
      opener.current?.focus({ preventScroll: true })
      opener.current = null
    }
  }, [overlay])

  function openOverlay(next: Overlay, trigger: HTMLElement) {
    opener.current = trigger
    transitionLanding(() => setOverlay(next))
  }

  function closeOverlay() {
    transitionLanding(() => setOverlay(null))
  }

  function closeMenu() {
    if (menu.current) menu.current.open = false
  }

  return (
    <div
      className={student ? "landing student-landing" : "landing"}
      onPointerMove={student ? undefined : trackPointer}
      onPointerLeave={(event) => { delete event.currentTarget.dataset.pointer }}
    >
      <div className="landing-backdrop" id="top" aria-hidden="true" />
      {!student && <div className="landing-cursor" aria-hidden="true"><i /><i /><i /></div>}
      <header className="landing-topbar">
        <div className="landing-wrap landing-header">
          <a href="#top" className="landing-brand">
            {student ? <BrandMark size={39} /> : <span className="landing-brand-mark"><Route size={23} aria-hidden="true" /></span>}
            <strong>知行桥</strong>
          </a>
          <nav className="landing-nav" aria-label="首屏导航">
            <details
              ref={menu}
              className="landing-menu"
              onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) closeMenu() }}
              onKeyDown={(event) => {
                if (event.key === 'Escape' && event.currentTarget.open) {
                  event.currentTarget.querySelector('summary')?.focus()
                  closeMenu()
                }
              }}
            >
              <summary>功能导览 <ChevronDown size={14} aria-hidden="true" /></summary>
              <div className="landing-dropdown">
                {features.map(({ id, title, icon: Icon }) => (
                  <a key={id} href={`#${id}`} onClick={closeMenu}>
                    <Icon size={15} aria-hidden="true" /> {title}
                  </a>
                ))}
              </div>
            </details>
            <a className="landing-help-link" href="#help">试用帮助</a>
          </nav>
          <a className="landing-header-action" href="#sign-in" onPointerMove={student ? undefined : trackControl}>
            <span>进入工作台 <ArrowUpRight size={15} aria-hidden="true" /></span>
          </a>
        </div>
      </header>

      <main className="landing-wrap">
        <section className="landing-hero" aria-labelledby="landing-title">
          <div className="landing-intro">
            {!student && <span className="landing-eyebrow"><i /> 校园事务协同</span>}
            <h1 id="landing-title" aria-label={BRAND_SLOGAN}>
              {BRAND_SLOGAN_LINES.map((line) => <span key={line}>{line}</span>)}
            </h1>
            <p>{student ? '报修、请假和学业支持，办理进度随时可查。' : '报修、请假与学业跟进，从发起到回应，每一步都有进度可查。'}</p>
            {!student && (
              <>
                <div className="landing-hero-actions">
                  <a className="landing-button landing-button-primary" href="#sign-in" onPointerMove={trackControl}>
                    <span>开始试用 <ArrowRight size={17} aria-hidden="true" /></span>
                  </a>
                  <a className="landing-button landing-button-outline" href="#features">
                    了解功能 <ArrowDown size={16} aria-hidden="true" />
                  </a>
                </div>
                <div className="landing-workflow" aria-label="诉求处理流程">
                  <span><Sparkles size={14} aria-hidden="true" /> 发起诉求</span>
                  <ArrowRight size={13} aria-hidden="true" />
                  <span><Route size={14} aria-hidden="true" /> 跨端处理</span>
                  <ArrowRight size={13} aria-hidden="true" />
                  <span><CircleCheck size={14} aria-hidden="true" /> 收到回应</span>
                </div>
              </>
            )}
          </div>
          <div className="landing-signin-slot">{children}</div>
        </section>

        <section className="landing-features" id="features" aria-labelledby="features-title">
          <div className="landing-section-heading">
            <h2 id="features-title">{student ? '校园事务服务' : '一站办，进度随时看'}</h2>
            {!student && <p>选择一张卡片，查看事项怎么流转。</p>}
          </div>
          <div className="landing-feature-grid">
            {features.map((feature) => <FeatureCard key={feature.id} feature={feature} active={overlay === feature.id} onOpen={openOverlay} student={student} />)}
          </div>
        </section>

        <section className="landing-help" id="help" aria-labelledby="help-title">
          <div>
            <h2 id="help-title">试用帮助</h2>
            <button type="button" className="landing-inline-link" aria-haspopup="dialog" onClick={(event) => openOverlay('trial', event.currentTarget)}>
              查看试用说明 <ArrowUpRight size={16} aria-hidden="true" />
            </button>
          </div>
          <div className="landing-faq">
            <details name="landing-faq">
              <summary>试用账号从哪里获取？ <ChevronDown size={17} aria-hidden="true" /></summary>
              <p>请联系邀请你参加试用的项目成员，获取与你的角色对应的账号和登录入口。</p>
            </details>
            <details name="landing-faq">
              <summary>登录失败怎么办？ <ChevronDown size={17} aria-hidden="true" /></summary>
              <p>确认进入了对应角色的页面，检查账号和密码后重试。账号停用或过期时，请联系项目成员。</p>
            </details>
            <details name="landing-faq">
              <summary>怎么提交体验反馈？ <ChevronDown size={17} aria-hidden="true" /></summary>
              <p>登录工作台后，使用页面上的「试用反馈」说明你遇到的问题或想法。</p>
            </details>
          </div>
        </section>
      </main>

      <footer className="landing-footer landing-wrap">
        <p><strong>知行桥</strong><span>校园事务协同 · 试用版</span></p>
        <div>
          <a href="#sign-in">前往登录 <ArrowDownRight size={15} aria-hidden="true" /></a>
          <a href="#top">返回顶部 <ArrowUpRight size={15} aria-hidden="true" /></a>
        </div>
      </footer>

      <dialog
        ref={dialog}
        className={`landing-dialog ${selected ? `landing-feature-${selected.id}` : ''}`}
        aria-labelledby="landing-dialog-title"
        onCancel={(event) => { event.preventDefault(); closeOverlay() }}
        onClick={(event) => { if (event.target === event.currentTarget) closeOverlay() }}
      >
        {overlay && (
          <div className="landing-dialog-body">
            <button type="button" className="landing-dialog-close" aria-label="关闭弹窗" onClick={closeOverlay}><X size={19} /></button>
            {selected ? (
              <>
                <span className="landing-feature-icon" style={{ viewTransitionName: `landing-${selected.id}` }}>
                  <selected.icon size={23} aria-hidden="true" />
                </span>
                <h2 id="landing-dialog-title">{selected.title}</h2>
                <p>{selected.detail}</p>
                <ol className="landing-steps">
                  {selected.steps.map((step) => <li key={step}>{step}</li>)}
                </ol>
              </>
            ) : (
              <>
                <span className="landing-feature-icon"><GraduationCap size={23} aria-hidden="true" /></span>
                <h2 id="landing-dialog-title">试用说明</h2>
                <p>这是校园事务协同系统的测试版本。请使用独立试用账号和虚构业务数据。体验过程中可以通过端内反馈入口提交问题。</p>
              </>
            )}
            <button type="button" className="landing-button landing-button-outline" onClick={closeOverlay}>
              <ArrowLeft size={16} aria-hidden="true" /> 返回
            </button>
          </div>
        )}
      </dialog>
    </div>
  )
}
