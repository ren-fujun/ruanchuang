import {useState} from 'react'
import {FileText,ArrowUpRight} from 'lucide-react'
import {downloadKnowledgeFile} from '../../lib/api'
import {ConsultationFiles,type DownloadableKnowledgeFile} from './ConsultationFiles'
export function OriginalFiles({citations=[],files=[],answer=''}:{answer?:string;citations?:{source:string;title:string;clauseId?:string;clauseNo?:string;excerpt?:string;reviewed?:boolean}[];files?:DownloadableKnowledgeFile[]}) {
 const sources=citations.filter((c,i,all)=>/^https:\/\//.test(c.source) && all.findIndex(x=>x.source===c.source)===i)
 const [open,setOpen]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('')
 if(!sources.length&&!files.length)return null
 const icon=<><FileText size={18} aria-hidden="true"/>查看原文件<ArrowUpRight size={17} aria-hidden="true"/></>
 const download=async()=>{setBusy(true);setError('');try{await downloadKnowledgeFile(files[0].id,files[0].fileName)}catch(e){setError(e instanceof Error?e.message:'文件暂不可用，请重试')}finally{setBusy(false)}}
 return <footer className="b-original-footer">
 {files.length===1?<><small>{files[0].title} · {files[0].academicYear}</small>{!answer.includes(files[0].notice) && <p className="b-original-notice">{files[0].notice}</p>}<button type="button" className="b-original-action" disabled={busy} onClick={()=>void download()}>{busy?'正在下载…':icon}</button></>:!files.length&&sources.length===1?<a className="b-original-action" href={sources[0].source} target="_blank" rel="noreferrer">{icon}</a>:<><button type="button" className="b-original-action" aria-expanded={open} onClick={()=>setOpen(!open)}>{icon}</button>{open&&<div className="b-original-options"><ConsultationFiles files={files}/>{sources.map(c=><a key={c.source} href={c.source} target="_blank" rel="noreferrer">{c.title}<ArrowUpRight size={14}/></a>)}</div>}</>}
 {!!citations.length&&<details className="b-citation-details"><summary>核对回答依据（{citations.length}条）</summary>{citations.map((c,i)=><section key={c.clauseId || i}><strong>[{i+1}] {c.title}{c.clauseNo ? ' · '+c.clauseNo : ''}</strong>{c.reviewed===false&&<p>此资料尚未审核，仅供测试核对。</p>}{c.excerpt&&<blockquote>{c.excerpt}</blockquote>}{/^https:\/\//.test(c.source)&&<a href={c.source} target="_blank" rel="noreferrer">查看官方原文</a>}</section>)}</details>}
 {error&&<p role="alert" className="b-assistant-error">{error}</p>}
 </footer>
}
