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
await fs.mkdir('.tmp/student-handling-ui',{recursive:true})
const dir=await fs.mkdtemp(path.resolve('.tmp/student-handling-ui/run-'))
const freePort=async()=>{const s=createServer().listen(0,'127.0.0.1');await once(s,'listening');const p=s.address().port;await new Promise(r=>s.close(r));return p}
const port=await freePort(),webPort=await freePort(),store=path.join(dir,'store.json'),db=seedData()
Object.assign(db.users.find(u=>u.id==='stu-lin'),{school:'中南大学',college:'计算机学院',grade:'2023'})
const student=db.users.find(u=>u.id==='stu-lin');Object.assign(student,{educationLevel:'undergraduate',counselorIds:[db.users.find(u=>u.role==='counselor').id]});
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
 for(const route of ['/student/academic','/student/leaves','/student/progress/leaves','/student/appointments','/student/progress/appointments','/student/repairs','/student/tickets','/student/progress']){
  await page.goto('http://127.0.0.1:'+webPort+route)
  const home=page.getByRole('link',{name:'返回首页',exact:true});await home.waitFor()
  const link=await home.boundingBox();const heading=await page.locator('h1,h2').first().boundingBox()
  assert.ok(link&&heading&&link.x>heading.x && Math.abs(link.y-heading.y)<60,'home link should be top right: '+route)
  if(route==='/student/leaves'){await page.getByLabel('请假原因').waitFor();assert.ok(!(await page.locator('body').innerText()).includes('本科生请假 · 由关联辅导员审批'))}
  if(route==='/student/repairs'){const start=await page.getByRole('link',{name:'申请报修',exact:true}).boundingBox();assert.ok(start.x<link.x)}
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'mobile overflow: '+route)
  await page.screenshot({path:path.join(dir,route.replaceAll('/','_')+'.png'),fullPage:true})
 }
 checks.push('all-handling-home-links-top-right-and-repair-entry-left')
 assert.deepEqual(errors,[])
 const report={passed:true,mode:'actual-http-and-browser-isolated-fictional-data',paidModelCalls:0,checks,screenshots:path.relative(process.cwd(),dir)}
 await fs.mkdir('reports/2026-12-04',{recursive:true});await fs.writeFile('reports/2026-12-04/student-handling-ui.json',JSON.stringify(report,null,2));console.log(JSON.stringify(report))
}catch(error){if(page)await page.screenshot({path:path.join(dir,'failure.png'),fullPage:true}).catch(()=>{});throw error}
finally{await browser?.close();await web?.close();if(child&&child.exitCode===null){const exited=once(child,'exit');child.kill();await exited}}
