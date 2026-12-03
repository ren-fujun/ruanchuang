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
await fs.mkdir('.tmp/student-intake-repair-ui',{recursive:true})
const dir=await fs.mkdtemp(path.resolve('.tmp/student-intake-repair-ui/run-'))
const freePort=async()=>{const s=createServer().listen(0,'127.0.0.1');await once(s,'listening');const p=s.address().port;await new Promise(r=>s.close(r));return p}
const port=await freePort(),webPort=await freePort(),store=path.join(dir,'store.json'),db=seedData()
Object.assign(db.users.find(u=>u.id==='stu-lin'),{school:'中南大学',college:'计算机学院',grade:'2023'})
const student=db.users.find(u=>u.id==='stu-lin');Object.assign(student,{educationLevel:'undergraduate',counselorIds:[db.users.find(u=>u.role==='counselor').id]});
for(const u of db.users.filter(u=>u.role==='logistics'))u.repairScopes=['主校区'];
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
 await page.goto('http://127.0.0.1:'+webPort+'/student/new')
 await page.getByRole('heading',{name:'诉求内容',exact:true}).waitFor()
 const text=await page.locator('body').innerText();for(const removed of ['说说发生的事情，AI 会先整理成一份草稿。','不确定时可跳过','0 / 800','提交前，AI 只做预检与整理','仅相关老师与经办部门可见'])assert.ok(!text.includes(removed),removed)
 for(const label of ['详细说明','事发地点'])await page.getByLabel(label,{exact:true}).waitFor()
 await page.getByRole('heading',{name:'紧急程度',exact:true}).waitFor();await page.getByRole('note').filter({hasText:'温馨提醒'}).waitFor()
 assert.ok(!(await page.getByLabel('详细说明',{exact:true}).getAttribute('placeholder')).includes('比如'))
 await page.getByRole('checkbox',{name:'标记为高危，请辅导员尽快查看'}).check();assert.ok(await page.getByText('如有人身危险，请立即求助，不要等待平台回复。',{exact:true}).isVisible())
 await page.screenshot({path:path.join(dir,'ticket-intake-390.png'),fullPage:true});checks.push('concise-ticket-copy-and-privacy-reminder')
 await page.goto('http://127.0.0.1:'+webPort+'/student/repairs/new')
 await page.getByRole('link',{name:'返回首页',exact:true}).waitFor();await page.getByRole('combobox',{name:/报修类型/}).selectOption('水电')
 assert.ok(!(await page.locator('body').innerText()).includes('预计'));assert.ok(!(await page.locator('body').innerText()).includes('（主校区）'))
 const location=page.getByLabel('报修地点',{exact:true});await location.fill('学生公寓一栋101');assert.equal(await location.evaluate(el=>el.validity.patternMismatch),true);await location.fill('本部校区学生公寓一栋101');await page.getByLabel('故障描述',{exact:true}).fill('合成故障说明：灯具无法正常照明。')
 const png=await page.evaluate(()=>{const c=document.createElement('canvas');c.width=2;c.height=2;const ctx=c.getContext('2d');ctx.fillStyle='#315b43';ctx.fillRect(0,0,2,2);return c.toDataURL('image/png')})
 await page.getByLabel('选择报修图片',{exact:true}).setInputFiles({name:'现场.png',mimeType:'image/png',buffer:Buffer.from(png.split(',')[1],'base64')})
 await page.getByRole('img',{name:'现场.png',exact:true}).waitFor();await page.screenshot({path:path.join(dir,'repair-create-390.png'),fullPage:true})
 await page.getByRole('button',{name:'确认提交',exact:true}).click();await page.waitForURL(/\/student\/repairs\/[^/]+$/)
 await page.getByRole('heading',{name:'现场图片',exact:true}).waitFor();await page.waitForFunction(()=>document.querySelector('.repair-image-gallery img')?.naturalWidth>0)
 await page.reload();await page.waitForFunction(()=>document.querySelector('.repair-image-gallery img')?.naturalWidth>0);checks.push('real-image-submit-protected-display-and-reload')
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));assert.deepEqual(errors,[])
 const report={passed:true,mode:'actual-http-browser-isolated-fictional-repair',paidModelCalls:0,checks,screenshots:path.relative(process.cwd(),dir)};await fs.mkdir('reports/2026-12-04',{recursive:true});await fs.writeFile('reports/2026-12-04/student-intake-repair-ui.json',JSON.stringify(report,null,2));console.log(JSON.stringify(report))
}catch(error){if(page)await page.screenshot({path:path.join(dir,'failure.png'),fullPage:true}).catch(()=>{});throw error}
finally{await browser?.close();await web?.close();if(child&&child.exitCode===null){const exited=once(child,'exit');child.kill();await exited}}
