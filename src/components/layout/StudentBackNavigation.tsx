import { useLayoutEffect, useRef } from 'react'
import { useLocation, useNavigate, useNavigationType } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'
import './student-navigation.css'

const primaryPages = new Set(['/student/home', '/student/progress', '/student/messages', '/student/profile'])

export function isStudentPrimaryPage(pathname: string) {
  return primaryPages.has(pathname.replace(/\/+$/, ''))
}

function parentPage(pathname: string) {
  const [, , section, id, action] = pathname.split('/')
  if (section === 'progress') return '/student/progress'
  if (section === 'assistant' && id) return '/student/assistant'
  if (section === 'repairs' || section === 'tickets') {
    if (!id || id === 'new') return '/student/progress'
    if (action && section === 'tickets') return `/student/tickets/${id}`
    return `/student/${section}`
  }
  return '/student/home'
}

// Record the previous distinct student page on this browser entry. This survives
// reload and browser back/forward without putting form data into navigation state.
export function StudentBackNavigation() {
  const location = useLocation()
  const navigationType = useNavigationType()
  const navigate = useNavigate()
  const last = useRef<{ key: string; path: string; index: number; back?: number }>()

  useLayoutEffect(() => {
    const entry = window.history.state
    if (!Number.isInteger(entry?.idx) || last.current?.key === location.key) return
    const previous = last.current
    let back = entry.studentBackIndex
    if (previous && navigationType === 'PUSH') {
      back = previous.path === location.pathname ? previous.back : previous.index
    } else if (previous && navigationType === 'REPLACE') {
      back = previous.back
    }
    if (back !== entry.studentBackIndex) {
      window.history.replaceState({ ...entry, studentBackIndex: back }, '')
    }
    last.current = { key: location.key, path: location.pathname, index: entry.idx, back }
  }, [location.key, location.pathname, navigationType])

  if (isStudentPrimaryPage(location.pathname)) return null
  function goBack() {
    const { idx, studentBackIndex } = window.history.state ?? {}
    if (Number.isInteger(studentBackIndex) && studentBackIndex >= 0 && studentBackIndex < idx) {
      navigate(studentBackIndex - idx)
    } else {
      navigate(parentPage(location.pathname), { replace: true })
    }
  }

  return (
    <div className="student-back-row">
      <button type="button" className="student-back-button" onClick={goBack}>
        <ArrowLeft size={18} aria-hidden="true" />返回
      </button>
    </div>
  )
}
