import { useEffect, useRef } from 'react'
import { Outlet, useLocation, useNavigate } from 'react-router-dom'
import { ArrowLeft, type LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { BottomNav } from './BottomNav'
import { isStudentPrimaryPage, StudentBackNavigation } from './StudentBackNavigation'
import { TrialFeedback } from '../../features/c/TrialFeedback'

export function AppShell() {
  const location = useLocation()
  const [, , section, detail] = location.pathname.split('/')
  const service = section === 'progress' ? detail || section : section
  const scrollRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior })
  }, [location.pathname])

  useEffect(() => {
    document.body.classList.add('theme-student')
    return () => document.body.classList.remove('theme-student')
  }, [])

  return (
    <div className="app-stage role-student" data-service={service}>
      <main className="app-device">
        <div className="app-scroll" ref={scrollRef}>
          <StudentBackNavigation />
          <Outlet />
          <TrialFeedback />
        </div>
        {isStudentPrimaryPage(location.pathname) && <BottomNav role="student" />}
      </main>
    </div>
  )
}

export function PageHeader({
  title,
  eyebrow,
  back = false,
  icon: Icon,
  right,
  transparent = false,
  className = '',
}: {
  title: string
  eyebrow?: string
  back?: boolean
  icon?: LucideIcon
  right?: ReactNode
  transparent?: boolean
  className?: string
}) {
  const navigate = useNavigate()
  return (
    <header className={`page-header ${transparent ? 'transparent' : ''} ${className}`}>
      <div className="page-header-row">
        {back ? (
          <button className="icon-button" onClick={() => navigate(-1)} aria-label="返回">
            <ArrowLeft size={19} />
          </button>
        ) : Icon ? (
          <span className="student-header-icon"><Icon size={21} aria-hidden="true" /></span>
        ) : (
          <div className="page-header-dot">
            <span />
          </div>
        )}
        <div className="page-header-titles">
          {eyebrow && <span className="eyebrow">{eyebrow}</span>}
          <h1>{title}</h1>
        </div>
        <div className="page-header-right">{right}</div>
      </div>
    </header>
  )
}
