import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import crypto from 'node:crypto'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {createServer} from 'node:net'
import {chromium} from 'playwright'
import {createServer as createViteServer} from 'vite'
import {seedData} from '../../server/seed.js'

const live=process.argv.includes('--live');const overview=process.argv.includes('--overview');if(live){try{process.loadEnvFile()}catch{};process.env.LLM_MAX_RETRIES='0';process.env.LLM_TIMEOUT_MS='15000'}
await fs.mkdir('.tmp/student-progress-records-ui',{recursive:true})
const dir=await fs.mkdtemp(path.resolve('.tmp/student-progress-records-ui/run-'))
const freePort=async()=>{const s=createServer().listen(0,'127.0.0.1');await once(s,'listening');const p=s.address().port;await new Promise(r=>s.close(r));return p}
const port=await freePort(),webPort=await freePort(),store=path.join(dir,'store.json'),db=seedData()
Object.assign(db.users.find(u=>u.id==='stu-lin'),{school:'中南大学',college:'计算机学院',grade:'2023'})
const student=db.users.find(u=>u.id==='stu-lin');Object.assign(student,{educationLevel:'undergraduate',counselorIds:[db.users.find(u=>u.role==='counselor').id]});
db.appointments=[];
await fs.writeFile(store,JSON.stringify(db))
let child,web,browser,page,release
const errors=[],checks=[]
const wait=async predicate=>{const deadline=Date.now()+15000;while(!await predicate()){if(Date.now()>deadline)throw Error('Timed out');await new Promise(r=>setTimeout(r,50))}}
try{
 child=spawn(process.execPath,['server/index.js'],{windowsHide:true,env:{...process.env,PORT:String(port),TRIAL_MODE:'false',B_DEMO:'false',ZHIHUI_DATA_FILE:store,DEEPSEEK_API_KEY:live?process.env.DEEPSEEK_API_KEY||'':'',EMBEDDING_API_KEY:live?process.env.EMBEDDING_API_KEY||'':''},stdio:'ignore'})
 await wait(async()=>fetch(`http://127.0.0.1:${port}/api/health`).then(r=>r.ok).catch(()=>false))
 process.env.PORTAL_API_URL=`http://127.0.0.1:${port}`
 web=await createViteServer({configFile:'apps/student/vite.config.mjs',server:{port:webPort,strictPort:true}});await web.listen()
 const login=await fetch(`http://127.0.0.1:${port}/api/auth/login`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({account:'20230118',password:'Zhixing-demo-2026!'})});assert.equal(login.status,200);const auth=await login.json()
 browser=await chromium.launch({channel:'msedge',headless:true});page=await browser.newPage({viewport:{width:390,height:844},serviceWorkers:'block',acceptDownloads:true});page.on('pageerror',e=>errors.push(e.message))
 await page.goto(`http://127.0.0.1:${webPort}`);await page.evaluate(token=>localStorage.setItem('zhihui_token',token),auth.token)
 const call=async(route,body)=>{const response=await fetch('http://127.0.0.1:'+port+'/api'+route,{method:body?'POST':'GET',headers:{'content-type':'application/json',Authorization:'Bearer '+auth.token},...(body?{body:JSON.stringify(body)}:{})});assert.ok(response.ok,'API failed '+response.status);return response.json()}
 const lessons=[{course:'第一周专属课程',weeks:'1周'},{course:'第二周专属课程',weeks:'2周'},{course:'单周课程',weeks:'1-16单周'},{course:'双周课程',weeks:'2-16双周'},{course:'未知周次课程',weeks:'待确认'}].map(l=>({...l,day:0,start:1,end:2,room:'合成教室'}))
 await call('/student/timetable',{term:'合成测试学期',fileName:'synthetic.csv',lessons})
 await page.goto('http://127.0.0.1:'+webPort+'/student/academic')
 await page.getByText('合成测试学期',{exact:true}).waitFor()
 const visibleCourse=name=>page.locator('.ss-lesson').filter({hasText:name})
 assert.equal(await visibleCourse('第一周专属课程').count(),1);assert.equal(await visibleCourse('第二周专属课程').count(),0)
 assert.equal(await visibleCourse('单周课程').count(),1);assert.equal(await visibleCourse('双周课程').count(),0)
 await page.getByRole('combobox',{name:'教学周',exact:true}).selectOption('2')
 assert.equal(await visibleCourse('第一周专属课程').count(),0);assert.equal(await visibleCourse('第二周专属课程').count(),1)
 assert.equal(await visibleCourse('单周课程').count(),0);assert.equal(await visibleCourse('双周课程').count(),1)
 assert.equal(await visibleCourse('未知周次课程').count(),0);assert.ok(await page.locator('.ss-uncertain').getByText('未知周次课程',{exact:false}).isVisible())
 const text=await page.locator('body').innerText();for(const removed of ['时间依据','演示课表','演示安排'])assert.ok(!text.includes(removed))
 checks.push('week-1-2-parity-filtering-and-unknown-weeks-separated')
 await page.screenshot({path:path.join(dir,'schedule-390.png'),fullPage:true})
 for(const route of ['/student/academic','/student/leaves','/student/progress/leaves','/student/appointments','/student/progress/appointments','/student/repairs','/student/tickets','/student/progress/academic']){
  await page.goto('http://127.0.0.1:'+webPort+route)
  const progressPage=route.includes('/progress/')||['/student/repairs','/student/tickets'].includes(route);const back=page.getByRole('button',{name:'返回',exact:true});await back.waitFor()
  if(route==='/student/leaves'){await page.getByLabel('请假原因').waitFor();assert.ok(!(await page.locator('body').innerText()).includes('本科生请假 · 由关联辅导员审批'))}
  if(progressPage)assert.equal(await back.count(),1)
  if(route==='/student/repairs')assert.equal(await page.getByRole('link',{name:'申请报修',exact:true}).count(),0)
  if(route==='/student/progress/leaves')assert.equal(await page.getByRole('link',{name:'申请请假',exact:true}).count(),0)
  if(route==='/student/progress/academic'){const text=await page.locator('body').innerText();for(const absent of ['我的课表','考试与作业日程','预约学业面谈'])assert.ok(!text.includes(absent));await page.getByRole('heading',{name:'学业协同进度',exact:true}).waitFor()}
  if(route==='/student/progress/appointments'){assert.equal(await page.getByRole('link',{name:'查看周课表',exact:true}).count(),0);await page.getByRole('heading',{name:'暂无预约记录',exact:true}).waitFor()}
  if(route==='/student/tickets'){assert.equal(await page.locator('.tickets-summary-line').count(),0);for(const name of ['全部','进行中','待确认','已办结']){const tab=page.getByRole('button',{name:new RegExp('^'+name)});await tab.click();await page.waitForFunction(()=>document.querySelectorAll('.filter-bar button[aria-pressed=true]').length===1);await page.waitForFunction(label=>document.querySelector('.filter-bar button[aria-pressed=true]')?.textContent?.trim().startsWith(label),name);assert.equal(await tab.getAttribute('aria-pressed'),'true');await page.waitForFunction(()=>{const selected=document.querySelector('.filter-bar button[aria-pressed=true]');return selected&&getComputedStyle(selected).backgroundColor==='rgb(49, 91, 67)'})}}
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'mobile overflow: '+route)
  await page.screenshot({path:path.join(dir,route.replaceAll('/','_')+'.png'),fullPage:true})
 }
 await page.goto('http://127.0.0.1:'+webPort+'/student/tickets?filter=active')
 const firstTicket=page.locator('.student-ticket-row .ticket-card').first();await firstTicket.waitFor();await firstTicket.click()
 await page.waitForURL(/\/student\/tickets\/[^/?]+$/)
 await page.getByRole('button',{name:'返回',exact:true}).click()
 await page.waitForURL('**/student/tickets?filter=active')
 checks.push('ticket-detail-returns-to-filtered-list')
 checks.push('shared-back-navigation-progress-pages-no-application-links-and-distinct-ticket-filters')
 assert.deepEqual(errors,[])
 const report={passed:true,mode:'actual-http-and-browser-isolated-fictional-data',paidModelCalls:0,checks,screenshots:path.relative(process.cwd(),dir)}
 await fs.mkdir('reports/2026-12-04',{recursive:true});await fs.writeFile('reports/2026-12-04/student-progress-records-ui.json',JSON.stringify(report,null,2));console.log(JSON.stringify(report))
}catch(error){if(page)await page.screenshot({path:path.join(dir,'failure.png'),fullPage:true}).catch(()=>{});throw error}
finally{await browser?.close();await web?.close();if(child&&child.exitCode===null){const exited=once(child,'exit');child.kill();await exited}}
