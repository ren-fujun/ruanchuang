import { createRequestId } from '../../lib/requestId'
import { focusLabels, styleLabels, type Area, type DraftStyle, type Playbook } from './PersonalProfile'
import './work-tools.css'
import { useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Sparkles, Copy, BookOpen } from 'lucide-react'
import { request } from '../../lib/api'
import './workspace-assistant.css'

type Mode = 'reply' | 'summary' | 'steps'
type Memory = { ticketId:string; at:string; facet:string; steps:string[]; conditions:string; outcome:string; exceptions:string }
type Result = { sessionId?:string; sessionReset?:boolean; workItems?:WorkItem[]; calendarItems?:WorkItem[]; personalization?:{style:DraftStyle;focus:Area;playbook?:Playbook}|null; mode:Mode; text:string; notes:string[]; engine:string; composition?:{provider?:string}; traceId:string; claims:{text:string;support:{citationId:string;quote:string}[]}[]; memory:{enabled:boolean;level:string;items:Memory[]};facts:{known:string[];missing:string[]} }
type WorkItem = { id: string; label: string; title?: string; reason: string; href: string; scheduleHref?: string }
const modes: [Mode,string][] = [['reply','起草回复'],['summary','帮我整理'],['steps','梳理处理步骤']]
export function WorkspaceAssistant(){
 const [text,setText]=useState(''),[mode,setMode]=useState<Mode>('reply'),[result,setResult]=useState<Result|null>(null),[draft,setDraft]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('')
 const sessionId=useRef<string|undefined>(undefined)
 const locked=useRef(false), editor=useRef<HTMLTextAreaElement>(null)
 async function generate(override?:string){const current=override||text;if(locked.current)return;if(current.trim().length<2){setError('请先输入需要整理的问题。');return}if(draft&&!window.confirm('重新生成将替换当前草稿，是否继续？'))return;locked.current=true;setBusy(true);if(override)setText(override);setError('');setNotice('');try{const item=await request<Result>('/counselor/assistant',{method:'POST',body:JSON.stringify({text:current,mode,purpose:'work-draft',sessionId:sessionId.current})});sessionId.current=item.sessionId;setResult(item);setDraft(item.text);if(item.sessionReset)setNotice("会话已过期，已按本次输入重新整理。")}catch(e){setError(e instanceof Error?e.message:'生成失败，请重试，输入和草稿已保留。')}finally{locked.current=false;setBusy(false)}}
 async function clearSession(){if(locked.current)return;if((text||draft)&&!window.confirm('清空本次输入和草稿？'))return;locked.current=true;setBusy(true);try{if(sessionId.current)await request('/counselor/assistant/session/reset',{method:'POST',body:JSON.stringify({sessionId:sessionId.current})});sessionId.current=undefined;setText('');setDraft('');setResult(null);setNotice('');setError('')}catch{setError('会话清空失败，输入和草稿已保留。')}finally{locked.current=false;setBusy(false)}}
 function feedback(action:'copy'|'ignore'){if(result&&['model','model-selection','source-fallback'].includes(result.engine))void request('/counselor/assistant/feedback',{method:'POST',body:JSON.stringify({eventId:createRequestId(),traceId:result.traceId,action,modified:draft!==result.text,originalLength:result.text.length,editedLength:draft.length})}).catch(()=>{})}
 async function copy(){feedback('copy');try{await navigator.clipboard.writeText(draft);setNotice('已复制，请核对后自行发送。')}catch{editor.current?.focus();editor.current?.select();setNotice('请复制已选中的草稿。')}}
 return <section className="workspace-ai" aria-labelledby="workspace-ai-title">
  <div className="workspace-ai-heading"><div><h2 id="workspace-ai-title"><Sparkles size={23} aria-hidden="true"/>辅导员 AI 助手</h2></div><div className="workspace-ai-result-actions"><button type="button" disabled={busy} onClick={()=>void generate("请整理我的待办，列出需要我处理的事项。")}>生成今日简报</button></div></div>
  <label className="workspace-ai-input-label" htmlFor="workspace-ai-input">这次需要处理什么？</label>
  <textarea id="workspace-ai-input" value={text} maxLength={6000} rows={4} onChange={e=>{setText(e.target.value);setNotice('')}} placeholder="输入学生的问题或需要处理的事项…"/>
  <div className="workspace-ai-input-footer"><div className="workspace-ai-modes" role="group" aria-label="助手操作">{modes.map(([key,label])=><button type="button" key={key} aria-pressed={mode===key} onClick={()=>setMode(key)} disabled={busy}>{label}</button>)}</div></div>
  <div className="workspace-ai-toolbar"><button type="button" className="primary-button" disabled={busy||text.trim().length<2} onClick={()=>void generate()}><Sparkles size={16}/>{busy?'生成中…':'生成'}</button><button type="button" disabled={busy||(!text&&!draft)} onClick={()=>void clearSession()}>清空</button></div>
  {error&&<p role="alert" className="workspace-ai-error">{error}</p>}{notice&&<p role="status" className="workspace-ai-notice">{notice}</p>}
  {draft&&<div className="workspace-ai-result"><div className="workspace-ai-result-heading"><h3>{result?.mode==='summary'?'整理结果':'生成结果'}</h3><div className="workspace-ai-result-actions"><button type="button" disabled={busy} onClick={()=>{feedback("ignore");setResult(null);setDraft("");setNotice("已丢弃本次草稿。")}}>这份不适用</button><button type="button" onClick={()=>void copy()}><Copy size={16}/>复制</button></div></div>{result&&!['model','worklist','model-selection'].includes(result.engine)&&<p className="workspace-ai-notice">{result.engine==='safety-fallback'?'优先人工核实安全情况':result.engine==='model-selection'?'本次使用模板与选句整理，请核对后使用。':'本次使用规则整理，请核对后使用。'}</p>}<textarea ref={editor} aria-label="可编辑助手草稿" value={draft} rows={8} onChange={e=>setDraft(e.target.value)}/><p className="workspace-ai-note">{result?.engine==='model'&&result.composition?.provider==='cloud'?'云端生成 · 请核对后使用':'请核对后使用'}</p>
  {result?.workItems?.length?<ul className="workspace-ai-worklist">{result.workItems.map(item=><li key={item.id+item.label}><Link to={item.href}>{item.label} · {item.title || item.id}</Link><span>{item.reason}</span>{item.scheduleHref && <Link to={item.scheduleHref}>安排跟进</Link>}</li>)}</ul>:null}
  {result?.calendarItems?.length ? <section aria-label="今日日程"><h4>今日日程</h4><ul className="workspace-ai-worklist">
   {result.calendarItems.map(item => <li key={item.id}><Link to={item.href}>{item.title || item.label}</Link><span>{item.reason} · {item.label}</span></li>)}
  </ul></section> : null}
  {result?.personalization && <div className="work-tools-panel">
   <strong>我的记忆 · {focusLabels[result.personalization.focus]}</strong>
   <p className="work-tools-muted">偏好 {styleLabels[result.personalization.style]} <Link className="work-tools-link" to="/counselor/assistant/memory">编辑记忆</Link></p>
   {result.personalization.playbook && <><p>{result.personalization.playbook.text}</p><button type="button"
    onClick={() => setDraft(value => value + '\n\n' + result.personalization?.playbook?.text)}>加入草稿</button></>}
  </div>}
  {result&&result.facts.known.length>0&&<details><summary>本次已知信息</summary><ul>{result.facts.known.map(x=><li key={x}>{x}</li>)}</ul></details>}
  {result?.claims.length? <details><summary><BookOpen size={15}/>核对政策引用</summary>{result.claims.map((claim,i)=><div key={i}><strong>[{i+1}] {claim.text}</strong>{claim.support.map((s,j)=><blockquote key={j}>{s.quote}<small>资料编号：{s.citationId}</small></blockquote>)}</div>)}</details>:null}
  </div>}
 </section>
}


export function CounselorAssistantPage() {
 return <main className="page work-tools">
  <header className="work-tools-header"><div><span className="work-tools-icon"><Sparkles aria-hidden="true" /></span><h1>个人 AI 助手</h1></div></header>
  <nav className="work-tools-shortcuts" aria-label="常用辅导工具">
   <Link className="work-tools-link" to="/counselor/assistant/memory">个人记忆</Link>
   <Link className="work-tools-link" to="/counselor/memories">已办结处理经验</Link>
   <Link className="work-tools-link" to="/counselor/notice-faq">通知答疑</Link>
   <Link className="work-tools-link" to="/counselor/policy-search">查政策原文</Link>
   <Link className="work-tools-link" to="/counselor/calendar">查看日程</Link>
  </nav>
  <WorkspaceAssistant />
 </main>
}
