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

await fs.mkdir('.tmp/knowledge-files-ui',{recursive:true})
const dir=await fs.mkdtemp(path.resolve('.tmp/knowledge-files-ui/run-'))
const freePort=async()=>{const s=createServer().listen(0,'127.0.0.1');await once(s,'listening');const p=s.address().port;await new Promise(r=>s.close(r));return p}
const port=await freePort(),webPort=await freePort(),store=path.join(dir,'store.json'),db=seedData()
Object.assign(db.users.find(u=>u.id==='stu-lin'),{school:'中南大学',college:'计算机学院',grade:'2023'})
await fs.writeFile(store,JSON.stringify(db))
let child,web,browser,page,release
const errors=[],checks=[]
const wait=async predicate=>{const deadline=Date.now()+15000;while(!await predicate()){if(Date.now()>deadline)throw Error('Timed out');await new Promise(r=>setTimeout(r,50))}}
try{
 child=spawn(process.execPath,['server/index.js'],{windowsHide:true,env:{...process.env,PORT:String(port),TRIAL_MODE:'false',B_DEMO:'false',ZHIHUI_DATA_FILE:store,DEEPSEEK_API_KEY:'',EMBEDDING_API_KEY:''},stdio:'ignore'})
 await wait(async()=>fetch(`http://127.0.0.1:${port}/api/health`).then(r=>r.ok).catch(()=>false))
 process.env.PORTAL_API_URL=`http://127.0.0.1:${port}`
 web=await createViteServer({configFile:'apps/student/vite.config.mjs',server:{port:webPort,strictPort:true}});await web.listen()
 const login=await fetch(`http://127.0.0.1:${port}/api/auth/login`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({account:'20230118',password:'Zhixing-demo-2026!'})});assert.equal(login.status,200);const auth=await login.json()
 browser=await chromium.launch({channel:'msedge',headless:true});page=await browser.newPage({viewport:{width:390,height:844},serviceWorkers:'block',acceptDownloads:true});page.on('pageerror',e=>errors.push(e.message))
 await page.goto(`http://127.0.0.1:${webPort}`);await page.evaluate(token=>localStorage.setItem('zhihui_token',token),auth.token)
 await page.goto(`http://127.0.0.1:${webPort}/student/assistant/knowledge`)
 await page.getByLabel('咨询内容').fill('请给我综测加分申请表');await page.getByRole('button',{name:'发送',exact:true}).click()
 const card=page.getByRole('article',{name:'计算机学院综合素质加减分申请表（个人）'})
 await card.getByRole('button',{name:'下载原文件',exact:true}).waitFor();assert.ok(await card.getByText('官网原件待核验',{exact:true}).isVisible());assert.ok((await card.innerText()).includes('2025-2026'));checks.push('actual-consultation-file-card-and-version-warning')
 let requested=false
 await page.route('**/api/knowledge-files/*/download',async route=>{assert.equal(route.request().headers().authorization,`Bearer ${auth.token}`);requested=true;await new Promise(r=>{release=r});await route.continue()})
 const downloadEvent=page.waitForEvent('download');await card.getByRole('button',{name:'下载原文件',exact:true}).click();await wait(()=>requested);assert.ok(await card.getByRole('button',{name:'正在下载…'}).isDisabled());release();release=null
 const download=await downloadEvent;const catalog=JSON.parse(await fs.readFile('server/knowledge-files/catalog.json','utf8')),item=catalog.find(f=>f.id==='cse-bonus-form-2025-2026');assert.equal(download.suggestedFilename(),item.fileName);await download.saveAs(path.join(dir,'downloaded.docx'));assert.equal(crypto.createHash('sha256').update(await fs.readFile(path.join(dir,'downloaded.docx'))).digest('hex'),item.sha256);checks.push('bearer-download-original-bytes-filename-and-disabled-state')
 await page.unroute('**/api/knowledge-files/*/download');await page.reload();await page.getByRole('button',{name:'下载原文件',exact:true}).waitFor();checks.push('file-card-survives-real-session-reload')
 for(const width of [390,412]){await page.setViewportSize({width,height:844});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));await page.screenshot({path:path.join(dir,`student-${width}.png`),fullPage:true})}checks.push('mobile-no-horizontal-overflow')
 await page.route('**/api/knowledge-files/*/download',route=>route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({code:'KNOWLEDGE_FILE_UNAVAILABLE',message:'文件暂不可用，请联系老师确认。'})}))
 await page.getByRole('button',{name:'下载原文件',exact:true}).click();await page.getByRole('alert').filter({hasText:'文件暂不可用'}).waitFor();assert.ok(await page.getByRole('button',{name:'下载原文件',exact:true}).isEnabled());checks.push('injected-download-503-shown-with-retry')
 assert.deepEqual(errors,[]);const report={passed:true,mode:'actual-http-browser-with-only-failure-response-injected',paidModelCalls:0,checks,downloadSha256:item.sha256,screenshots:path.relative(process.cwd(),dir)};await fs.writeFile(path.join(dir,'report.json'),JSON.stringify(report,null,2));await fs.writeFile('reports/2026-12-02/knowledge-files-ui.json',JSON.stringify(report,null,2));console.log(JSON.stringify(report))
}catch(error){if(page)await page.screenshot({path:path.join(dir,'failure.png'),fullPage:true}).catch(()=>{});throw error}
finally{release?.();await browser?.close();await web?.close();if(child&&child.exitCode===null){const exited=once(child,'exit');child.kill();await exited}}
