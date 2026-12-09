import { PersonalProfile } from './pages/counselor/PersonalProfile'
import { CounselorCalendar } from './pages/counselor/CounselorCalendar'
import { CounselorAssistantPage } from './pages/counselor/WorkspaceAssistant'
import { PolicySearch } from './features/b/PolicySearch'
import { MemoryLibrary } from './pages/counselor/MemoryLibrary'

import './features/c/student-handling.css'
import { RepairList, RepairCreate, RepairDetail } from "./features/c/Repairs";
import { KnowledgeCorrections } from "./features/c/Knowledge";
import { portalRole } from "./features/c/config";
import { TicketChanges } from "./features/c/TicketChanges";
import { Appointments } from "./features/c/Appointments";
import { Academic } from "./features/c/Academic";
import { StudentAssistant } from "./features/b/Assistant";
import { CampusAssistant } from "./features/b/CampusAssistant";
import { LeavePage } from "./features/b/LeavePage";
import { Navigate, Route, Routes } from "react-router-dom";
import type { ReactNode } from "react";
import { useAuth } from "./context/AuthContext";
import { AppShell } from "./components/layout/AppShell";
import { CounselorShell } from "./components/layout/CounselorShell";
import { TrialPasswordGate } from "./components/TrialPasswordGate";
import { BrandMark } from "./components/ui";
import { LoginPage } from "./pages/Login";
import { StudentHome } from "./pages/student/Home";
import { CounselorHome, CounselorOverviewTabs } from "./pages/counselor/Home";
import { StudentTickets } from "./pages/student/Tickets";
import { StudentProgress } from "./pages/student/Progress";
import { NewTicket } from "./pages/student/NewTicket";
import { StudentTicketDetail } from "./pages/student/TicketDetail";
import { CounselorTickets } from "./pages/counselor/Tickets";
import { CounselorTicketDetail } from "./pages/counselor/TicketDetail";
import { NoticeFaq } from "./pages/counselor/NoticeFaq";
import { DormCheck } from "./pages/counselor/DormCheck";
import { ContractTicketsDemo } from "./features/contract-demo/ContractTicketsDemo";
import { MessagesPage } from "./pages/Messages";
import { ProfilePage } from "./pages/Profile";
import type { Role } from "./types";

function LoadingScreen() {
  return (
    <div className="boot-screen">
      <div className="boot-orbit">
        <span className="boot-ring r1" />
        <span className="boot-ring r2" />
        <span className="boot-core">
          <BrandMark size={46} tone="light" />
        </span>
      </div>
      <strong>知行桥</strong>
      <span>正在连接校园协同网络…</span>
    </div>
  );
}

function RequireRole({ role, children }: { role: Role; children: ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) return <LoadingScreen />;
  if (!user) return <Navigate to="/login" replace />;
  if (portalRole && user.role !== portalRole)
    return <Navigate to="/login" replace />;
  if (user.role !== role) {
    if (portalRole && user.role !== portalRole)
      return <Navigate to="/login" replace />;
    return (
      <Navigate
        to={user.role === "student" ? "/student/home" : "/counselor/home"}
        replace
      />
    );
  }
  if (user.mustChangePassword) return <TrialPasswordGate tokenKey="zhihui_token" />;
  return <>{children}</>;
}

function HomeRedirect() {
  const { user, loading } = useAuth();
  if (loading) return <LoadingScreen />;
  if (!user) return <Navigate to="/login" replace />;
  if (portalRole && user.role !== portalRole)
    return <Navigate to="/login" replace />;
  return (
    <Navigate
      to={user.role === "student" ? "/student/home" : "/counselor/home"}
      replace
    />
  );
}

export default function App() {
  return (
    <Routes>
      <Route
        path="/login"
        element={<LoginPage portalRole={portalRole} />}
      />
      <Route path="/contract-demo/tickets" element={<ContractTicketsDemo />} />
      <Route path="/" element={<HomeRedirect />} />

      {(!portalRole || portalRole === "student") && (
        <Route
          element={
            <RequireRole role="student">
              <AppShell />
            </RequireRole>
          }
        >
          <Route path="/student/home" element={<StudentHome />} />
          <Route path="/student/progress" element={<StudentProgress />} />
          <Route path="/student/progress/academic" element={<Academic role="student" historyOnly />} />
          <Route path="/student/progress/leaves" element={<LeavePage historyOnly />} />
          <Route path="/student/progress/appointments" element={<Appointments role="student" historyOnly />} />
          <Route path="/student/tickets" element={<StudentTickets />} />
          <Route
            path="/student/tickets/:id"
            element={<StudentTicketDetail />}
          />
          <Route
            path="/student/repairs"
            element={<RepairList role="student" />}
          />
          <Route path="/student/repairs/new" element={<RepairCreate />} />
          <Route
            path="/student/repairs/:id"
            element={<RepairDetail role="student" />}
          />
          <Route path="/student/assistant" element={<CampusAssistant />} />
          <Route path="/student/assistant/knowledge" element={<PolicySearch />} />
          <Route path="/student/assistant/memory" element={<PersonalProfile student />} />
          <Route path="/student/leaves" element={<LeavePage />} />
          <Route
            path="/student/academic"
            element={<Academic role="student" />}
          />
          <Route
            path="/student/appointments"
            element={<Appointments role="student" />}
          />
          <Route
            path="/student/tickets/:id/:action"
            element={<TicketChanges />}
          />
          <Route path="/student/new" element={<NewTicket />} />
          <Route path="/student/messages" element={<MessagesPage />} />
          <Route path="/student/profile" element={<ProfilePage />} />
        </Route>
      )}

      {(!portalRole || portalRole === "counselor") && (
        <Route
          element={
            <RequireRole role="counselor">
              <CounselorShell />
            </RequireRole>
          }
        >
          <Route element={<CounselorOverviewTabs />}>
            <Route path="/counselor/home" element={<CounselorHome />} />
            <Route path="/counselor/tickets" element={<CounselorTickets />} />
            <Route path="/counselor/repairs" element={<RepairList role="counselor" />} />
          </Route>
          <Route
            path="/counselor/knowledge"
            element={<KnowledgeCorrections />}
          />
          <Route
            path="/counselor/tickets/:id"
            element={<CounselorTicketDetail />}
          />
          <Route
            path="/counselor/bundles"
            element={<Navigate to="/counselor/repairs" replace />}
          />
          <Route
            path="/counselor/repairs/:id"
            element={<RepairDetail role="counselor" />}
          />
          <Route
            path="/counselor/bundles/:id"
            element={<Navigate to="/counselor/repairs" replace />}
          />
          <Route
            path="/counselor/appointments"
            element={<Appointments role="counselor" />}
          />
          <Route
            path="/counselor/academic"
            element={<Academic role="counselor" />}
          />
          <Route path="/counselor/dorm-check" element={<DormCheck />} />
          <Route path="/counselor/leaves" element={<LeavePage />} />
          <Route path="/counselor/insights" element={<Navigate to="/counselor/home?view=insights" replace />} />
          <Route path="/counselor/notice-faq" element={<NoticeFaq />} />
          <Route path="/counselor/assistant" element={<CounselorAssistantPage />} />
          <Route path="/counselor/calendar" element={<CounselorCalendar />} />
          <Route path="/counselor/policy-search" element={<PolicySearch />} />
          <Route path="/counselor/memories" element={<MemoryLibrary />} />
          <Route path="/counselor/assistant/memory" element={<PersonalProfile />} />
          <Route path="/counselor/messages" element={<MessagesPage />} />
          <Route path="/counselor/profile" element={<Navigate to="/counselor/home" replace />} />
        </Route>
      )}

      <Route path="*" element={<HomeRedirect />} />
    </Routes>
  );
}

