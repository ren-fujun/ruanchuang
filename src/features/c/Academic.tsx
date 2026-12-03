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
      {role === "counselor" && (
        <div className="c-actions">
          <Link className="c-outline" to="/counselor/leaves">
            请假审批
          </Link>
          <Link className="c-outline" to="/counselor/knowledge">
            知识纠错
          </Link>
        </div>
      )}
      {role === "student" && resource.error.includes("尚未接入") ? <Panel title="学业跟进记录暂未开放"><p>这里用于查看与你相关的课程、学业跟进状态和教务结果。目前学生端的记录展示尚未开放，暂时无法查看。</p><p>需要确认学业事项时，请联系辅导员。</p></Panel> : <LoadState resource={resource}>
        {items.length ? (
          items.map((c) => (
            <Panel key={c.id} title={c.course}>
              <p>
                {c.studentName} · {statusLabel(c.status)} · 版本 {c.version}
              </p>
              {role === "counselor" && c.followUp && <p>{c.followUp.statusLabel} · {c.followUp.reason}</p>}
              <p>
                教务结果　
                {c.result
                  ? c.result.value === "passed"
                    ? "通过"
                    : "未通过，继续跟进"
                  : "等待回写"}
              </p>
              {role === "student" && c.status !== "completed" && <Link className="c-outline" to={'/student/appointments?topic=' + encodeURIComponent('学业面谈：' + c.course)}>申请学业约谈</Link>}
              {c.records.map((r, i) => (
                <p key={i}>
                  {statusLabel(r.type)} ·{" "}
                  {new Date(r.at).toLocaleString("zh-CN")}
                </p>
              ))}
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
          <p className="c-state">{caseId ? "找不到该学业事项。" : role === "student" ? "目前没有需要你处理的学业跟进事项。" : "当前没有分配给你的学业任务。"}</p>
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
