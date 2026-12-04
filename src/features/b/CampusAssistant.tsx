import { useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ArrowRight, BookOpen, CalendarDays, ClipboardList, Droplets, HeartHandshake, MessageCircle, Plus, Send, Shield, Sparkles } from 'lucide-react'
import './assistant.css'
import { api, request } from '../../lib/api'
import { safeStudentPath } from './safe-student-path.mjs'

type ConsultationReply = {
  conversationId: string
  summary: string
  action: 'guidance' | 'answer' | 'handoff' | 'urgent_handoff' | 'clarify'
  answer: string
  engine?: 'deepseek+rules' | 'local-rules'
  policyVersion?: string
  next?: { label: string; path: string } | null
  source?: {
    title: string
    version: string
    department: string
    source: string
    excerpt: string
    validUntil: string
  } | null
}

const suggestedQuestions = [
  { text: '宿舍漏水怎么办？', icon: Droplets, tone: 'blue' },
  { text: '本科生请假找谁？', icon: ClipboardList, tone: 'lilac' },
  { text: '怎么预约辅导员？', icon: CalendarDays, tone: 'green' },
]

export function CampusAssistant() {
  const [text, setText] = useState(''),
    [reply, setReply] = useState<ConsultationReply | null>(null),
    [history, setHistory] = useState<{ text: string; reply: ConsultationReply }[]>([]),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  const questionInput = useRef<HTMLTextAreaElement>(null)
  const navigate = useNavigate()
  const nextAction = reply?.next
  const canHandoff = reply && ['handoff', 'urgent_handoff', 'clarify'].includes(reply.action)
  const send = async () => {
    setBusy(true)
    setError('')
    try {
      const data = await request<ConsultationReply>('/b/assistant', {
        method: 'POST',
        body: JSON.stringify({ text, conversationId: reply?.conversationId }),
      })
      setReply(data)
      setHistory(turns => [...turns, { text, reply: data }])
      setText('')
    } catch (e: any) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="page b-assistant">
      <header className="b-assistant-intro">
        <span className="b-assistant-intro-icon"><MessageCircle size={25} aria-hidden="true" /><Sparkles size={14} aria-hidden="true" /></span>
        <img className="student-assistant-art" src="/student-campus/study.webp" alt="" />
        <h1>AI 咨询与追问</h1><Link className="text-button" to="/student/assistant/knowledge">查询学校资料与出处</Link>
        <p>从宿舍报修到请假，先问问怎么处理。需要老师协助时，可核对摘要后转交。</p>
      </header>
      {history.length === 0 && (
        <section className="b-assistant-suggestions" aria-label="常见问题">
          <h2>试着这样问</h2>
          <div>
            {suggestedQuestions.map(({ text: question, icon: Icon, tone }) => (
              <button key={question} type="button" disabled={busy} onClick={() => {
                setText(question)
                questionInput.current?.focus()
              }}>
                <span className={`b-assistant-suggestion-icon tone-${tone}`}><Icon size={17} aria-hidden="true" /></span>
                {question}<ArrowRight className="b-assistant-suggestion-arrow" size={14} aria-hidden="true" />
              </button>
            ))}
          </div>
        </section>
      )}
      <div className="b-assistant-history" aria-live="polite" aria-busy={busy}>
        {history.map((h, i) => (
          <section className="b-assistant-turn" key={i}>
            <strong className="b-assistant-question">{h.text}</strong>
            <div className="b-assistant-response">
              <span className="b-assistant-response-label"><Sparkles size={14} aria-hidden="true" /> 校园助手</span>
              <p className="b-assistant-answer">{h.reply.answer}</p>
              {h.reply.action === 'guidance' && (
                <small className="b-assistant-basis">
                  依据 {h.reply.policyVersion || '系统内置校园流程'}
                  {h.reply.engine === 'deepseek+rules' && ' · DeepSeek 辅助理解'}
                </small>
              )}
              {h.reply.source && (
                <details className="b-assistant-basis">
                  <summary><BookOpen size={14} aria-hidden="true" /> 查看依据 · {h.reply.source.title}</summary>
                  <div>{h.reply.source.department} · v{h.reply.source.version}</div>
                  <div>{h.reply.source.source}</div>
                  {h.reply.source.excerpt && <div><strong>审核条目所附文件原文</strong><p>{h.reply.source.excerpt}</p></div>}
                  <div>有效至 {h.reply.source.validUntil}</div>
                </details>
              )}
            </div>
          </section>
        ))}
      </div>
      {nextAction && (
        <div className="b-assistant-next">
          <strong><ArrowRight size={16} aria-hidden="true" /> 下一步</strong>
          <button className="primary-button" disabled={busy} onClick={() => navigate(safeStudentPath(nextAction.path))}>{nextAction.label}</button>
        </div>
      )}
      {canHandoff && (
        <section className="b-assistant-next b-assistant-handoff" aria-label="转人工">
          <div>
            <strong><HeartHandshake size={17} aria-hidden="true" /> {reply.action === 'urgent_handoff' ? '紧急人工支持' : '转给辅导员'}</strong>
            <details>
              <summary>预览提交内容</summary>
              <p className="b-assistant-answer">{reply.summary}</p>
            </details>
          </div>
          <button
            className="secondary-button"
            disabled={busy}
            onClick={async () => {
              setBusy(true)
              setError('')
              try {
                const data = await api.createTicket({
                  description: reply.summary,
                  category: '其他',
                  location: '待补充',
                  urgency: reply.action === 'urgent_handoff' ? 'urgent' : 'normal',
                  useLlm: false,
                })
                navigate('/student/tickets/' + data.ticket.id)
              } catch (e: any) {
                setError(e.message)
              } finally {
                setBusy(false)
              }
            }}
          >
            确认将摘要提交辅导员
          </button>
        </section>
      )}
      {error && <p className="b-assistant-error" role="alert">{error}</p>}
      <form
        className="b-assistant-composer"
        onSubmit={(e) => {
          e.preventDefault()
          void send()
        }}
      >
        <label htmlFor="student-consultation">{history.length ? '继续追问' : '说说你想问什么'}</label>
        <textarea
          id="student-consultation"
          ref={questionInput}
          aria-label="咨询内容"
          placeholder={history.length ? '补充情况，或问问下一步怎么办…' : '比如：我想预约辅导员，在哪里选时间？'}
          required
          readOnly={busy}
          minLength={2}
          maxLength={2000}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <div className="b-assistant-composer-actions">
          <small>{text.length} / 2000</small>
          <button className="primary-button" disabled={busy || history.length >= 6}>
            <Send size={15} aria-hidden="true" /> {busy ? '处理中…' : '发送'}
          </button>
        </div>
      </form>
      <p className="b-assistant-privacy"><Shield size={15} aria-hidden="true" />咨询可能使用在线模型，请勿填写姓名、学号或联系方式。</p>
      {history.length === 6 && <p role="status">本轮已达 6 条咨询，可以新建对话。</p>}
      <button
        className="text-button"
        disabled={busy}
        onClick={() => {
          setReply(null)
          setHistory([])
          setText('')
          setError('')
        }}
      >
        <Plus size={16} aria-hidden="true" /> 新建对话
      </button>
    </div>
  )
}
