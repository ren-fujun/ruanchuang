import { hashPassword } from '../../server/trial-auth.js'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createServer } from 'node:net'
import { mkdir, mkdtemp, writeFile, readFile } from 'node:fs/promises'
import path from 'node:path'
import { bTrialFixture } from '../fixtures/b-trial.mjs'

await mkdir('.tmp/appointment-sprint', { recursive: true })
const dir = await mkdtemp(path.resolve('.tmp/appointment-sprint/run-'))
const file = path.join(dir, 'store.json'), fixture = bTrialFixture()
const counselor = fixture.users.find(u => u.id === 'cou-chen')
const students = Array.from({length:20}, (_,i)=>({id:`sprint-${i}`,account:`sprint-${i}`,password: 'Zhixing-demo-2026!',name:`虚构同学${i}`,role:'student',college:'模拟学院A',educationLevel:'undergraduate',counselorIds:[counselor.id]}))
counselor.studentIds.push(...students.map(s=>s.id))
fixture.users.push(...students,{id:'sprint-other',account:'sprint-other',password: 'Zhixing-demo-2026!',name:'模拟学院B老师',college:'模拟学院B',role:'counselor',studentIds:[]})
const progressTicket = { id: 'sprint-progress-ticket', title: '虚构校园诉求', studentId: students[0].id, studentName: students[0].name }
if (process.argv.includes('--ui')) {
  students[0].campus = 'A'
  fixture.tickets.push({ ...fixture.tickets.find(ticket => ticket.status === 'awaiting_confirm'), ...progressTicket })
}
await writeFile(file,JSON.stringify(fixture, (key, value) => key === "users" && Array.isArray(value) ? value.map(({password, ...user}) => password ? {...user, passwordHash: hashPassword(password.length < 10 ? "Zhixing-demo-2026!" : password)} : user) : value))
const probe=createServer().listen(0,'127.0.0.1');await once(probe,'listening');const port=probe.address().port;await new Promise(r=>probe.close(r))
const base=`http://127.0.0.1:${port}/api`;let child,logs='',checks=0
async function freePort(){const s=createServer().listen(0,'127.0.0.1');await once(s,'listening');const p=s.address().port;await new Promise(r=>s.close(r));return p}
async function start(){logs='';child=spawn(process.execPath,['server/index.js'],{windowsHide:true,env:{...process.env,PORT:String(port),ZHIHUI_DATA_FILE:file,B_DEMO:'false',DEEPSEEK_API_KEY:'',APPOINTMENT_ADVICE_LLM:'false'},stdio:['ignore','pipe','pipe']});child.stdout.on('data',b=>logs+=b);child.stderr.on('data',b=>logs+=b);const until=Date.now()+15000;while(!logs.includes('已启动')){if(child.exitCode!==null||Date.now()>until)throw Error(logs||'启动超时');await new Promise(r=>setTimeout(r,50))}}
async function stop(){if(child&&child.exitCode===null){const p=once(child,'exit');child.kill();await p}}
const call=async(url,token,body,expected=200,method)=>{const r=await fetch(base+url,{method:method||(body?'POST':'GET'),headers:{'Content-Type':'application/json',...(token?{Authorization:`Bearer ${token}`}:{})},body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(10000)});const text=await r.text();assert.equal(r.status,expected,`${url}: ${text}`);checks++;return r.headers.get('content-type')?.includes('application/json')?JSON.parse(text):text}
const login=async(account)=>(await call('/auth/login',null,{account,password: 'Zhixing-demo-2026!'})).token
let report
try{
  await start();let teacher=await login('chenyuan'),other=await login('sprint-other');const tokens=await Promise.all(students.map(s=>login(s.account)))
  const t=Math.ceil((Date.now()+7*86400000)/300000)*300000
  const open=async(offset,length,allowQuickSigning=false)=>(await call('/appointments/slots',teacher,{startsAt:new Date(t+offset*60000).toISOString(),endsAt:new Date(t+(offset+length)*60000).toISOString(),allowQuickSigning},201)).item
  const a=await open(0,30),b=await open(60,30)
  const request={slotIds:[a.id,b.id],topic:'虚构测试签字',minutes:5,requestId:crypto.randomUUID()}
  const duplicates=await Promise.all(Array.from({length:8},()=>fetch(base+'/appointments',{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${tokens[0]}`},body:JSON.stringify(request)}).then(async r=>{assert([200,201].includes(r.status));return (await r.json()).item.id})))
  assert.equal(new Set(duplicates).size,1);checks++
  for(let i=1;i<20;i++)await call('/appointments',tokens[i],{...request,requestId:crypto.randomUUID()},201)
  await call('/appointments/batch',other,{slotId:a.id},404)
  await Promise.all(Array.from({length:5},()=>call('/appointments/batch',teacher,{slotId:a.id})))
  let all=(await call('/appointments',teacher)).items.filter(x=>x.topic==='虚构测试签字')
  const confirmed=all.filter(x=>x.status==='scheduled'),waiting=all.filter(x=>x.status==='waitlisted')
  assert.equal(confirmed.length,12);assert.equal(waiting.length,8);checks+=2
  const conflicts=confirmed.flatMap((x,i)=>confirmed.slice(i+1).filter(y=>Date.parse(x.startsAt)<Date.parse(y.endsAt)&&Date.parse(x.endsAt)>Date.parse(y.startsAt)))
  assert.equal(conflicts.length,0);checks++
  const own=all.find(x=>x.studentId===students[0].id)
  const chatPath = `/appointments/${own.id}/messages`
  const updates = revision => `${chatPath}/updates?since=${encodeURIComponent(revision)}`
  const summary = async () => (await call('/appointments', teacher)).items.find(item => item.id === own.id)
  const initial = await call(chatPath, tokens[0])
  assert.equal(initial.peerOnline, false);checks++
  await call(chatPath, tokens[1], { text: '越权' }, 404)
  await call(updates(initial.revision), other, undefined, 404)
  const onlineNotice = call(updates(initial.revision), tokens[0])
  await call('/appointments/presence', teacher, {})
  assert.equal((await onlineNotice).changed, true);checks++
  assert.equal((await call(chatPath, tokens[0])).peerOnline, true);checks++
  const blank = await call(chatPath, teacher)
  const newMessageNotice = call(updates(blank.revision), teacher)
  const draft = { text: '同学的虚构留言', requestId: crypto.randomUUID() }
  const question = (await call(chatPath, tokens[0], draft, 201)).item
  assert.equal((await newMessageNotice).changed, true);checks++
  assert.equal((await call(chatPath, tokens[0], draft)).item.id, question.id);checks++
  await call(`${chatPath}/read`, other, { ids: [question.id] }, 404, 'PATCH')
  assert.equal((await call(`${chatPath}/read`, tokens[0], { ids: [question.id] }, 200, 'PATCH')).count, 0);checks++
  const fetched = await call(chatPath, teacher)
  assert.equal(fetched.items[0].readAt, null);checks++
  assert.equal(fetched.items[0].text, draft.text);checks++
  assert.equal((await summary()).unread, 1);checks++
  const studentThread = await call(chatPath, tokens[0])
  const readNotice = call(updates(studentThread.revision), tokens[0])
  assert.equal((await call(`${chatPath}/read`, teacher, { ids: [question.id] }, 200, 'PATCH')).count, 1);checks++
  assert.equal((await readNotice).changed, true);checks++
  assert((await call(chatPath, tokens[0])).items[0].readAt);checks++
  const afterRead = await summary()
  assert.equal(afterRead.unread, 0);checks++
  assert.equal(afterRead.needsReply, true);checks++
  await call(chatPath, teacher, { text: '老师的虚构回复' }, 201)
  assert.equal((await summary()).needsReply, false);checks++
  const preserved=confirmed.filter(x=>x.id!==own.id).map(x=>[x.id,x.startsAt])
  await call(`/appointments/${own.id}/cancel`,tokens[0],{version:own.version,reason:'虚构取消测试'})
  all=(await call('/appointments',teacher)).items.filter(x=>x.topic==='虚构测试签字')
  assert.equal(all.filter(x=>x.status==='scheduled').length,12);checks++
  for(const [id,start] of preserved){assert.equal(all.find(x=>x.id===id).startsAt,start);checks++}
  const mixed=await open(120,30), mixedItems=[]
  for(const [i,minutes] of [5,5,20,20].entries())mixedItems.push((await call('/appointments',tokens[i],{slotIds:[mixed.id],topic:'混合时长测试',minutes,requestId:crypto.randomUUID()},201)).item)
  await call('/appointments/batch',teacher,{slotId:mixed.id})
  let mixedList=(await call('/appointments',teacher)).items.filter(x=>x.topic==='混合时长测试')
  assert.deepEqual(mixedList.map(x=>x.status),['scheduled','scheduled','scheduled','waitlisted']);checks++
  await call(`/appointments/${mixedList[2].id}/cancel`,tokens[2],{version:mixedList[2].version})
  mixedList=(await call('/appointments',teacher)).items.filter(x=>x.topic==='混合时长测试')
  assert.equal(mixedList[3].status,'scheduled');checks++
  const completed=(await call(`/appointments/${mixedList[0].id}/complete`,teacher,{version:mixedList[0].version,outcome:'虚构帮扶结果：材料已核对'},200,'PATCH')).item
  assert.equal(completed.status,'completed');checks++
  await call(`/appointments/${mixedList[0].id}/complete`,teacher,{version:mixedList[0].version,outcome:'旧版本重复'},409,'PATCH')
  const prioritySlot = await open(180, 20), priorityItems = []
  for (let i = 0; i < 3; i++) {
    priorityItems.push((await call('/appointments', tokens[i], {
      slotIds: [prioritySlot.id], topic: '期限优先测试', minutes: 20, requestId: crypto.randomUUID()
    }, 201)).item)
  }
  assert.deepEqual(priorityItems.map(item => item.status), ['scheduled', 'waitlisted', 'waitlisted'])
  await call(`/appointments/${priorityItems[2].id}/confirm-deadline`, teacher, {
    version: priorityItems[2].version, deadlineAt: new Date(t + 240 * 60000).toISOString()
  }, 200, 'PATCH')
  await call('/appointments/batch', teacher, { slotId: prioritySlot.id })
  const bookingsBeforeCancellation = (await call('/appointments', teacher)).items
  assert.equal(bookingsBeforeCancellation.find(item => item.id === priorityItems[0].id).startsAt, priorityItems[0].startsAt)
  await call(`/appointments/${priorityItems[0].id}/cancel`, tokens[0], { version: priorityItems[0].version })
  const bookingsAfterCancellation = (await call('/appointments', teacher)).items
  assert.equal(bookingsAfterCancellation.find(item => item.id === priorityItems[2].id).status, 'scheduled')
  assert.equal(bookingsAfterCancellation.find(item => item.id === priorityItems[1].id).status, 'waitlisted')
  checks += 4
  const shared = await open(420, 10, true)
  const independent = await open(450, 15)
  const submit = async (student, slot, category, minutes, bookingMode, status = 201) => {
    const data = await call('/appointments', tokens[student], {
      slotIds: [slot.id], topic: '短签字与沟通测试', category, minutes, bookingMode, requestId: crypto.randomUUID(),
    }, status)
    return data.item
  }
  await submit(0, independent, 'signature', 3, 'quick-signing', 400)
  await submit(0, shared, 'signature', 6, 'quick-signing', 400)
  await submit(0, shared, 'academic', 10, 'shareable', 400)
  await submit(0, shared, 'signature', 2.5, 'exclusive', 400)
  const talk = await submit(0, shared, 'consultation', 10, 'shareable')
  await call('/appointments/batch', teacher, { slotId: shared.id })
  const sameStudent = await submit(0, shared, 'signature', 3, 'quick-signing')
  const privateMeeting = await submit(1, shared, 'academic', 5, 'exclusive')
  const signs = []
  for (const student of [2, 3, 4]) {
    const signing = await submit(student, shared, 'signature', 3, 'quick-signing')
    signs.push(signing)
    await call('/appointments/batch', teacher, { slotId: shared.id })
  }
  const [publicWindow] = (await call('/appointments/slots', tokens[5])).items.filter(slot => slot.id === shared.id)
  assert.equal(publicWindow.full, true)
  assert.equal(publicWindow.quickSigningAvailable, true)
  assert.equal('studentName' in publicWindow, false)
  const replacement = await submit(5, shared, 'signature', 3, 'quick-signing')
  const getAppointments = async () => new Map((await call('/appointments', teacher)).items.map(item => [item.id, item]))
  await call('/appointments/batch', teacher, { slotId: shared.id })
  let schedule = await getAppointments()
  const startsAt = Date.parse(schedule.get(talk.id).startsAt)
  assert.equal(Date.parse(schedule.get(talk.id).endsAt) - startsAt, 10 * 60000)
  for (const [index, signing] of signs.entries()) {
    const placed = schedule.get(signing.id)
    assert.equal(placed.status, 'scheduled')
    assert.equal(Date.parse(placed.startsAt), startsAt + index * 3 * 60000)
    assert.equal(Date.parse(placed.endsAt), startsAt + (index + 1) * 3 * 60000)
  }
  for (const item of [sameStudent, privateMeeting, replacement]) assert.equal(schedule.get(item.id).status, 'waitlisted')
  await call(`/appointments/${signs[1].id}/cancel`, tokens[3], { version: schedule.get(signs[1].id).version })
  schedule = await getAppointments()
  assert.equal(schedule.get(replacement.id).status, 'scheduled')
  assert.equal(Date.parse(schedule.get(replacement.id).startsAt), startsAt + 3 * 60000)
  assert.equal(schedule.get(talk.id).version, talk.version)
  const privateWindow = await open(480, 15, true)
  const privateTalk = await submit(6, privateWindow, 'academic', 10, 'exclusive')
  await call('/appointments/batch', teacher, { slotId: privateWindow.id })
  const separateSign = await submit(7, privateWindow, 'signature', 3, 'quick-signing')
  await call('/appointments/batch', teacher, { slotId: privateWindow.id })
  schedule = await getAppointments()
  assert.equal(schedule.get(separateSign.id).startsAt, schedule.get(privateTalk.id).endsAt)
  assert.equal((await call('/appointments', tokens[2])).items.some(item => item.id === talk.id), false)
  checks += 21
  const gapWindow = await open(510, 20, true)
  const held = await submit(8, gapWindow, 'consultation', 10, 'exclusive')
  await call('/appointments/batch', teacher, { slotId: gapWindow.id })
  const laterTalk = await submit(9, gapWindow, 'consultation', 10, 'shareable')
  await call('/appointments/batch', teacher, { slotId: gapWindow.id })
  await call(`/appointments/${held.id}/cancel`, tokens[8], {})
  const overlapFirst = await submit(10, gapWindow, 'signature', 3, 'quick-signing')
  await call('/appointments/batch', teacher, { slotId: gapWindow.id })
  const useGap = await submit(11, gapWindow, 'academic', 10, 'exclusive')
  await call('/appointments/batch', teacher, { slotId: gapWindow.id })
  schedule = await getAppointments()
  assert.equal(schedule.get(overlapFirst.id).startsAt, schedule.get(laterTalk.id).startsAt)
  assert.equal(schedule.get(useGap.id).startsAt, gapWindow.startsAt)
  checks += 2
  await new Promise(r=>setTimeout(r,100));await stop();await start();teacher=await login('chenyuan');const token=await login(students[0].account)
  assert.equal((await call('/appointments',teacher)).items.filter(x=>x.topic==='虚构测试签字').length,20);checks++
  assert.equal((await getAppointments()).get(replacement.id).bookingMode, 'quick-signing');checks++
  const persistedChat = await call(chatPath, token)
  assert.equal(persistedChat.items.length,2);checks++
  assert(persistedChat.items[0].readAt);checks++
  const saved=JSON.parse(await readFile(file,'utf8'));assert.equal(saved.appointments.filter(x=>x.topic==='虚构测试签字').length,20);checks++
  if(process.argv.includes('--ui')){
    const {createServer: createVite}=await import('vite'),{chromium}=await import('playwright')
    process.env.PORTAL_API_URL=`http://127.0.0.1:${port}`
    const web=await createVite({configFile:'apps/student/vite.config.mjs',server:{port:await freePort(),open:false}}), teacherWeb=await createVite({configFile:'apps/counselor/vite.config.mjs',server:{port:await freePort(),open:false}});let browser
    try{
      await web.listen();const origin=`http://127.0.0.1:${web.httpServer.address().port}`
      browser=await chromium.launch({channel:'msedge',headless:true})
      const context=await browser.newContext({viewport:{width:390,height:844},recordVideo:{dir:path.join(dir,'video'),size:{width:390,height:844}}})
      await teacherWeb.listen();const teacherOrigin=`http://127.0.0.1:${teacherWeb.httpServer.address().port}`
      const teacherPage=await context.newPage();await teacherPage.goto(teacherOrigin);await teacherPage.evaluate(token=>localStorage.setItem('zhihui_token',token),teacher);await teacherPage.goto(teacherOrigin+'/counselor/appointments');await teacherPage.setViewportSize({width:1440,height:1000})
      const localInput = at => new Date(at - new Date(at).getTimezoneOffset() * 60000).toISOString().slice(0, 16)
      const uiStart = t + 600 * 60000
      const uiEnd = uiStart + 30 * 60000
      await teacherPage.getByLabel('开始时间').fill(localInput(uiStart))
      await teacherPage.getByLabel('结束时间').fill(localInput(uiEnd))
      await teacherPage.getByLabel(/允许穿插签字/).check()
      await teacherPage.getByRole('button',{name:'开放预约窗口',exact:true}).click()
      await teacherPage.getByText('预约窗口已开放',{exact:true}).waitFor()
      const uiWindow = (await call('/appointments/slots',teacher)).items.find(slot => Date.parse(slot.startsAt) === uiStart)
      assert.equal(uiWindow.allowQuickSigning, true);checks++
      const logistics = await login('logistics')
      const { repair } = await call('/repairs', token, {
        repairType: '水电', location: '虚构公寓', description: '台盆漏水', requestId: crypto.randomUUID(),
      }, 201)
      const repairPath = '/repairs/' + repair.id
      const claimed = await call(repairPath + '/claim', logistics, { version: repair.version, requestId: crypto.randomUUID() })
      await call(repairPath + '/result', logistics, { version: claimed.repair.version, result: '已更换密封圈', requestId: crypto.randomUUID() })
      const leave = await call('/b/leaves', token, {
        approverId: counselor.id, startsAt: new Date(uiEnd).toISOString(),
        endsAt: new Date(uiEnd + 3600000).toISOString(), reason: '虚构请假事由', requestId: crypto.randomUUID(),
      }, 201)

      const page=await context.newPage(), errors=[];page.on('pageerror',e=>errors.push(e.message))
      await page.goto(origin)
      await page.evaluate(token=>localStorage.setItem('zhihui_token',token),token)
      await page.goto(origin+'/student/home')
      await page.getByRole('navigation', { name: '学生端主导航' }).getByRole('link', { name: '进度' }).click()
      const categories = page.getByRole('navigation', { name: '进度分类' })
      await categories.getByRole('link', { name: /后勤报修.*1 项待确认/ }).waitFor();checks++
      await categories.getByRole('link', { name: /请假审批.*1 项待审批/ }).waitFor();checks++
      await categories.getByRole('link', { name: /我的诉求.*1 项待确认/ }).waitFor();checks++
      assert.equal(await categories.getByRole('link').count(), 4);checks++
      const attention = page.getByRole('region', { name: /需要你处理/ })
      assert.equal(await attention.getByRole('link').count(), 2);checks++
      for (const width of [320, 390, 412]) {
        await page.setViewportSize({ width, height: 844 })
        assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), '进度总览横向溢出')
        const fontSize = await categories.locator('small').first().evaluate(node => parseFloat(getComputedStyle(node).fontSize))
        assert(fontSize >= 15, '进度状态字号至少 15px')
        checks += 2
      }
      await page.setViewportSize({ width: 390, height: 844 })
      await page.screenshot({ path: path.join(dir, 'student-progress-390.png') })
      await categories.getByRole('link', { name: /请假审批/ }).click()
      await page.getByText('原因：虚构请假事由', { exact: true }).waitFor();checks++
      assert.equal(await page.getByRole('button', { name: '提交请假申请' }).count(), 0);checks++
      await call('/b/leaves/' + leave.item.id + '/decision', teacher, {
        action: 'approved', version: leave.item.version, note: '已同意测试请假', requestId: crypto.randomUUID(),
      })
      await page.getByRole('link', { name: /返回进度总览/ }).click()
      await categories.getByRole('link', { name: /请假审批.*已同意/ }).waitFor();checks++
      await attention.getByRole('link', { name: /确认维修结果.*虚构公寓/ }).click()
      await page.getByRole('heading', { name: '确认维修结果', exact: true }).waitFor();checks++
      await page.getByRole('button', { name: '满意，确认解决' }).click()
      await page.getByText('已修复并确认', { exact: true }).waitFor();checks++
      await page.getByRole('navigation', { name: '学生端主导航' }).getByRole('link', { name: '进度' }).click()
      await attention.getByRole('link', { name: /确认诉求处理结果.*虚构校园诉求/ }).click()
      await page.getByRole('button', { name: '确认办结', exact: true }).click()
      await page.getByRole('button', { name: '暂不评价，直接确认' }).click()
      await page.getByRole('button', { name: '确认办结', exact: true }).waitFor({ state: 'hidden' });checks++
      await page.goto(origin+'/student/progress')
      await categories.getByRole('link', { name: /我的诉求.*1 条诉求记录/ }).waitFor();checks++
      assert.equal(await attention.count(), 0);checks++
      await categories.getByRole('link', { name: /预约沟通/ }).click()
      await page.getByRole('heading', { name: '预约沟通进度' }).waitFor();checks++
      await page.getByText('混合时长测试', { exact: true }).waitFor();checks++
      assert.equal(await page.getByRole('heading', { name: '选择预约时段' }).count(), 0);checks++
      await page.getByRole('link', { name: '查看周课表' }).click()
      const topicInput = page.getByLabel('预约事项')
      await topicInput.waitFor()
      assert(Number.parseFloat(await topicInput.evaluate(node => getComputedStyle(node).fontSize)) >= 16);checks++
      const signingTopic = '浏览器签字预约，预计3分钟'
      await page.getByLabel('预约事项').fill(signingTopic)
      await page.getByLabel('预计时长（分钟）').fill('10')
      await page.getByRole('button',{name:'获取 AI 时长建议',exact:true}).click()
      const applyAdvice = page.getByRole('button',{name:'采用建议',exact:true})
      await applyAdvice.waitFor()
      assert.equal(await page.getByLabel('预计时长（分钟）').inputValue(),'10');checks++
      await applyAdvice.click()
      assert.equal(await page.getByLabel('预计时长（分钟）').inputValue(),'3');checks++
      const clock = at => new Date(at).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit',timeZone:'Asia/Shanghai'})
      const timetable = page.getByRole('region', { name: '一周预约课表，可横向滚动' })
      await timetable.getByRole('table').waitFor()
      assert.equal(await timetable.getByRole('columnheader').count(), 8);checks++
      for (const band of ['上午', '下午', '晚上']) {
        await timetable.getByRole('rowheader', { name: new RegExp(band) }).waitFor();checks++
      }
      const scrollCheck = await timetable.evaluate(box => {
        box.scrollLeft = box.scrollWidth;
        const row = box.querySelector('th[scope="row"]');
        return {
          lastColumnReachable: box.scrollLeft > 0 && box.scrollLeft + box.clientWidth >= box.scrollWidth - 1,
          timeLabelsStayVisible: Math.abs(row.getBoundingClientRect().left - box.getBoundingClientRect().left) <= 2,
        };
      });
      assert.equal(scrollCheck.lastColumnReachable, true);checks++
      assert.equal(scrollCheck.timeLabelsStayVisible, true);checks++
      const publishedSlot = timetable.locator('.c-appointment-slot').filter({hasText: `${clock(uiStart)}–${clock(uiEnd)}`})
      if (!(await publishedSlot.count())) await page.getByRole('button', { name: '下一周', exact: true }).click()
      await publishedSlot.click()
      assert.equal(await publishedSlot.getAttribute('aria-pressed'), 'true');checks++
      await page.getByRole('button', { name: '下一周', exact: true }).click()
      await page.getByRole('group', { name: '已选时段' }).getByRole('button').waitFor();checks++
      await page.getByRole('button', { name: '上一周', exact: true }).click()
      assert.equal(await publishedSlot.getAttribute('aria-pressed'), 'true');checks++
      await page.getByLabel(/只需签字或盖章/).check()
      await page.getByRole('button',{name:/提交申请/}).click();await page.getByText(signingTopic,{exact:true}).waitFor()
      for(const width of [320,390,412]){await page.setViewportSize({width,height:844});await page.screenshot({path:path.join(dir,`student-${width}.png`),fullPage:true});assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'页面横向溢出');checks++}
      const appointment=(await call('/appointments',token)).items.find(x=>x.topic===signingTopic)
      assert.equal(appointment.bookingMode,'quick-signing');checks++
      await teacherPage.reload()
      const entry=teacherPage.locator('.c-appointment-entry').filter({hasText:signingTopic})
      await entry.getByLabel('办理截止时间').fill(localInput(uiEnd));await entry.getByRole('button',{name:'确认办理期限',exact:true}).click();await teacherPage.getByText('办理期限已设置',{exact:true}).waitFor()
      await call('/appointments/batch',teacher,{slotId:appointment.slotId});await teacherPage.reload();await entry.getByLabel('帮扶结果').fill('浏览器验证：已核对材料');await entry.getByRole('button',{name:'完成并记录结果',exact:true}).click();await teacherPage.getByText('帮扶结果已记录',{exact:true}).waitFor()
      await teacherPage.bringToFront()
      await entry.getByRole('button', { name: '与学生对话', exact: true }).click()
      const teacherChat = entry.locator('.c-appointment-chat')
      await teacherChat.getByRole('log').waitFor()
      await page.bringToFront()
      await page.reload()
      const studentEntry = page.locator('.c-appointment-entry').filter({ hasText: signingTopic })
      await studentEntry.getByText('帮扶结果：浏览器验证：已核对材料', { exact: true }).waitFor()
      await studentEntry.getByRole('button', { name: '联系辅导员', exact: true }).click()
      const studentChat = studentEntry.locator('.c-appointment-chat')
      await studentChat.getByText('工作台在线', { exact: true }).waitFor();checks++
      // Chromium may report both emulated pages as focused. Hold this page in the background for the unread assertion.
      await teacherPage.evaluate(() => Object.defineProperty(document, 'hasFocus', { value: () => false, configurable: true }))
      const studentMessage = '老师，签字要带原件吗？'
      await studentChat.getByLabel('消息', { exact: true }).fill(studentMessage)
      await studentChat.getByRole('button', { name: '发送', exact: true }).click()
      await teacherChat.getByText(studentMessage, { exact: true }).waitFor({ timeout: 5000 });checks++
      const browserChatPath = `/appointments/${appointment.id}/messages`
      assert.equal((await call(browserChatPath, token)).items[0].readAt, null);checks++
      await teacherPage.bringToFront()
      await teacherChat.getByText(studentMessage, { exact: true }).scrollIntoViewIfNeeded()
      await teacherPage.evaluate(() => {
        Object.defineProperty(document, 'hasFocus', { value: () => true, configurable: true })
        window.dispatchEvent(new Event('focus'))
      })
      await studentChat.getByText('已读', { exact: true }).waitFor({ timeout: 6000 });checks++
      await teacherPage.getByRole('button', { name: '待回复（1）', exact: true }).click();checks++
      const teacherMessage = '带原件即可。'
      await teacherChat.getByLabel('消息', { exact: true }).fill(teacherMessage)
      await teacherChat.getByRole('button', { name: '发送', exact: true }).click()
      await studentChat.getByText(teacherMessage, { exact: true }).waitFor({ timeout: 5000 });checks++
      await teacherPage.getByRole('button', { name: '待回复（0）', exact: true }).waitFor();checks++
      await teacherPage.screenshot({path:path.join(dir,'counselor.png'),fullPage:true})
      await page.bringToFront()
      await studentChat.getByText(teacherMessage, { exact: true }).scrollIntoViewIfNeeded()
      await page.evaluate(() => {
        Object.defineProperty(document, 'hasFocus', { value: () => true, configurable: true })
        window.dispatchEvent(new Event('focus'))
      })
      await teacherChat.getByText('已读', { exact: true }).waitFor({ timeout: 6000 });checks++
      assert.deepEqual(errors,[]);checks++
      await context.close();report={ui:true}
    }finally{await browser?.close();await web.close();await teacherWeb.close()}
  }
  report={...report,status:'passed',checks,requests:20,confirmedBeforeCancel:12,waitlistedBeforeCancel:8,allocatedMinutes:60,duplicateOccupancies:0,concurrentBatchCalls:5,duplicateRequests:8,persistence:true,mixedDuration:true,deadlinePriority:true,outcome:true,note:'合成请求、两个30分钟窗口。无历史旧版对比，不能推断真实效率提升。'}
  console.log('APPOINTMENT_SPRINT_OK',JSON.stringify(report),dir)
}catch(e){report={status:'failed',checks,error:e.message,logs};throw e}finally{await stop();await writeFile(path.join(dir,'report.json'),JSON.stringify(report,null,2))}
