import { CalendarDays, ClipboardCheck, ClipboardList, GraduationCap, MessagesSquare, Sparkles, Wrench } from 'lucide-react'
import type { ReactNode } from 'react'

const icons = {
  academic: GraduationCap,
  assistant: Sparkles,
  appointments: CalendarDays,
  leaves: ClipboardCheck,
  progress: ClipboardList,
  repairs: Wrench,
  tickets: MessagesSquare,
}

const illustrations: Partial<Record<keyof typeof icons, string>> = {
  progress: 'checklist',
  academic: 'books',
  assistant: 'study',
}

export function StudentPageIntro({ service, title, children }: {
  service: keyof typeof icons
  title: string
  children?: ReactNode
}) {
  const Icon = icons[service]
  const illustration = illustrations[service]
  return (
    <header className="student-page-intro">
      <span className="student-intro-icon"><Icon size={25} aria-hidden="true" /></span>
      <div className="student-intro-copy">
        <h1>{title}</h1>
        {children}
      </div>
      {illustration && <img className="student-intro-art" src={`/student-campus/${illustration}.webp`} alt="" />}
    </header>
  )
}
