import { useAuth } from '../../context/AuthContext'
import { request } from '../../lib/api'
import { Link, useSearchParams } from 'react-router-dom'
import { LeavePanel } from './Leaves'
export function LeavePage() {
  const { user } = useAuth()
  const [params] = useSearchParams()
  const leaveId = user?.role === 'counselor' ? params.get('leave') : null
  return <div className="page">
    {leaveId && <Link className="text-button" to="/counselor/leaves">查看全部请假</Link>}
    <LeavePanel role={user!.role} leaveId={leaveId} call={(path, body, method = 'POST') => request(path, {
    method: body === undefined ? 'GET' : method, body: body === undefined ? undefined : JSON.stringify(body),
  })} /></div>
}
