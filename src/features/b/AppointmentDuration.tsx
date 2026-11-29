import { useEffect, useId, useRef, useState } from 'react'
import { cRequest } from '../c/api'

export type AppointmentSuggestion = {
  category: 'signing' | 'consultation' | 'academic' | 'unknown'
  label: string
  durationMinutes: 5 | 15 | 20 | null
  reason: string
  source: 'rules' | 'model' | 'manual'
}

export function AppointmentDuration({ topic, disabled }: { topic: string; disabled: boolean }) {
  const labelId = useId()
  const [duration, setDuration] = useState('')
  const [hint, setHint] = useState('')
  const [loading, setLoading] = useState(false)
  const pending = useRef<AbortController | null>(null)
  useEffect(() => () => pending.current?.abort(), [])

  async function requestSuggestion() {
    const controller = new AbortController()
    pending.current = controller
    setLoading(true)
    try {
      const result = await cRequest<AppointmentSuggestion>('/b/appointment-suggestion', {
        method: 'POST', body: JSON.stringify({ topic }), signal: controller.signal,
      })
      if (controller.signal.aborted) return
      if (result.durationMinutes) {
        setDuration(current => current || String(result.durationMinutes))
        setHint(`建议 ${result.durationMinutes} 分钟。 ${result.reason}`)
      } else {
        setHint(result.reason)
      }
    } catch {
      if (!controller.signal.aborted) setHint('暂时无法获取建议，请手动选择预计时长。')
    } finally {
      if (!controller.signal.aborted) setLoading(false)
    }
  }

  return <>
    <label><span id={labelId}>预计沟通时长</span>
      <select name="durationMinutes" aria-labelledby={labelId} value={duration} disabled={disabled}
        onChange={event => setDuration(event.target.value)}>
        <option value="">请选择预计时长</option>
        {[5, 15, 20, 30].map(minutes => <option key={minutes} value={minutes}>{minutes} 分钟</option>)}
      </select>
    </label>
    <div className="appointment-editor-actions">
      <button type="button" className="c-outline" onClick={() => void requestSuggestion()}
        disabled={disabled || loading || topic.length < 2}>
        {loading ? '正在获取建议…' : '获取时长建议'}
      </button>
    </div>
    {hint && <p role="status">{hint}</p>}
  </>
}
