import { useState } from 'react'
import { Link } from 'react-router-dom'
import { BrainCircuit } from 'lucide-react'
import { useApi } from '../../lib/useApi'
import { request } from '../../lib/api'
import './work-tools.css'

export const focusLabels = { academic: '学业跟进', leave: '请假', appointment: '预约沟通', repair: '报修', ticket: '其他诉求' }
export const styleLabels = { concise: '简明', warm: '亲切', detailed: '详细' }
export type Area = keyof typeof focusLabels
export type DraftStyle = keyof typeof styleLabels
export type Playbook = { area: Area; text: string }
export type Preferences = { enabled: boolean; style: DraftStyle; focus: Area; playbooks: Playbook[]; version: number }

export function PersonalProfile({ student = false }: { student?: boolean }) {
  const profile = useApi<Preferences>('/ai/personal-profile')
  const [message, setMessage] = useState('')
  return <main className="page work-tools">
    <header className="work-tools-header">
      <div><span className="work-tools-icon"><BrainCircuit aria-hidden="true" /></span><h1>个人记忆</h1></div>
      <Link className="work-tools-link" to={student ? '/student/assistant' : '/counselor/assistant'}>返回 AI 助手</Link>
    </header>
    {profile.error && <p role="alert">{profile.error} <button onClick={profile.reload}>重试</button></p>}
    {profile.loading && !profile.data && <p role="status">正在读取个人记忆…</p>}
    {profile.data && <ProfileForm key={profile.data.version} initial={profile.data} onSaved={updated => { profile.setData(updated); setMessage('已保存个人记忆。') }} student={student} />}
    {message && <p role="status">{message}</p>}
    {!student && <Link className="work-tools-link" to="/counselor/memories">查看已办结咨询积累的处理经验</Link>}
  </main>
}

function ProfileForm({ initial, onSaved, student }: { initial: Preferences; onSaved: (profile: Preferences) => void; student: boolean }) {
  const [profile, setProfile] = useState(initial)
  const [area, setArea] = useState<Area>(initial.focus)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const note = profile.playbooks.find(entry => entry.area === area)?.text || ''

  async function save() {
    setBusy(true)
    setError('')
    try {
      const updated = await request<Preferences>('/ai/personal-profile', {
        method: 'PUT',
        body: JSON.stringify({ ...profile, playbooks: profile.playbooks.filter(entry => entry.text.trim()) }),
      })
      onSaved(updated)
    } catch (e) {
      setError(e instanceof Error ? e.message : '保存失败，请重试。')
    } finally {
      setBusy(false)
    }
  }

  return <form className="work-tools-panel work-tools-form" onSubmit={e => { e.preventDefault(); void save() }}>
    <label className="work-tools-check"><input type="checkbox" checked={profile.enabled} onChange={e => setProfile({ ...profile, enabled: e.target.checked })} />启用我的个人记忆</label>
    <div className="work-tools-field-pair">
      <label>回复语气<select value={profile.style} onChange={e => setProfile({ ...profile, style: e.target.value as DraftStyle })}>
        {Object.entries(styleLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select></label>
      <label>{student ? '常问事项' : '简报关注事项'}<select value={profile.focus} onChange={e => setProfile({ ...profile, focus: e.target.value as Area })}>
        {Object.entries(focusLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select></label>
    </div>
    <label>{student ? '备忘场景' : '处理经验场景'}<select value={area} onChange={e => setArea(e.target.value as Area)}>
      {Object.entries(focusLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
    </select></label>
    <label>{student ? '我的备忘' : '我的处理经验'}<textarea maxLength={240} rows={4} value={note}
      placeholder={student ? '例如：预约前先整理想问的问题' : '例如：先问学生哪门课最需要帮助，约定下次联系时间'}
      onChange={e => setProfile({ ...profile, playbooks: [...profile.playbooks.filter(entry => entry.area !== area), { area, text: e.target.value }] })} /></label>
    <p className="work-tools-muted">每类一条，留空后保存即可清除。仅当前账号可见，请填写通用做法。</p>
    <button type="submit" className="primary-button" disabled={busy}>{busy ? '保存中…' : '保存记忆'}</button>
    {error && <p role="alert">{error}</p>}
  </form>
}
