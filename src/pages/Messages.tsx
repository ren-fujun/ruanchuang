import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Bell,
  BellRing,
  CalendarDays,
  CheckCheck,
  ChevronRight,
  Clock3,
  Inbox,
  ShieldAlert,
  Sparkles,
  Wrench,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { api } from '../lib/api'
import { useApi } from '../lib/useApi'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'
import { formatDateTime, formatTime } from '../lib/format'
import type { Notification } from '../types'
import { PageHeader } from '../components/layout/AppShell'
import { EmptyState, SkeletonPage } from '../components/ui'
import { AlertSettings } from '../features/notifications/CampusAlerts'
import './student/personal.css'

const noteIcons: Record<string, LucideIcon> = {
  risk: ShieldAlert,
  sla: Clock3,
  ticket: Inbox,
  ai: Sparkles,
  system: Bell,
  reminder: BellRing,
}

function getStudentNoteIcon(note: Notification) {
  if (note.type === 'risk') return ShieldAlert
  if (note.repairId || note.type === 'repair') return Wrench
  if (note.type === 'system' && note.title.includes('预约')) return CalendarDays
  return noteIcons[note.type] || Bell
}

export function MessagesPage() {
  const navigate = useNavigate()
  const { user } = useAuth()
  const isStudent = user?.role === 'student'
  const { toast } = useToast()
  const { data, loading, error, setData, reload } = useApi<{ notifications: Notification[]; unread: number }>('/notifications')
  const [filter, setFilter] = useState<'all' | 'unread'>('all')
  useEffect(() => {
    window.addEventListener('zhihui:refresh-unread', reload)
    return () => window.removeEventListener('zhihui:refresh-unread', reload)
  }, [reload])

  const notifications = useMemo(() => {
    const items = data?.notifications || []
    return filter === 'unread' ? items.filter((item) => !item.read) : items
  }, [data, filter])

  const groups = useMemo(() => {
    const today: Notification[] = []
    const yesterday: Notification[] = []
    const earlier: Notification[] = []
    const now = new Date()
    notifications.forEach((note) => {
      const date = new Date(note.at)
      const diff = Math.floor(
        (new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime() -
          new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()) /
          86400000,
      )
      if (diff <= 0) today.push(note)
      else if (diff === 1) yesterday.push(note)
      else earlier.push(note)
    })
    return [
      { label: '今天', items: today },
      { label: '昨天', items: yesterday },
      { label: '更早', items: earlier },
    ].filter((group) => group.items.length)
  }, [notifications])

  const markAll = async () => {
    try {
      await api.readAll()
      setData((current) =>
        current
          ? {
              ...current,
              notifications: current.notifications.map((note) => ({ ...note, read: true })),
              unread: 0,
            }
          : current,
      )
      toast('消息已全部标记为已读', 'success')
      window.dispatchEvent(new CustomEvent('zhihui:refresh-unread'))
    } catch (err: any) {
      toast(err?.message || '操作失败', 'error')
    }
  }

  const openNote = async (note: Notification) => {
    if (!note.read) {
      setData((current) =>
        current
          ? {
              ...current,
              unread: Math.max(0, current.unread - 1),
              notifications: current.notifications.map((item) =>
                item.id === note.id ? { ...item, read: true } : item,
              ),
            }
          : current,
      )
      try {
        await api.readNotification(note.id)
        window.dispatchEvent(new CustomEvent('zhihui:refresh-unread'))
      } catch {
        // Navigation should not be blocked by a read receipt.
      }
    }
    if (note.repairId) {
      navigate('/' + user!.role + '/repairs/' + note.repairId)
      return
    }
    if (note.appointmentId) {
      const path = isStudent ? '/student/progress/appointments' : '/counselor/appointments'
      navigate(path + '?chat=' + encodeURIComponent(note.appointmentId))
      return
    }
    if (note.ticketId?.startsWith('ZX')) {
      navigate(
        user?.role === 'student'
          ? `/student/tickets/${note.ticketId}`
          : `/counselor/tickets/${note.ticketId}`,
      )
    }
  }

  const unread = data?.unread || 0

  return (
    <div className={`page messages-page${isStudent ? ' student-personal-page student-personal-messages' : ''}`}>
      <PageHeader
        title="消息"
        icon={isStudent ? Bell : undefined}
        right={
          <button className="text-button subtle" onClick={markAll} disabled={!unread}>
            <CheckCheck size={15} />
            全部已读
          </button>
        }
      />
      <AlertSettings />

      {!isStudent && (
        <div className="messages-summary">
          <strong>{unread ? `${unread} 条未读` : '全部已读'}</strong>
          <i />
          <span>{notifications.length} 条消息</span>
        </div>
      )}

      <div className="filter-bar compact" role={isStudent ? 'group' : undefined} aria-label={isStudent ? '消息筛选' : undefined}>
        <button className={filter === 'all' ? 'active' : ''} aria-pressed={isStudent ? filter === 'all' : undefined}
          onClick={() => setFilter('all')}>全部</button>
        <button className={filter === 'unread' ? 'active' : ''} aria-pressed={isStudent ? filter === 'unread' : undefined}
          onClick={() => setFilter('unread')}>
          未读
          {unread > 0 && <i>{unread}</i>}
        </button>
      </div>

      {loading && !data ? (
        <SkeletonPage />
      ) : error && !data ? (
        <EmptyState
          title="消息加载失败"
          body={error}
          action={<button className="primary-button small" onClick={reload}>重新加载</button>}
        />
      ) : notifications.length === 0 ? (
        <EmptyState
          icon={isStudent
            ? <img className="student-empty-art" src="/student-campus/inbox.webp" alt="" />
            : <Inbox size={24} />}
          title={filter === 'unread' ? '没有未读消息' : '这里还很安静'}
          body="工单有进展时，消息会出现在这里。"
        />
      ) : (
        <div className="message-groups">
          {groups.map((group) => (
            <section key={group.label} className="message-group">
              <div className="message-group-head">
                {isStudent ? <h2>{group.label}</h2> : <span>{group.label}</span>}
                <i />
              </div>
              {group.items.map((note) => {
                const Icon = isStudent ? getStudentNoteIcon(note) : noteIcons[note.type] || Bell
                const time = isStudent && group.label === '更早' ? formatDateTime(note.at) : formatTime(note.at)
                return (
                  <button
                    className={`message-item tone-${note.tone} ${note.read ? 'read' : 'unread'}`}
                    key={note.id}
                    onClick={() => openNote(note)}
                  >
                    <span className="message-icon"><Icon size={18} aria-hidden="true" /></span>
                    <span className="message-body">
                      <span className="message-meta">
                        <strong>{note.title}</strong>
                        <time dateTime={note.at}>{time}</time>
                      </span>
                      <span className="message-text">{note.body}</span>
                    </span>
                    {!note.read ? <i className="message-unread-dot" aria-label={isStudent ? '未读' : undefined} /> : <ChevronRight size={15} className="message-chevron" />}
                  </button>
                )
              })}
            </section>
          ))}
        </div>
      )}
    </div>
  )
}
