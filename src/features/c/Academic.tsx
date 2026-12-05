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
  const caseId = role === "counselor" ? params.get("case") : null;
  const resource = useCData<{ items: AcademicCase[] }>(
    role === "counselor" ? "/b/cases" : "/academic/cases/mine",
  );
  const items = (resource.data?.items ?? []).filter(item => !caseId || item.id === caseId);
  return (
    <div className="c-page">
      <h1>{role === "student" ? "我的学业跟进" : "学业跟进"}</h1>
      {role === "student" && <Link className="student-progress-back" to="/student/progress">← 返回进度总览</Link>}
      {role === "counselor" && caseId && <Link className="c-outline" to="/counselor/academic">查看全部学业事项</Link>}

      {role === "student" && resource.error.includes("尚未接入") ? <Panel title="学业跟进记录暂未开放"><p>这里用于查看与你相关的课程、学业跟进状态和教务结果。目前学生端的记录展示尚未开放，暂时无法查看。</p><p>需要确认学业事项时，请联系辅导员。</p></Panel> : <LoadState resource={resource}>
        {items.length ? (
          items.map((c) => (
            <Panel key={c.id} title={c.course}>
              <div className="staff-academic-summary">
                <div><span>学生</span><strong>{c.studentName}</strong></div>
                <div><span>跟进状态</span><strong>{statusLabel(c.status)}</strong></div>
                <div><span>教务结果</span><strong>{c.result ? c.result.value === "passed" ? "通过" : "未通过，继续跟进" : "等待回写"}</strong></div>
              </div>
              {role === "counselor" && c.followUp && <p className="staff-academic-next"><strong>{c.followUp.statusLabel}</strong> · {c.followUp.reason}</p>}
              {role === "student" && c.status !== "completed" && <Link className="c-outline" to={'/student/appointments?topic=' + encodeURIComponent('学业面谈：' + c.course)}>申请学业约谈</Link>}
              {c.records.length > 0 && <section className="staff-academic-records" aria-label="跟进记录">
                <h3>跟进记录</h3>
                {c.records.map((r, i) => <div key={r.id || i} className="staff-academic-record">
                  <div><strong>{statusLabel(r.type)}</strong><time>{new Date(r.at).toLocaleString("zh-CN")}</time></div>
                  {(r.text || r.summary) && <p>{r.text || r.summary}</p>}
                </div>)}
              </section>}
              {role === "counselor" && user && (
                <AcademicCollaboration
                  item={c}
                  userId={user.id}
                  refresh={async () => {
                    resource.reload();
                  }}
                  call={(path, body, method = "POST") =>
                    request(path, {
                      method: body === undefined ? "GET" : method,
                      body:
                        body === undefined ? undefined : JSON.stringify(body),
                    })
                  }
                />
              )}
            </Panel>
          ))
        ) : (
          <div className="staff-academic-empty"><BookOpen size={32} aria-hidden="true"/><h2>{caseId?"未找到学业事项":"暂无学业跟进任务"}</h2><p>分配后的事项将按办理进度展示</p><div><span>待联系</span><span>面谈跟进</span><span>结果确认</span></div><i/><i/><i/></div>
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
