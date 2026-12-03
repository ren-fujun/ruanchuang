import { hashPassword } from '../../server/trial-auth.js'
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, writeFile } from "node:fs/promises";
import { createServer as netServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { chromium } from "playwright";
import { createServer } from "vite";
import { bTrialFixture } from "../fixtures/b-trial.mjs";
import { campusDate, campusIso, shiftDay } from "../../server/appointment-time.mjs";

const dir = await mkdtemp(path.join(tmpdir(), "c-trial-"));
const data = bTrialFixture();
const stu = data.users.find((u) => u.account === "20230118");
const cou = data.users.find((u) => u.account === "chenyuan");
stu.educationLevel = "undergraduate";
stu.counselorIds = [cou.id];
const today = campusDate();
const nextWeek = shiftDay(today, 7);
data.appointments.bookings.push(
  { id: "today-own", ownerId: cou.id, studentName: "当日预约学生", topic: "当日预约事项",
    status: "scheduled", startsAt: campusIso(today, 900), endsAt: campusIso(today, 930) },
  { id: "today-foreign", ownerId: "other-counselor", studentName: "其他老师的学生", topic: "他人预约事项",
    status: "scheduled", startsAt: campusIso(today, 900), endsAt: campusIso(today, 930) },
);
data.b.cases[0].collaboration = {
  status: "proposed", assigneeId: cou.id, proposerId: "mentor-demo",
  items: [{ id: "follow-1", at: campusIso(nextWeek, 900), ownerId: "mentor-demo", title: "导师联系学生", status: "planned" }],
  history: [],
};
await writeFile(path.join(dir, "store.json"), JSON.stringify(data, (key, value) => key === "users" && Array.isArray(value) ? value.map(({password, ...user}) => password ? {...user, passwordHash: hashPassword(password)} : user) : value));
async function freePort() {
  for (;;) {
    const s = netServer();
    s.listen(0, "127.0.0.1");
    await once(s, "listening");
    const p = s.address().port;
    await new Promise((r) => s.close(r));
    if (p >= 10000) return p;
  }
}
const port = await freePort(),
  base = "http://127.0.0.1:" + port;
const child = spawn(process.execPath, ["server/index.js"], {
  windowsHide: true,
  env: {
    ...process.env,
    PORT: String(port),
    ZHIHUI_DATA_FILE: path.join(dir, "store.json"),
    DEEPSEEK_API_KEY: "",
    REPAIR_RESPONSE_MINUTES: "0",
  },
});
let browser;
const servers = [];
try {
  for (let i = 0; i < 150; i++) {
    try {
      if ((await fetch(base + "/api/health")).ok) break;
    } catch {}
    await new Promise((r) => setTimeout(r, 100));
  }
  process.env.PORTAL_API_URL = base;
  browser = await chromium.launch({ channel: "msedge" });
  const pages = {};
  for (const role of ["student", "counselor"]) {
    const server = await createServer({
      configFile: "apps/" + role + "/vite.config.mjs",
      server: { port: await freePort() },
    });
    await server.listen();
    servers.push(server);
    const origin = "http://127.0.0.1:" + server.config.server.port;
    const page = await browser.newPage({
      viewport: { width: role === "student" ? 390 : 1440, height: 900 },
    });
    await page.goto(origin + "/login");
    await page.getByLabel("账号").fill(role === "student" ? "20230118" : "chenyuan");
    await page.getByLabel("密码").fill('Zhixing-demo-2026!');
    await page.getByRole("button", {name: "登录", exact: true}).click();
    await page.waitForURL("**/" + role + "/home");
    pages[role] = { page, origin };
  }
  const student = pages.student.page,
    teacher = pages.counselor.page;
  const teacherOrigin = pages.counselor.origin;
  const openHome = async () => {
    await teacher.goto(teacherOrigin + "/counselor/home");
    await teacher.getByRole("heading", { name: /今日待我处理/ }).waitFor();
  };
  await openHome();
  const helperMenu = teacher.getByRole("button", { name: "辅助工具" });
  assert.equal(await helperMenu.getAttribute("aria-expanded"), "false");
  await helperMenu.click();
  await teacher.getByRole("navigation", { name: "辅导员主导航" }).getByRole("link", { name: "宿舍查寝" }).waitFor();
  await teacher.getByText("当日预约学生", { exact: true }).waitFor();
  assert.equal(await teacher.getByText("其他老师的学生", { exact: true }).count(), 0);
  await teacher.getByRole("complementary", { name: "预约与工单概况" })
    .getByRole("link", { name: "预约与排班" }).click();
  await teacher.getByRole("heading", { name: "今日预约记录" }).waitFor();
  await teacher.getByText("当日预约事项", { exact: true }).waitFor();
  await openHome();
  const metricFilters = [
    ["在办高风险", (query) => query.get("risk") === "high" && query.get("status") === "active",
      (ticket) => ticket.status !== "completed" && ticket.risk === "high"],
    ["协同处理中", (query) => query.get("status") === "assigned,processing",
      (ticket) => ["assigned", "processing"].includes(ticket.status)],
    ["超时待督办", (query) => query.get("overdue") === "true",
      (ticket) => ticket.overdue],
  ];
  const teacherToken = await teacher.evaluate(() => localStorage.getItem("zhihui_token"));
  assert.ok(teacherToken);
  for (const [label, queryMatches, ticketMatches] of metricFilters) {
    const metric = teacher.getByRole("link", { name: new RegExp(label) });
    const count = Number(await metric.locator("strong").innerText());
    const [response] = await Promise.all([
      teacher.waitForResponse(r => {
        const url = new URL(r.url());
        return url.pathname === "/api/tickets" && queryMatches(url.searchParams) && r.ok();
      }),
      metric.click(),
    ]);
    const listResponse = await teacher.request.get(response.url(), {
      headers: { Authorization: "Bearer " + teacherToken },
    });
    assert.ok(listResponse.ok());
    const { tickets } = await listResponse.json();
    assert.equal(tickets.length, count, label);
    assert.ok(tickets.every(ticketMatches), label);
    await openHome();
  }
  await teacher.getByRole("group", { name: "待办筛选" }).getByRole("button", { name: "学业跟进" }).click();
  await teacher.getByRole("link", { name: /高等数学.*有一项学业协商安排等你确认/ }).click();
  await teacher.waitForURL("**/academic?case=case-demo");
  await teacher.getByRole("heading", { name: "高等数学" }).waitFor();

  await student.goto(pages.student.origin + "/student/assistant");
  await student.getByLabel("咨询内容").fill("宿舍水龙头漏水需要报修");
  await student.getByRole("button", { name: "发送", exact: true }).click();
  await student.getByRole("button", { name: "前往报修填写页" }).click();
  await student.waitForURL("**/student/repairs/new");
  await student.getByLabel("报修类型").selectOption("水电");
  await student.getByLabel("校区").selectOption("A");
  await student.getByLabel("楼栋").selectOption("b1");
  await student.getByLabel("房间或区域").selectOption("1室");
  await student.getByLabel("故障描述").fill("洗手池持续漏水，请协助维修。");
  await student.getByRole("button", { name: "确认提交" }).click();
  await student.waitForURL((url) =>
    /\/student\/repairs\/(?!new$)[^/]+$/.test(url.pathname),
  );
  const id = student.url().split("/").pop();
  await student.getByText("待后勤分配", { exact: false }).first().waitFor();
  await student.getByRole("link", { name: "进度", exact: true }).click();
  await student.getByRole("link", { name: "查看我的报修进度 →" }).click();
  await student.locator(`a[href="/student/repairs/${id}"]`).click();
  await student.getByText(`报修编号：${id}`, { exact: false }).waitFor();
  const login = await fetch(base + "/api/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      account: "logistics",
      password: 'Zhixing-demo-2026!',
      role: "logistics",
    }),
  });
  const token = (await login.json()).token;
  async function api(endpoint, body) {
    const r = await fetch(base + "/api" + endpoint, {
      method: body ? "POST" : "GET",
      headers: {
        Authorization: "Bearer " + token,
        "Content-Type": "application/json",
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await r.json();
    assert.ok(r.ok, JSON.stringify(data, (key, value) => key === "users" && Array.isArray(value) ? value.map(({password, ...user}) => password ? {...user, passwordHash: hashPassword(password)} : user) : value));
    return data;
  }
  let repair = (await api("/repairs/" + id)).repair;
  repair = (
    await api("/repairs/" + id + "/claim", {
      version: repair.version,
      requestId: crypto.randomUUID(),
    })
  ).repair;
  repair = (
    await api("/repairs/" + id + "/result", {
      version: repair.version,
      result: "已检查并更换水管。",
      requestId: crypto.randomUUID(),
    })
  ).repair;
  await student.reload();
  await student.getByLabel("异议原因").fill("更换后仍然持续漏水。");
  await student.getByRole("button", { name: "提出一次异议" }).click();
  await student.getByText("异议待后勤回应", { exact: false }).first().waitFor();
  repair = (await api("/repairs/" + id)).repair;
  repair = (
    await api("/repairs/" + id + "/respond", {
      version: repair.version,
      response: "已到场检查，需后续联合排查。",
      requestId: crypto.randomUUID(),
    })
  ).repair;
  await openHome();
  await teacher.getByRole("group", { name: "待办筛选" }).getByRole("button", { name: "报修协调" }).click();
  await workItem().waitFor();
  await teacher.getByRole("link", { name: "查看待协调报修" }).click();
  await teacher.locator('.c-table a[href="/counselor/repairs/' + id + '"]').waitFor();
  assert.equal(await teacher.getByLabel("状态").inputValue(), "coordination");
  await openHome();
  await teacher.getByRole("group", { name: "待办筛选" }).getByRole("button", { name: "报修协调" }).click();
  await workItem().click();
  await teacher
    .getByText("后勤说明：已到场检查，需后续联合排查。", { exact: true })
    .waitFor();
  await teacher.getByLabel("事实与协调结论").fill("已核对现场情况及双方反馈。");
  await teacher.getByLabel("后续动作").fill("安排后续联合排查。");
  await teacher.getByLabel("负责人").fill("陈老师");
  await teacher.getByLabel("后续时间").fill("2020-01-05T14:00");
  await teacher.getByRole("button", { name: "确认协调结案" }).click();
  await teacher.getByText("请选择有效且晚于现在的后续时间。", { exact: true }).first().waitFor();
  await teacher.getByLabel("后续时间").fill("2027-01-05T14:00");
  await teacher.getByRole("button", { name: "确认协调结案" }).click();
  await teacher.getByRole("heading", { name: "协调结案", exact: true }).waitFor({ state: "detached" });
  assert.equal((await api("/repairs/" + id)).repair.status, "coordinated_closed");
  await student.goto(pages.student.origin + "/student/leaves");
  await student.getByText("本科生请假", { exact: false }).waitFor();
  await student.getByLabel("开始时间").fill(nextWeek + "T09:00");
  await student.getByLabel("结束时间").fill(nextWeek + "T10:00");
  await student.getByLabel("请假原因").fill("参加校外实践活动。");
  await student.getByRole("button", { name: "提交请假申请" }).click();
  await student.getByText("参加校外实践活动。").waitFor();
  await openHome();
  await teacher.getByRole("group", { name: "待办筛选" }).getByRole("button", { name: "请假审批" }).click();
  await teacher.getByRole("link", { name: /本科生请假申请/ }).click();
  await teacher.waitForURL("**/leaves?leave=*");
  await teacher.getByText("参加校外实践活动。").waitFor();
  await teacher.getByLabel("审批意见").fill("同意请假。");
  await teacher.getByRole("button", { name: "同意请假" }).click();
  await teacher.getByText("同意请假。").waitFor();
  await openHome();
  await teacher.getByRole("group", { name: "待办筛选" }).getByRole("button", { name: "请假审批" }).click();
  assert.equal(await teacher.getByRole("link", { name: /本科生请假申请/ }).count(), 0);
  await student.reload();
  await student.getByText("同意请假。").waitFor();
  assert.equal(
    await student.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
    true,
  );
  console.log(
    "PASS 工单数字与筛选一致、预约与学业待办、报修待办进入和结案退出、本科生请假待办",
  );
} finally {
  await browser?.close();
  for (const s of servers) await s.close();
  child.kill();
}
