import { Link, useSearchParams } from 'react-router-dom'
import { useAuth } from '../../context/AuthContext'
import { request } from '../../lib/api'
import { LeavePanel } from './Leaves'

export function LeavePage({ historyOnly = false }: { historyOnly?: boolean }) {
  const { user } = useAuth()
  const [params] = useSearchParams()
  const leaveId = user?.role === 'counselor' ? params.get('leave') : null
  return (
    <div className="page">
      {leaveId && <Link className="text-button" to="/counselor/leaves">返回全部请假</Link>}
      {historyOnly && (
        <div className="c-actions">
          <Link className="student-progress-back" to="/student/progress">← 返回进度总览</Link>
          <Link className="c-primary" to="/student/leaves">申请请假</Link>
        </div>
      )}
      <LeavePanel
        historyOnly={historyOnly}
          leaveId={leaveId}
        role={user!.role}
        call={(path, body, method = 'POST') => request(path, {
          method: body === undefined ? 'GET' : method,
          body: body === undefined ? undefined : JSON.stringify(body),
        })}
      />
    </div>
  )
}
