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
await fs.mkdir('.tmp/counselor-ticket-layout-ui',{recursive:true})
const dir=await fs.mkdtemp(path.resolve('.tmp/counselor-ticket-layout-ui/run-'))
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
 web=await createViteServer({configFile:'apps/counselor/vite.config.mjs',server:{port:webPort,strictPort:true}});await web.listen()
 const login=await fetch(`http://127.0.0.1:${port}/api/auth/login`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({account:db.users.find(u=>u.role==='counselor').account,password:'Zhixing-demo-2026!'})});assert.equal(login.status,200);const auth=await login.json()
 browser=await chromium.launch({channel:'msedge',headless:true});page=await browser.newPage({viewport:{width:390,height:844},serviceWorkers:'block',acceptDownloads:true});page.on('pageerror',e=>errors.push(e.message))
 await page.goto(`http://127.0.0.1:${webPort}`);await page.evaluate(token=>localStorage.setItem('zhihui_token',token),auth.token)
 const list=await fetch('http://127.0.0.1:'+port+'/api/tickets?status=all',{headers:{Authorization:'Bearer '+auth.token}}).then(r=>r.json());assert.ok(list.tickets.length);const id=list.tickets[0].id
 await page.goto('http://127.0.0.1:'+webPort+'/counselor/tickets/'+id)
 await page.locator('.counselor-request-card').waitFor();assert.equal(await page.getByRole('button',{name:'学生上下文',exact:true}).count(),0);assert.equal(await page.getByRole('button',{name:'展开全部',exact:true}).count(),0)
 const order=await page.evaluate(()=>{const source=document.querySelector('.counselor-request-card'),ai=document.querySelector('.counselor-ai-brief');return !!(source.compareDocumentPosition(ai)&Node.DOCUMENT_POSITION_FOLLOWING)});assert.ok(order)
 assert.ok(await page.locator('.counselor-request-card>p').evaluate(el=>parseFloat(getComputedStyle(el).fontSize)>=16))
 if(await page.locator('.counselor-draft').count()){await page.locator('.draft-body').waitFor();assert.ok(await page.locator('.draft-body p').evaluate(el=>parseFloat(getComputedStyle(el).fontSize)>=16))}
 for(const width of [390,1100]){await page.setViewportSize({width,height:881});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));await page.screenshot({path:path.join(dir,'detail-'+width+'.png'),fullPage:true})}
 assert.deepEqual(errors,[]);console.log(JSON.stringify({passed:true,screenshots:path.relative(process.cwd(),dir)}))
}catch(error){if(page)await page.screenshot({path:path.join(dir,'failure.png'),fullPage:true}).catch(()=>{});throw error}
finally{await browser?.close();await web?.close();if(child&&child.exitCode===null){const exited=once(child,'exit');child.kill();await exited}}
