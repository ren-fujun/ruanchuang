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
      <LeavePanel
        historyOnly={historyOnly}
          leaveId={leaveId}
        role={user!.role}
        studentHome={user?.role === 'student'}
        historyActions={historyOnly}
        call={(path, body, method = 'POST') => request(path, {
          method: body === undefined ? 'GET' : method,
          body: body === undefined ? undefined : JSON.stringify(body),
        })}
      />
    </div>
  )
}
