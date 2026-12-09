import {ConsultationAnswer} from './ConsultationAnswer'
import {OriginalFiles} from './OriginalFiles'
import { type DownloadableKnowledgeFile } from './ConsultationFiles'
import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ArrowRight, CalendarDays, ClipboardList, Droplets, HeartHandshake, MessageCircle, Plus, Send, Shield, Sparkles } from 'lucide-react'
import './assistant.css'
import { useApi } from '../../lib/useApi'
import type { Preferences } from '../../pages/counselor/PersonalProfile'
import { api, request } from '../../lib/api'
import { safeStudentPath } from './safe-student-path.mjs'

type KnowledgeBase = {available:boolean;testOnly:boolean;documents:number;chunks:number;pendingDocuments:number}
type ConsultationReply = {
  personalNote?: string
  knowledgeBase?: KnowledgeBase
  sessionId: string
  studentSummary?: string
  citations?: {id:string;title:string;excerpt:string;source:string;clauseId?:string;clauseNo?:string;reviewed?:boolean}[]
  downloadableFiles?: DownloadableKnowledgeFile[]
  claims?: {text:string;support:{citationId:string;quote:string}[]}[]
  clarification?: string | null
  conversationId?: string
  summary: string
  action: 'guidance' | 'answer' | 'handoff' | 'urgent_handoff' | 'clarify'
  answer: string
  engine?: string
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
  { area: 'repair', text: '宿舍漏水怎么办？', icon: Droplets, tone: 'blue' },
  { area: 'academic', text: '国家奖学金有哪些申请条件？', icon: ClipboardList, tone: 'lilac' },
  { area: 'appointment', text: '怎么预约辅导员？', icon: CalendarDays, tone: 'green' },
]

export function CampusAssistant() {
  const [text, setText] = useState(''),
    [reply, setReply] = useState<ConsultationReply | null>(null),
    [history, setHistory] = useState<{ text: string; reply: ConsultationReply }[]>([]),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  const [restored,setRestored]=useState(false)
  const [knowledge, setKnowledge] = useState<KnowledgeBase | null>(null)
  useEffect(()=>{let active=true;request<KnowledgeBase>('/ai/consult/knowledge').then(data=>{if(active)setKnowledge(data)}).catch(()=>{});return()=>{active=false}},[])
  const generation = useRef(0)
  useEffect(() => {
    if(new URLSearchParams(window.location.search).get('new')==='1'){sessionStorage.removeItem('student-consultation-session');return}
    const id=sessionStorage.getItem('student-consultation-session'); if(!id)return
    let active=true;setBusy(true)
    request<{turns:{text:string;result:ConsultationReply}[]}>(`/ai/consult/${encodeURIComponent(id)}`).then(session=>{if(!active)return;const turns=session.turns.map(t=>({text:t.text,reply:{...t.result,summary:t.result.studentSummary || t.text}}));setHistory(turns);setReply(turns.at(-1)?.reply || null);setRestored(turns.length>0)}).catch(()=>{if(active)sessionStorage.removeItem('student-consultation-session')}).finally(()=>{if(active)setBusy(false)})
    return()=>{active=false}
  },[])
  const questionInput = useRef<HTMLTextAreaElement>(null)
  const navigate = useNavigate()
  const { data: preferences } = useApi<Preferences>('/ai/personal-profile')
  const suggestions = preferences?.enabled ? [...suggestedQuestions].sort((a, b) =>
    Number(b.area === preferences.focus) - Number(a.area === preferences.focus)) : suggestedQuestions
  const nextAction = reply?.next
  const canHandoff = reply && ['handoff', 'urgent_handoff', 'clarify'].includes(reply.action)
  const send = async (question=text) => {
    if(busy || !question.trim() || history.length>=12)return
    setBusy(true)
    setError('')
    try {
      const gen=++generation.current
      const result = await request<ConsultationReply>('/ai/consult', {
        method: 'POST',
        body: JSON.stringify({ text:question, sessionId: reply?.sessionId }),
      })
      if(gen!==generation.current)return
      const data={...result,summary:result.studentSummary || question}
      sessionStorage.setItem('student-consultation-session',data.sessionId)
      setReply(data)
      if(data.knowledgeBase)setKnowledge(data.knowledgeBase)
      setHistory(turns => [...turns, { text:question, reply: data }]);setRestored(false)
      setText('')
    } catch (e: any) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="page b-assistant">
      <header className="student-service-header b-consult-page-header"><Link className="student-service-home" to="/student/home">返回首页</Link></header>
      <header className="b-assistant-intro">
        <span className="b-assistant-intro-icon"><MessageCircle size={25} aria-hidden="true" /><Sparkles size={14} aria-hidden="true" /></span>
        <img className="student-assistant-art" src="/student-campus/study.webp" alt="" />
        <h1>AI 咨询与追问</h1><Link className="text-button" to="/student/assistant/knowledge">查询学校资料与出处</Link><Link className="text-button" to="/student/assistant/memory">个人记忆</Link>
        <p>从宿舍报修到请假，先问问怎么处理。需要老师协助时，可核对摘要后转交。</p>
        <div className="b-assistant-capabilities"><span><ClipboardList size={15} aria-hidden="true"/>资料解读</span><span><CalendarDays size={15} aria-hidden="true"/>办事指引</span></div>
      </header>
      {restored && <aside className="b-history-notice" role="status"><p>当前是已保存的历史回答，不会随系统更新自动改写。</p><button type="button" className="secondary-button" disabled={busy || history.length>=12} onClick={()=>void send(history.at(-1)?.text || '')}>重新回答上一条</button></aside>}
      {knowledge?.available&&knowledge.testOnly&&<aside className="b-history-notice" role="status">测试资料库已接入 {knowledge.documents} 篇资料，其中 {knowledge.pendingDocuments} 篇尚未审核。回答可用于测试核对，办理前请确认适用版本。</aside>}
      {reply?.personalNote && <aside className="b-history-notice"><strong>我的备忘</strong><p>{reply.personalNote}</p></aside>}
      {history.length === 0 && (
        <section className="b-assistant-suggestions" aria-label="常见问题">
          <h2>试着这样问</h2>
          <div>
            {suggestions.map(({ text: question, icon: Icon, tone }) => (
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
              <ConsultationAnswer text={h.reply.answer}/>
              {h.reply.clarification && !h.reply.answer.includes(h.reply.clarification) && <p>{h.reply.clarification}</p>}
              {h.reply.engine==='source-excerpts' && <small>以上原文供核对，具体以最新通知为准。</small>}
              <OriginalFiles answer={h.reply.answer} citations={h.reply.citations} files={h.reply.downloadableFiles}/>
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
          placeholder={history.length ? '补充情况，或问问下一步怎么办…' : '输入你的问题，或选择上方常见问题。'}
          required
          readOnly={busy}
          minLength={2}
          maxLength={2000}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <div className="b-assistant-composer-actions">

          <button className="primary-button" disabled={busy || history.length >= 12}>
            <Send size={15} aria-hidden="true" /> {busy ? '处理中…' : '发送'}
          </button>
        </div>
      </form>
      <p className="b-assistant-privacy"><Shield size={15} aria-hidden="true" />咨询可能使用在线模型，请勿填写姓名、学号或联系方式。</p>
      {history.length >= 12 && <p role="status">本轮已达 12 条咨询，可以新建对话。</p>}
      <button
        className="b-new-conversation"
        disabled={busy}
        onClick={() => {
          setRestored(false)
          generation.current++
          sessionStorage.removeItem('student-consultation-session')
          setReply(null)
          setHistory([])
          setText('')
          setError('')
        }}
      >
        <Plus size={21} aria-hidden="true" /> 新建对话
      </button>
    </div>
  )
}

