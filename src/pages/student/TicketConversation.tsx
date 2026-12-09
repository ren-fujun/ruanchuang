import { createRequestId } from '../../lib/requestId'
import { useCallback, useEffect, useRef, useState } from 'react'
import { request } from '../../lib/api'
import '../counselor/ticket-assist.css'

type Message = { id: string; senderId: string; senderName: string; text: string; createdAt: string }
type Page = { items: Message[]; hasMore: boolean; nextBeforeSeq: number | null }
export function TicketConversation({ id, studentId, canRead, canSend }: { id: string; studentId: string; canRead: boolean; canSend: boolean }) {
  const [messages, setMessages] = useState<Message[]>([])
  const [before, setBefore] = useState<number | null>(null)
  const [hasMore, setHasMore] = useState(false)
  const [text, setText] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const pending = useRef<{ text: string; id: string } | null>(null)
  const lock = useRef(false)
  const load = useCallback(async (older = false) => {
    if (!canRead) return
    try {
      const suffix = older && before !== null ? `?beforeSeq=${before}` : ''
      const page = await request<Page>(`/tickets/${encodeURIComponent(id)}/messages${suffix}`)
      setMessages(current => older ? [...page.items, ...current.filter(item => !page.items.some(old => old.id === item.id))] : page.items)
      setBefore(page.nextBeforeSeq); setHasMore(page.hasMore)
    } catch (error) { setNotice(error instanceof Error ? error.message : '消息加载失败，请重试。') }
  }, [before, canRead, id])
  useEffect(() => { if (canRead) void load() }, [id, canRead])
  async function send() {
    const value = text.trim()
    if (!value || text.length > 2000 || lock.current || !canSend) return
    lock.current = true; setBusy(true); setNotice('')
    const attempt = pending.current?.text === value ? pending.current : { text: value, id: createRequestId() }
    pending.current = attempt
    try {
      await request(`/tickets/${encodeURIComponent(id)}/messages`, { method: 'POST', body: JSON.stringify({ text: value, clientMessageId: attempt.id }) })
      pending.current = null; setText(''); setNotice('消息已发送。'); await load()
    } catch (error) { setNotice(error instanceof Error ? error.message : '发送失败，内容已保留，请重试。') }
    finally { lock.current = false; setBusy(false) }
  }
  if (!canRead) return null
  return <section className="ticket-assist" aria-label="与辅导员对话"><div className="ticket-assist-chat-head"><h2>与辅导员对话</h2><button type="button" onClick={() => void load()}>刷新消息</button></div>
    {notice && <p role="status">{notice}</p>}{hasMore && <button type="button" onClick={() => void load(true)}>查看更早消息</button>}
    <div className="ticket-assist-thread" role="log" aria-label="诉求对话记录">{messages.length ? messages.map(message => <article key={message.id}><small>{message.senderId === studentId ? '我' : message.senderName} · {new Date(message.createdAt).toLocaleString('zh-CN')}</small><p>{message.text}</p></article>) : <p>暂无对话消息。</p>}</div>
    {canSend ? <form onSubmit={event => { event.preventDefault(); void send() }}><label htmlFor="student-ticket-message">补充或回复</label><textarea id="student-ticket-message" rows={3} value={text} disabled={busy} onChange={event => setText(event.target.value)} placeholder="向辅导员补充情况" /><div className="ticket-assist-chat-head"><small>{text.length}/2000 字{text.length > 2000 ? '，请先删减' : ''}</small><button type="submit" disabled={busy || !text.trim() || text.length > 2000}>发送消息</button></div></form> : <p>该诉求目前为只读状态，不能发送消息。</p>}
  </section>
}
