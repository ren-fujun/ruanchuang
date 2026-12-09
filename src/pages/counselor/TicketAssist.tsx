import { createRequestId } from '../../lib/requestId'
import { forwardRef, useImperativeHandle, useCallback, useEffect, useRef, useState } from 'react'
import { ApiError, request } from '../../lib/api'
import './ticket-assist.css'

type Source = { id: string; kind: string; text: string }
export type Assist = {
  traceId?:string
  memoryInfo?: {count:number; availableCount?:number; mode:string}
  handlingSuggestions?: {text:string;sourceId:string;quote:string;sampleCount:number}[]
  summary: { sourceId: string; kind: string; text: string; quote?: string; section: 'request' | 'progress' | 'conflict' }[]
  currentUnderstanding: { original: { sourceId: string; text: string }; latest: { sourceId: string; text: string } | null; needsReconciliation: boolean; verified: false }
  nextActions: { kind: string; text: string; sourceIds: string[] }[]
  sources: Source[]; citations: { id: string; title: string; excerpt: string }[]
  inputVersion: string; truncated: boolean; engine: string; draft?: string
}
type Message = { id: string; seq: number; senderId: string; senderName: string; text: string; createdAt: string }
type Page = { items: Message[]; hasMore: boolean; nextBeforeSeq: number | null }
const newId = () => createRequestId()

export const TicketAssist = forwardRef<{ generate: (kind: 'summary' | 'reply') => void }, { id: string; studentId: string; canRead: boolean; canSend: boolean; reload: () => void; onGenerated: (item: Assist | null) => void; onBusy: (busy: boolean) => void }>(function TicketAssist({ id, studentId, canRead, canSend, reload, onGenerated, onBusy }, ref) {
  const [result, setResult] = useState<Assist | null>(null)
  const [messages, setMessages] = useState<Message[]>([])
  const [before, setBefore] = useState<number | null>(null)
  const [hasMore, setHasMore] = useState(false)
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState('')
  const [notice, setNotice] = useState('')
  const [messageError, setMessageError] = useState('')
  const pending = useRef<{ text: string; id: string; assistantTraceId?:string } | null>(null)
  const draftOrigin=useRef<string|undefined>(undefined)
  const draftRef = useRef(draft)
  draftRef.current = draft
  const lock = useRef(false)
  const loadMessages = useCallback(async (older = false) => {
    if (!canRead) return
    try {
      const query = older && before !== null ? `?beforeSeq=${before}` : ''
      const page = await request<Page>(`/tickets/${encodeURIComponent(id)}/messages${query}`)
      setMessages(current => older ? [...page.items, ...current.filter(item => !page.items.some(old => old.id === item.id))] : page.items)
      setBefore(page.nextBeforeSeq); setHasMore(page.hasMore); setMessageError('')
    } catch (error) { setMessageError(error instanceof Error ? error.message : '对话加载失败，请重试。') }
  }, [before, canRead, id])
  useEffect(() => { setResult(null); setDraft(''); draftOrigin.current=undefined; pending.current = null; setMessages([]); setNotice('') }, [id])
  useEffect(() => { if (canRead) void loadMessages() }, [id, canRead]) // load only on entry; refresh is explicit
  useImperativeHandle(ref, () => ({ generate: kind => { void generate(kind) } }))
  async function generate(kind: 'summary' | 'reply') {
    if (!canRead || (kind === 'reply' && !canSend)) return
    if (lock.current) return
    lock.current = true; setBusy(kind); onBusy(true); setNotice('')
    try {
      const payload = kind === 'reply' && result?.inputVersion ? { inputVersion: result.inputVersion } : {}
      const { item } = await request<{ item: Assist }>(`/tickets/${encodeURIComponent(id)}/ai-${kind === 'summary' ? 'summary' : 'reply-draft'}`, { method: 'POST', body: JSON.stringify(payload) })
      setResult(item); onGenerated(item)
      if (kind === 'reply' && item.draft != null) {
        if (!draftRef.current.trim() || window.confirm('编辑框已有内容，是否用新草稿替换？取消将保留原文。')) { setDraft(item.draft); draftOrigin.current=item.traceId; pending.current = null }
      }
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) {
        setResult(null); onGenerated(null); reload(); void loadMessages(); setNotice('学生资料或办理进展已变化，请核对最新内容后重新生成。已编辑文字仍保留。')
      } else setNotice(error instanceof Error ? error.message : '生成失败，请稍后重试。')
    } finally { lock.current = false; setBusy(''); onBusy(false) }
  }
  async function send() {
    const text = draft.trim()
    if (!text || draft.length > 2000 || lock.current || !canSend) return
    lock.current = true; setBusy('send'); setNotice('')
    const attempt = pending.current?.text === text ? pending.current : { text, id: newId(), assistantTraceId:draftOrigin.current }
    pending.current = attempt
    try {
      await request(`/tickets/${encodeURIComponent(id)}/messages`, { method: 'POST', body: JSON.stringify({ text, clientMessageId: attempt.id, assistantTraceId:attempt.assistantTraceId }) })
      pending.current = null; draftOrigin.current=undefined; setDraft(''); setNotice('消息已发送。'); await loadMessages(); reload()
    } catch (error) { setNotice(error instanceof Error ? error.message : '发送失败，请重试；编辑内容已保留。') }
    finally { lock.current = false; setBusy('') }
  }
  if (!canRead) return null
  return <section className="ticket-assist" aria-label="与学生沟通">
    <header><h2>与学生沟通</h2></header>
    {busy && <p role="status">{busy === 'send' ? '正在发送…' : '正在整理，请稍候…'}</p>}
    {notice && <p role="status" className="ticket-assist-notice">{notice}</p>}
    <div className="ticket-assist-chat"><div className="ticket-assist-chat-head"><h3>与学生的对话</h3><button type="button" onClick={() => void loadMessages()}>刷新消息</button></div>
      {messageError && <p role="alert">{messageError}</p>}{hasMore && <button type="button" onClick={() => void loadMessages(true)}>查看更早消息</button>}
      <div className="ticket-assist-thread" role="log" aria-label="诉求对话记录">{messages.length ? messages.map(message => <article key={message.id}><small>{message.senderId === studentId ? '学生' : message.senderName} · {new Date(message.createdAt).toLocaleString('zh-CN')}</small><p>{message.text}</p></article>) : <p>暂无对话消息。</p>}</div>
      {canSend ? <form onSubmit={event => { event.preventDefault(); void send() }}><label htmlFor="ticket-assist-draft">回复内容</label><textarea id="ticket-assist-draft" rows={4} value={draft} disabled={busy === 'send'} onChange={event => setDraft(event.target.value)} placeholder="可自行填写或生成草稿，核对后手动发送" /><div className="ticket-assist-chat-head">{draft.length > 2000 && <small role="alert">内容过长，请删减后发送。</small>}<button type="submit" disabled={!!busy || !draft.trim() || draft.length > 2000}>发送消息</button></div></form> : <p>该诉求目前为只读状态，不能发送消息。</p>}
    </div>
  </section>
})

