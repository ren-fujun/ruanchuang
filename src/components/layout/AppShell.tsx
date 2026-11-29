import { useEffect, useRef } from 'react'
import { Outlet, useLocation, useNavigate } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'
import type { ReactNode } from 'react'
import { BottomNav } from './BottomNav'
import { TrialFeedback } from '../../features/c/TrialFeedback'

export function AppShell() {
  const location = useLocation()
  const scrollRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior })
  }, [location.pathname])

  useEffect(() => {
    document.body.classList.add('theme-student')
    return () => document.body.classList.remove('theme-student')
  }, [])

  return (
    <div className="app-stage role-student">
      <main className="app-device">
        <div className="app-scroll" ref={scrollRef}>
          <Outlet />
          <TrialFeedback />
        </div>
        <BottomNav role="student" />
      </main>
    </div>
  )
}

export function PageHeader({
  title,
  eyebrow,
  back = false,
  right,
  transparent = false,
  className = '',
}: {
  title: string
  eyebrow?: string
  back?: boolean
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
