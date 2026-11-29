import { Link } from 'react-router-dom'
import { useAuth } from '../../context/AuthContext'
import { request } from '../../lib/api'
import { LeavePanel } from './Leaves'

export function LeavePage({ historyOnly = false }: { historyOnly?: boolean }) {
  const { user } = useAuth()
  return (
    <div className="page">
      {historyOnly && (
        <div className="c-actions">
          <Link className="student-progress-back" to="/student/progress">← 返回进度总览</Link>
          <Link className="c-primary" to="/student/leaves">申请请假</Link>
        </div>
      )}
      <LeavePanel
        historyOnly={historyOnly}
        role={user!.role}
        call={(path, body, method = 'POST') => request(path, {
          method: body === undefined ? 'GET' : method,
          body: body === undefined ? undefined : JSON.stringify(body),
        })}
      />
    </div>
  )
}
