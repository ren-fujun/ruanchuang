import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { BellRing, Volume2 } from 'lucide-react'
import { useAuth } from '../../context/AuthContext'
import { useToast } from '../../context/ToastContext'
import { request } from '../../lib/api'
import './notifications.css'

type Alert = { id: string; kind: 'appointment_message' | 'student_high_risk'; at: string }
const pushUrl = '/notification-alerts/push'
const pushSupported = () => window.isSecureContext && 'serviceWorker' in navigator &&
  'PushManager' in window && 'Notification' in window && import.meta.env.VITE_USE_MOCK !== 'true'
const textOf = (alert: Alert) => alert.kind === 'student_high_risk'
  ? '收到学生主动标记的高危诉求，请到消息中心查看'
  : '收到新的预约消息'

function playTone(context: AudioContext, urgent: boolean) {
  if (context.state !== 'running') return
  const start = context.currentTime + 0.025
  ;(urgent ? [660, 880, 660] : [660, 830]).forEach((frequency, index) => {
    const at = start + index * (urgent ? 0.21 : 0.13)
    const oscillator = context.createOscillator()
    const volume = context.createGain()
    oscillator.frequency.value = frequency
    volume.gain.setValueAtTime(0.001, at)
    volume.gain.exponentialRampToValueAtTime(0.15, at + 0.02)
    volume.gain.exponentialRampToValueAtTime(0.001, at + 0.15)
    oscillator.connect(volume).connect(context.destination)
    oscillator.start(at)
    oscillator.stop(at + 0.16)
  })
}

function decodeKey(key: string) {
  const encoded = key.replaceAll('-', '+').replaceAll('_', '/').padEnd(Math.ceil(key.length / 4) * 4, '=')
  return Uint8Array.from(atob(encoded), char => char.charCodeAt(0))
}

type Settings = {
  sound: boolean
  setSound: (enabled: boolean) => Promise<void>
  push: boolean
  canPush: boolean
  setPush: (enabled: boolean) => Promise<void>
}
const AlertContext = createContext<Settings | null>(null)

export function CampusAlertsProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth()
  const eligible = !!user && ['student', 'counselor'].includes(user.role) && !user.mustChangePassword
  const { toast } = useToast()
  const soundKey = 'zhixingqiao:alert-sound:' + (user?.id || '')
  const pushKey = 'zhixingqiao:alert-push:' + (user?.id || '')
  const [, setPreferencesVersion] = useState(0)
  const [publicKey, setPublicKey] = useState<string | null>(null)
  const sound = eligible && localStorage.getItem(soundKey) === 'true'
  const push = eligible && pushSupported() && publicKey !== null && Notification.permission === 'granted' &&
    localStorage.getItem(pushKey) === 'true'
  const audio = useRef<AudioContext | null>(null)
  const soundRef = useRef(sound)
  soundRef.current = sound

  const unlockAudio = async () => {
    audio.current ??= new AudioContext()
    await audio.current.resume()
    return audio.current
  }

  useEffect(() => {
    if (!sound) return
    const unlock = () => void unlockAudio().catch(() => {})
    document.addEventListener('pointerdown', unlock)
    document.addEventListener('keydown', unlock)
    return () => {
      document.removeEventListener('pointerdown', unlock)
      document.removeEventListener('keydown', unlock)
    }
  }, [sound])

  useEffect(() => {
    setPublicKey(null)
    if (!eligible || !pushSupported()) return
    const controller = new AbortController()
    void navigator.serviceWorker.register('/notification-worker.js').catch(() => {})
    void request<{ publicKey: string | null }>(pushUrl, { signal: controller.signal })
      .then(result => setPublicKey(result.publicKey)).catch(() => {})
    return () => controller.abort()
  }, [eligible, user?.id])

  useEffect(() => {
    if (!eligible || !push || !publicKey) return
    const controller = new AbortController()
    // Rebind a prior opt-in to the current login session if the user signed in again.
    void navigator.serviceWorker.ready.then(async registration => {
      if (controller.signal.aborted) return
      const item = await registration.pushManager.getSubscription()
      if (!item) {
        if (controller.signal.aborted) return
        localStorage.removeItem(pushKey)
        setPreferencesVersion(value => value + 1)
        return
      }
      await request(pushUrl, { method: 'POST', body: JSON.stringify(item), signal: controller.signal })
    }).catch(() => {})
    return () => controller.abort()
  }, [eligible, push, publicKey, pushKey])

  useEffect(() => {
    if (!eligible) return
    const controller = new AbortController()
    const seen = new Map<string, number>()
    let initialized = false
    let busy = false
    async function check() {
      if (busy || controller.signal.aborted || document.visibilityState !== 'visible' || !document.hasFocus()) return
      busy = true
      try {
        const { items } = await request<{ items: Alert[] }>('/notification-alerts', { signal: controller.signal })
        if (controller.signal.aborted) return
        for (const [id, at] of seen) if (at < Date.now() - 6 * 60_000) seen.delete(id)
        const fresh = items.filter(item => !seen.has(item.id))
        items.forEach(item => seen.set(item.id, Date.parse(item.at)))
        if (initialized && fresh.length) {
          const urgent = fresh.find(item => item.kind === 'student_high_risk')
          toast(textOf(urgent ?? fresh[0]), urgent ? 'error' : 'info')
          if (soundRef.current && audio.current) playTone(audio.current, !!urgent)
          window.dispatchEvent(new Event('zhihui:refresh-unread'))
        }
        initialized = true
      } catch {
        // The inbox remains the source of truth. Retry on the next visible poll.
      } finally {
        busy = false
      }
    }
    const onPush = (event: MessageEvent) => {
      if (event.data?.type === 'zhixingqiao:check-alerts') void check()
    }
    const interval = window.setInterval(check, 4000)
    document.addEventListener('visibilitychange', check)
    window.addEventListener('focus', check)
    navigator.serviceWorker?.addEventListener('message', onPush)
    void check()
    return () => {
      controller.abort()
      window.clearInterval(interval)
      document.removeEventListener('visibilitychange', check)
      window.removeEventListener('focus', check)
      navigator.serviceWorker?.removeEventListener('message', onPush)
    }
  }, [eligible, user?.id, toast])

  async function setSound(enabled: boolean) {
    if (enabled) playTone(await unlockAudio(), false)
    localStorage.setItem(soundKey, String(enabled))
    setPreferencesVersion(value => value + 1)
  }

  async function setPush(enabled: boolean) {
    if (!publicKey || !pushSupported()) throw new Error('当前无法开启手机通知，请在消息中心查看更新。')
    if (enabled && await Notification.requestPermission() !== 'granted') {
      throw new Error('请在浏览器或安卓系统设置中允许通知。')
    }
    const registration = await navigator.serviceWorker.ready
    const existing = await registration.pushManager.getSubscription()
    if (enabled) {
      const item = existing ?? await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: decodeKey(publicKey),
      })
      await request(pushUrl, { method: 'POST', body: JSON.stringify(item) })
    } else if (existing) {
      await request(pushUrl, { method: 'DELETE', body: JSON.stringify({ endpoint: existing.endpoint }) })
      await existing.unsubscribe()
    }
    localStorage.setItem(pushKey, String(enabled))
    setPreferencesVersion(value => value + 1)
  }

  return <AlertContext.Provider value={{ sound, setSound, push, canPush: !!publicKey, setPush }}>
    {children}
  </AlertContext.Provider>
}

export function AlertSettings() {
  const settings = useContext(AlertContext)
  const [busy, setBusy] = useState(false)
  const [feedback, setFeedback] = useState('')
  if (!settings) return null
  const { sound, setSound, push, canPush, setPush } = settings
  async function change(action: () => Promise<void>) {
    setFeedback('')
    setBusy(true)
    try { await action() }
    catch (error) { setFeedback(error instanceof Error ? error.message : '未能调整提醒，请重试。') }
    finally { setBusy(false) }
  }
  return <section className="campus-alert-settings" aria-label="消息提醒">
    <button type="button" aria-pressed={sound} disabled={busy}
      onClick={() => void change(() => setSound(!sound))}>
      <Volume2 size={17} />{sound ? '网页提示音已开启' : '开启网页提示音'}
    </button>
    {canPush && <button type="button" aria-pressed={push} disabled={busy}
      onClick={() => void change(() => setPush(!push))}>
      <BellRing size={17} />{push ? '后台通知已开启' : '开启后台通知'}
    </button>}
    <p>{canPush
      ? push
        ? '可在手机的通知设置里调整提示音和锁屏显示。'
        : '开启后按提示允许浏览器发送通知，切到其他应用时也能收到提醒。'
      : '当前无法在锁屏时接收提醒，可在消息中心查看新消息。'}</p>
    {feedback && <p role="alert">{feedback}</p>}
  </section>
}
