import { CalendarDays, ChevronRight, ClipboardCheck, GraduationCap, MessageSquareText, Wrench } from "lucide-react";
import { StudentPageIntro } from "../../components/layout/StudentPageIntro";
import { Link } from "react-router-dom";
import { leaveStatusLabels, type LeaveRecord } from "../../features/b/Leaves";
import type { AcademicCase, Appointment } from "../../features/c/api";
import type { Repair } from "../../features/c/Repairs";
import { useCData } from "../../features/c/ui";
import type { Ticket } from "../../types";
import "./progress.css";

type TicketSummary = {
  tickets: Ticket[];
  counts: Record<"all" | "active" | "awaiting_confirm", number>;
};

const campusTime = new Intl.DateTimeFormat("zh-CN", {
  timeZone: "Asia/Shanghai",
  month: "numeric",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

function appointmentSummary(items: Appointment[]) {
  const upcoming = items
    .filter((item) => item.status === "scheduled" && Date.parse(item.startsAt) > Date.now())
    .sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt))[0];
  if (upcoming) return `下次见面 ${campusTime.format(new Date(upcoming.startsAt))}`;
  const pending = items.filter((item) => item.status === "pending").length;
  const waitlisted = items.filter((item) => item.status === "waitlisted").length;
  if (pending || waitlisted) {
    return [pending && `${pending} 项待安排`, waitlisted && `${waitlisted} 项候补`].filter(Boolean).join(" · ");
  }
  return items.length ? `${items.length} 条预约记录` : "暂无预约记录";
}

function summaryState(resource: { error: string; loading: boolean }, summary: string) {
  if (resource.error) return "暂时无法读取";
  return resource.loading ? "正在加载…" : summary;
}

export function StudentProgress() {
  const repairs = useCData<{ items: Repair[] }>("/repairs");
  const leaves = useCData<{ items: LeaveRecord[] }>("/b/leaves");
  const appointments = useCData<{ items: Appointment[] }>("/appointments");
  const tickets = useCData<TicketSummary>("/tickets?status=awaiting_confirm&page=1&pageSize=20");
  const academic = useCData<{ items: AcademicCase[] }>("/academic/cases/mine");
  const failed = [repairs, leaves, appointments, tickets].filter((resource) => resource.error);

  const repairItems = repairs.data?.items ?? [];
  const repairsToConfirm = repairItems.filter((item) => item.status === "awaiting_feedback");
  const repairsInProgress = repairItems.filter((item) => !item.terminal).length;
  const leaveItems = leaves.data?.items ?? [];
  const waitingLeaves = leaveItems.filter((item) => item.status === "pending").length;
  const newestLeave = leaveItems.reduce<LeaveRecord | undefined>(
    (latest, item) => !latest || Date.parse(item.createdAt) > Date.parse(latest.createdAt) ? item : latest,
    undefined,
  );
  const ticketCounts = tickets.data?.counts;
  const ticketsToConfirm = ticketCounts?.awaiting_confirm ?? 0;
  const actions = [
    ...(!repairs.error ? repairsToConfirm : []).map((item) => ({
      to: "/student/repairs/" + item.id,
      title: [item.repairType, item.location].filter(Boolean).join(" · "),
      label: "确认维修结果",
      at: item.history.at(-1)?.at ?? item.createdAt,
    })),
    ...(tickets.error ? [] : tickets.data?.tickets ?? []).map((item) => ({
      to: "/student/tickets/" + item.id,
      title: item.title,
      label: "确认诉求处理结果",
      at: item.updatedAt,
    })),
  ].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  const pendingTotal = (repairs.error ? 0 : repairsToConfirm.length) + (tickets.error ? 0 : ticketsToConfirm);

  const cards = [
    {
      name: "后勤报修", icon: Wrench, tone: "peach",
      to: repairsToConfirm.length ? "/student/repairs?status=awaiting_feedback" : "/student/repairs",
      summary: summaryState(repairs, repairsToConfirm.length ? `${repairsToConfirm.length} 项待确认`
        : repairsInProgress ? `${repairsInProgress} 项正在处理`
        : repairItems.length ? `${repairItems.length} 条报修记录` : "暂无报修记录"),
    },
    {
      name: "请假审批", icon: ClipboardCheck, tone: "butter", to: "/student/progress/leaves",
      summary: summaryState(leaves, waitingLeaves ? `${waitingLeaves} 项待审批`
        : newestLeave ? `最近一条 · ${leaveStatusLabels[newestLeave.status]}` : "暂无请假记录"),
    },
    {
      name: "预约沟通", icon: CalendarDays, tone: "blue", to: "/student/progress/appointments",
      summary: summaryState(appointments, appointmentSummary(appointments.data?.items ?? [])),
    },
    {
      name: "我的诉求", icon: MessageSquareText, tone: "lavender",
      to: ticketsToConfirm ? "/student/tickets?filter=awaiting_confirm" : "/student/tickets?filter=all",
      summary: summaryState(tickets, ticketsToConfirm ? `${ticketsToConfirm} 项待确认`
        : ticketCounts?.active ? `${ticketCounts.active} 项正在推进`
        : ticketCounts?.all ? `${ticketCounts.all} 条诉求记录` : "暂无诉求记录"),
    },
  ];
  if (Array.isArray(academic.data?.items) && !academic.error) {
    const ongoing = academic.data.items.filter((item) => item.status !== "completed").length;
    cards.push({
      name: "学业帮扶", icon: GraduationCap, tone: "mint", to: "/student/progress/academic",
      summary: ongoing ? `${ongoing} 项跟进中`
        : academic.data.items.length ? `${academic.data.items.length} 条帮扶记录` : "暂无帮扶记录",
    });
  }

  return (
    <div className="c-page student-progress">
      <StudentPageIntro service="progress" title="我的进度">
        <p>按事项查看办理记录，待你处理的会优先显示。</p>
      </StudentPageIntro>
      {actions.length > 0 && (
        <section className="student-progress-attention" aria-labelledby="progress-attention">
          <h2 id="progress-attention">需要你处理 <span>{pendingTotal}</span></h2>
          <ul>
            {actions.slice(0, 3).map(({ to, title, label }) => (
              <li key={to}>
                <Link to={to}>
                  <span><strong>{label}</strong><small>{title}</small></span>
                  <ChevronRight size={18} aria-hidden="true" />
                </Link>
              </li>
            ))}
          </ul>
          {pendingTotal > 3 && <p>其余 {pendingTotal - 3} 项可在下方对应分类里查看。</p>}
        </section>
      )}
      {failed.length > 0 && (
        <div className="c-state student-progress-error" role="status">
          <span>部分进度加载失败。</span>
          <button onClick={() => failed.forEach((resource) => resource.reload())}>重新加载</button>
        </div>
      )}
      <nav className="student-progress-grid" aria-label="进度分类">
        {cards.map(({ name, icon: Icon, tone, to, summary }) => (
          <Link className="student-progress-card" key={name} to={to}>
            <span className="student-progress-icon" data-tone={tone}><Icon size={22} aria-hidden="true" /></span>
            <span className="student-progress-copy"><strong>{name}</strong><small>{summary}</small></span>
            <ChevronRight size={18} aria-hidden="true" />
          </Link>
        ))}
      </nav>
    </div>
  );
}
