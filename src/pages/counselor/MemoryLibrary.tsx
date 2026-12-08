import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { request } from '../../lib/api'
import './memory-library.css'
type Ref={kind:string;id:string}
type Excerpt={text:string;ref?:Ref;kind?:string}
type Card={ticketId:string;facet:string|null;at:string;status:string;hidden:boolean;referenceReason?:string;policyClaims?:{id:string;text:string;active:boolean;policyRefs:string[]}[];method?:string;needsReconciliation?:boolean;conflicts?:{student:Excerpt;teacher:Excerpt;reason:string}[];finalQuestion?:Excerpt;context?:Excerpt[];background?:Excerpt[];supplements?:Excerpt[];replies?:Excerpt[];actions:string[];replyPoints?:Excerpt[];timeline?:Excerpt[];outcome:string}
type Page={enabled:boolean;total:number;items:Card[];topics?:string[]}
const pageSize=20
export function MemoryLibrary(){
 const [data,setData]=useState<Page>({enabled:true,total:0,items:[]}),[loading,setLoading]=useState(true),[error,setError]=useState(''),[busy,setBusy]=useState(''),[query,setQuery]=useState(''),[search,setSearch]=useState(''),[topic,setTopic]=useState(''),[issues,setIssues]=useState(false),[showHidden,setShowHidden]=useState(false),[page,setPage]=useState(0),[refresh,setRefresh]=useState(0),[notice,setNotice]=useState('')
 const [sources,setSources]=useState<{ticketId:string;items:{ref:Ref;text:string}[]}|null>(null)
 const sourceRequest=useRef(0),requestVersion=useRef(0)
 const sourceClose=useRef<HTMLButtonElement>(null),sourceTrigger=useRef<HTMLElement|null>(null)
 useEffect(()=>{if(!sources)return;sourceClose.current?.focus();const close=(event:KeyboardEvent)=>{if(event.key==='Escape'){sourceRequest.current++;setSources(null);sourceTrigger.current?.focus()}};document.addEventListener('keydown',close);return()=>document.removeEventListener('keydown',close)},[sources])
 useEffect(()=>{const timer=setTimeout(()=>{setSearch(query);setPage(0)},250);return ()=>clearTimeout(timer)},[query])
 useEffect(()=>{
  const version=++requestVersion.current,started=Date.now();let cancelled=false,timer:ReturnType<typeof setTimeout>|undefined
  sourceRequest.current++;setSources(null);setLoading(true);setNotice('')
  async function load(){try{
   const params=new URLSearchParams({limit:String(pageSize),offset:String(page*pageSize),q:search,showHidden:String(showHidden),issues:String(issues)});if(topic)params.set('topic',topic)
   const result=await request<Page>('/counselor/consult-memory/cards?'+params)
   if(cancelled||version!==requestVersion.current)return
   if(page>0&&page*pageSize>=result.total){setPage(Math.max(0,Math.ceil(result.total/pageSize)-1));return}
   setData(result);setError('');setLoading(false)
   if(result.enabled&&result.items.some(c=>c.status==='pending')){
    if(Date.now()-started<60000)timer=setTimeout(()=>void load(),1000)
    else setNotice('整理尚未完成，可稍后刷新。')
   }
  }catch(e){if(cancelled||version!==requestVersion.current)return;setLoading(false);setError(e instanceof Error?e.message:'加载失败')}}
  void load();return()=>{cancelled=true;clearTimeout(timer);sourceRequest.current++}
 },[page,search,topic,issues,showHidden,refresh])
 const reload=()=>setRefresh(n=>n+1)
 async function action(id:string,kind:'hide'|'restore'|'rebuild'){
  setBusy(id);sourceRequest.current++;setSources(null)
  try{await request('/tickets/'+encodeURIComponent(id)+'/consult-memory/'+kind,{method:'POST',body:JSON.stringify(kind==='rebuild'?{}:{sourceId:id})});reload()}catch(e){setError(e instanceof Error?e.message:'操作失败')}finally{setBusy('')}
 }
 async function toggle(){setBusy('settings');sourceRequest.current++;setSources(null);try{await request('/counselor/assistant/memory',{method:'PATCH',body:JSON.stringify({enabled:!data.enabled})});reload()}catch(e){setError(e instanceof Error?e.message:'设置失败')}finally{setBusy('')}}
 async function viewSources(id:string){sourceTrigger.current=document.activeElement as HTMLElement;const version=++sourceRequest.current;try{const r=await request<{sources:{ref:Ref;text:string}[]}>('/counselor/consult-memory/cards/'+encodeURIComponent(id));if(version===sourceRequest.current)setSources({ticketId:id,items:r.sources||[]})}catch(e){if(version===sourceRequest.current)setError(e instanceof Error?e.message:'来源不可用')}}
 const label=(c:Card)=>c.hidden?'已隐藏':c.status==='historical'?'历史参考，不自动使用':c.status==='stale'||c.status==='inactive'?'已失效':c.needsReconciliation?'待核实，仅供查看':c.status==='pending'?'正在整理':c.status==='failed'?'整理失败':c.status!=='ready'?'资料不足':c.method==='model'?'AI 整理':c.method==='rules'?'规则整理':'可参考'
 return <div className="page memory-library">
  <header><div><Link to="/counselor/home">← 返回工作台</Link><h1>处理记忆</h1><p>整理本人已处理咨询，供后续参考。</p></div><label><input type="checkbox" checked={data.enabled} disabled={!!busy} onChange={()=>void toggle()}/> 开启处理记忆</label></header>
  <div className="memory-library-bar">
   <input aria-label="搜索处理记忆" placeholder="搜索问题或处理方法…" value={query} onChange={e=>setQuery(e.target.value)}/>
   <select aria-label="事项" value={topic} onChange={e=>{setTopic(e.target.value);setPage(0)}}><option value="">全部事项</option>{(data.topics||[]).map(x=><option key={x} value={x}>{x}</option>)}</select>
   <label><input type="checkbox" checked={issues} onChange={e=>{setIssues(e.target.checked);setPage(0)}}/> 回退与待处理</label>
   <button onClick={reload}>刷新</button><span>共 {data.total} 条</span>
   <label><input type="checkbox" checked={showHidden} onChange={e=>{setShowHidden(e.target.checked);setPage(0)}}/> 显示已隐藏</label>
  </div>
  {error&&<p role="alert">{error} <button onClick={reload}>重试</button></p>}{notice&&<p role="status">{notice}</p>}
  {loading?<p role="status" className="memory-library-empty">正在加载处理记忆…</p>:error?null:!data.items.length?<div role="status" className="memory-library-empty">{search||topic||issues?'暂无符合筛选条件的记忆。':!data.enabled?'处理记忆已关闭。开启后可查看可用的历史参考。':'暂无处理记忆。标记咨询已解决后，系统会自动整理。'}</div>:<div className="memory-library-grid">{data.items.map(c=><article className="memory-experience-card" key={c.ticketId}>
   <div className="memory-library-card-head"><strong>{c.finalQuestion?.text||c.facet||'咨询记录'}</strong><span>{label(c)}</span></div>
   <div className="memory-card-preview">{c.actions?.slice(0,2).map((text,i)=><p key={i}>{text}</p>)}</div><small>诉求 {c.ticketId} · {c.at?new Date(c.at).toLocaleDateString('zh-CN'):''}</small>
   <details><summary>查看整理内容</summary><p>{c.outcome}</p>
    {c.needsReconciliation&&<div className="memory-conflict"><b>存在未核实差异，仅供查看</b><p>本条记忆不参与自动回复参考。</p>{c.conflicts?.map((x,i)=><div key={i}><p>学生陈述：{x.student.text}</p><p>老师记录：{x.teacher.text}</p><small>{x.reason}</small></div>)}</div>}
    {c.finalQuestion?.text&&<><b>当前问题</b><p>{c.finalQuestion.text}</p></>}
    {!!(c.context||c.background||c.supplements)?.length&&<><b>背景与补充（陈述）</b><ul>{(c.context||c.background||c.supplements)?.map((x,i)=><li key={i}>{x.text}</li>)}</ul></>}
    {!!c.replies?.length&&<><b>答复记录</b><ul>{c.replies.map((x,i)=><li key={i}>{x.kind==='resolution-result'?'处置结果：':x.kind==='sent-reply'?'已发送回复：':''}{x.text}</li>)}</ul></>}
    {c.method==='rules'&&<p>规则摘录，请核对来源。</p>}
    {!!c.actions?.length&&<><b>答复中提及的处理建议</b><ul>{c.actions.map((x,i)=><li key={i}>{x}</li>)}</ul></>}
    {!!c.timeline?.length&&<><b>有记录的操作</b><ul>{c.timeline.map((x,i)=><li key={i}>{x.text}</li>)}</ul></>}
    {!!c.policyClaims?.length&&<><b>历史政策引用</b><ul>{c.policyClaims.map(x=><li key={x.id}><strong>{x.active?'来源仍有效，适用性需核对':'来源已变化，仅供追溯'}</strong><p>{x.text}</p></li>)}</ul></>}
    {c.referenceReason&&<p>参考状态：{({ 'source-expired':'原处理已达到180天', 'policy-mapping-missing':'旧记忆缺少政策依赖信息', 'policy-mapping-unverified':'政策依赖尚未核实', 'source-time-invalid':'原处理时间待核实', 'unverified-conflict':'存在未核实差异', 'policy-version-unknown':'政策版本待核实', 'policy-claims-retired':'部分历史政策结论已停用', 'not-ready':'尚未完成整理' } as Record<string,string>)[c.referenceReason]||'需重新核对依赖与适用性'}</p>}<p>历史做法仅供参考，请重新核对当期要求。</p>
   </details>
   <div className="memory-library-actions"><button disabled={!data.enabled||c.hidden||c.status==='inactive'||c.status==='stale'} onClick={()=>void viewSources(c.ticketId)}>核对原文</button><Link to={'/counselor/tickets/'+encodeURIComponent(c.ticketId)}>查看来源</Link>{c.hidden&&<button disabled={!!busy} onClick={()=>void action(c.ticketId,'restore')}>恢复</button>}</div>
   {sources?.ticketId===c.ticketId&&<section className="memory-source-popover" role="dialog" aria-label="来源原文"><div className="memory-source-heading"><h3>原文核对</h3><button ref={sourceClose} type="button" aria-label="关闭原文" onClick={()=>{sourceRequest.current++;setSources(null)}}>×</button></div><small>已隐藏身份信息</small>{sources.items.map(x=><blockquote key={x.ref.kind+x.ref.id}><small>{x.ref.kind==='timeline'?'处理记录':x.ref.kind==='message'?'已发送消息':'诉求原文'}</small><p>{x.text}</p></blockquote>)}{!sources.items.length&&<p>旧记录未保存逐句来源，请查看原诉求。</p>}<button onClick={()=>{sourceRequest.current++;setSources(null)}}>收起</button></section>}
  </article>)}</div>}
  {data.total>pageSize&&<nav className="memory-pagination" aria-label="记忆列表分页"><button disabled={page===0||loading} onClick={()=>setPage(n=>n-1)}>上一页</button><span>第 {page+1} / {Math.max(1,Math.ceil(data.total/pageSize))} 页</span><button disabled={(page+1)*pageSize>=data.total||loading} onClick={()=>setPage(n=>n+1)}>下一页</button></nav>}
 </div>
}
