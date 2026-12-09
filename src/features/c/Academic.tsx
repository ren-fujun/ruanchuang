import { createRequestId } from '../../lib/requestId'
import {useState} from 'react';
import './staff-records.css';
import { LearningAgenda, StudentAcademicProgress } from "./StudentLearning";
import { ArrowLeft, BookOpen, CalendarDays, Clock3, MapPin, TrendingUp } from "lucide-react";
import "./academic-student.css";
import { StudentSchedule } from "./StudentSchedule";
import { Link, useSearchParams } from "react-router-dom";
import { Panel, LoadState, statusLabel, useCData } from "./ui";
import type { AcademicCase } from "./api";
import type { PortalRole } from "./config";
import { AcademicCollaboration } from "../b/Collaboration";
import { request } from "../../lib/api";
import { useAuth } from "../../context/AuthContext";

function StaffAcademic({ role }: { role: PortalRole }) {
  const { user } = useAuth();
  const [params] = useSearchParams();
  const [history,setHistory]=useState(false);
  const caseId = role === "counselor" ? params.get("case") : null;
  const resource = useCData<{ items: AcademicCase[] }>(
    role === "counselor" ? "/b/cases" : "/academic/cases/mine",
  );
  const all=resource.data?.items ?? [];
  const archived=(c:AcademicCase)=>Boolean(c.examCycle?.archived||c.status==='completed');
  const needsContact=(c:AcademicCase)=>!archived(c)&&(c.examCycle?.needsContact??([...c.records].reverse().find(r=>['contact_note','contact_attempt'].includes(r.type))?.type!=='contact_note'));
  const items=all.filter(c=>caseId?c.id===caseId:archived(c)===history).sort((a,b)=>Number(needsContact(b))-Number(needsContact(a)));
  return (
    <div className="c-page">
      <h1>学业跟进</h1>
      {!caseId&&<div className="academic-cycle-tabs" role="group" aria-label="学业记录范围"><button aria-pressed={!history} onClick={()=>setHistory(false)}>当前跟进（{all.filter(c=>!archived(c)).length}）</button><button aria-pressed={history} onClick={()=>setHistory(true)}>历史记录（{all.filter(archived).length}）</button></div>}
      {role === "student" && <Link className="student-progress-back" to="/student/progress">← 返回进度总览</Link>}
      {role === "counselor" && caseId && <Link className="c-outline" to="/counselor/academic">查看全部学业事项</Link>}

      {role === "student" && resource.error.includes("尚未接入") ? <Panel title="学业跟进记录暂未开放"><p>这里用于查看与你相关的课程、学业跟进状态和教务结果。目前学生端的记录展示尚未开放，暂时无法查看。</p><p>需要确认学业事项时，请联系辅导员。</p></Panel> : <LoadState resource={resource}>
        {items.length ? (
          items.map((c) => (
            <Panel key={c.id} title={c.course}>
              <div className="academic-cycle-heading">{c.examCycle&&<span>{c.examCycle.term} · {c.examCycle.phase==='makeup'?'补考结果':'期末结果'}</span>}{needsContact(c)&&<strong className="academic-cycle-alert"><i/>待联系</strong>}</div>
              <div className="staff-academic-summary">
                <div><span>学生</span><strong>{c.studentName}</strong></div>
                <div><span>跟进状态</span><strong>{archived(c)?"已归档":needsContact(c)?"待联系":"已联系"}</strong></div>
                <div><span>教务结果</span><strong>{c.examCycle?.phase==="final"?"期末未通过":c.result ? c.result.value === "passed" ? (c.examCycle?"补考通过":"通过") : (c.examCycle?"补考未通过":"未通过，继续跟进") : "等待回写"}</strong></div>
              </div>
              {role==='counselor'&&<p className="staff-academic-next">{c.examCycle?(archived(c)?'补考已通过，历次联系记录已保留':needsContact(c)?(c.examCycle.phase==='makeup'?'补考仍未通过，请再次联系学生':'期末未通过，请联系并记录关键内容'):(c.examCycle.phase==='final'?'本轮已联系，等待补考结果':'本轮已联系，继续关注后续教务结果')):[...c.records].reverse().find(r=>['contact_note','contact_attempt'].includes(r.type))?.type==='contact_note'?'已有联系记录':'尚需联系学生'}</p>}
              {role === "student" && c.status !== "completed" && <Link className="c-outline" to={'/student/appointments?topic=' + encodeURIComponent('学业面谈：' + c.course)}>申请学业约谈</Link>}
              {c.records.length>0&&<details className="staff-academic-records"><summary>联系与关键记录（{c.records.length}）</summary>{[...c.records].reverse().map((r,i)=><div className="staff-academic-record" key={r.id||i}><div><strong>{r.type==='official_result'?'教务结果更新':r.type==='exam_final'?'期末未通过':r.type==='contact_note'?'已联系学生':r.type==='contact_attempt'?'暂未联系上':statusLabel(r.type)}</strong><time>{new Date(r.at).toLocaleString('zh-CN')}</time></div><p>{r.text||r.summary}</p></div>)}</details>}

              {role==='counselor'&&<ContactNote item={c} refresh={resource.reload}/>}

            </Panel>
          ))
        ) : (
          <div className="staff-academic-empty"><BookOpen size={32} aria-hidden="true"/><h2>{caseId?"未找到学业事项":"暂无学业跟进任务"}</h2><p>{history?"通过后的学业事项和历次记录将在这里保留":"期末或补考未通过的事项将在这里提醒"}</p><div><span>待联系</span><span>面谈跟进</span><span>结果确认</span></div><i/><i/><i/></div>
        )}
      </LoadState>}
    </div>
  );
}

function StudentAcademic() {
 return <div className="c-page student-academic"><header className="sa-header"><div><h1><BookOpen size={28} aria-hidden="true"/>我的学业</h1></div><Link className="sa-back" to="/student/home"><ArrowLeft size={18} aria-hidden="true"/>返回首页</Link></header>
 <StudentSchedule/>
 <LearningAgenda/><StudentAcademicProgress/></div>
}
export function Academic({role,historyOnly=false}:{role:PortalRole;historyOnly?:boolean}) { if(role==='student'&&historyOnly)return <div className="c-page student-academic"><header className="student-service-header"><h1><TrendingUp size={27} aria-hidden="true"/>学业帮扶进度</h1><Link className="student-service-home" to="/student/progress"><ArrowLeft size={18} aria-hidden="true"/>返回进度总览</Link></header><StudentAcademicProgress progressOnly/></div>;return role==='student'?<StudentAcademic/>:<StaffAcademic role={role}/> }

function ContactNote({item,refresh}:{item:AcademicCase;refresh:()=>void}){const[open,setOpen]=useState(false),[contacted,setContacted]=useState(true),[text,setText]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');async function save(){setBusy(true);setError('');try{await request('/b/cases/'+item.id+'/contact-note',{method:'POST',body:JSON.stringify({version:item.version,text,contacted,requestId:createRequestId()})});setText('');setOpen(false);refresh();window.dispatchEvent(new Event('zhixing:academic-changed'))}catch(e){setError(e instanceof Error?e.message:'保存失败，内容已保留')}finally{setBusy(false)}}return item.status==='completed'?null:<div className="academic-contact"><button type="button" className="academic-contact-button" onClick={()=>setOpen(!open)}>联系学生 · 记录结果</button>{open&&<div className="academic-contact-form"><div role="group" aria-label="联系结果"><button type="button" aria-pressed={contacted} onClick={()=>setContacted(true)}>已联系</button><button type="button" aria-pressed={!contacted} onClick={()=>setContacted(false)}>暂未联系上</button></div><label>关键内容<textarea maxLength={1000} value={text} onChange={e=>setText(e.target.value)} placeholder="记录学生反馈、约定或下次需要关注的事"/></label><button disabled={busy||!text.trim()} onClick={()=>void save()}>{busy?'保存中…':'保存记录'}</button>{error&&<p role="alert">{error}</p>}</div>}</div>}
