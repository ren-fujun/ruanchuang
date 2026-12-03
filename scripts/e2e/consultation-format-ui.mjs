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
await fs.mkdir('.tmp/consultation-format-ui',{recursive:true})
const dir=await fs.mkdtemp(path.resolve('.tmp/consultation-format-ui/run-'))
const freePort=async()=>{const s=createServer().listen(0,'127.0.0.1');await once(s,'listening');const p=s.address().port;await new Promise(r=>s.close(r));return p}
const port=await freePort(),webPort=await freePort(),store=path.join(dir,'store.json'),db=seedData()
Object.assign(db.users.find(u=>u.id==='stu-lin'),{school:'中南大学',college:'计算机学院',grade:'2023'})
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
 await page.goto(`http://127.0.0.1:${webPort}/student/assistant/knowledge`)
 await page.waitForURL('**/student/assistant');assert.ok(page.url().endsWith('/student/assistant'));assert.equal(await page.getByRole('link',{name:'查询学校资料与出处'}).count(),0);checks.push('old-knowledge-route-redirects-to-unified-consultation');
 await page.getByLabel('咨询内容').fill('请给我综测加分申请表');await page.getByRole('button',{name:'发送',exact:true}).click()
 const card=page.locator('.b-assistant-response').last()
 await card.getByRole('button',{name:'查看原文件',exact:true}).waitFor();assert.ok((await card.innerText()).includes('核验'));assert.ok((await card.innerText()).includes('2025-2026'));checks.push('actual-consultation-file-card-and-version-warning')
 let requested=false
 await page.route('**/api/knowledge-files/*/download',async route=>{assert.equal(route.request().headers().authorization,`Bearer ${auth.token}`);requested=true;await new Promise(r=>{release=r});await route.continue()})
 const downloadEvent=page.waitForEvent('download');await card.getByRole('button',{name:'查看原文件',exact:true}).click();await wait(()=>requested);assert.ok(await card.getByRole('button',{name:'正在下载…'}).isDisabled());release();release=null
 const download=await downloadEvent;const catalog=JSON.parse(await fs.readFile('server/knowledge-files/catalog.json','utf8')),item=catalog.find(f=>f.id==='cse-bonus-form-2025-2026');assert.equal(download.suggestedFilename(),item.fileName);await download.saveAs(path.join(dir,'downloaded.docx'));assert.equal(crypto.createHash('sha256').update(await fs.readFile(path.join(dir,'downloaded.docx'))).digest('hex'),item.sha256);checks.push('bearer-download-original-bytes-filename-and-disabled-state')
 await page.unroute('**/api/knowledge-files/*/download');await page.reload();await page.getByRole('button',{name:'查看原文件',exact:true}).waitFor();await page.getByRole('button',{name:'重新回答上一条',exact:true}).waitFor();checks.push('file-card-survives-real-session-reload-and-restored-history-is-labeled')
 for(const width of [390,412]){await page.setViewportSize({width,height:844});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));await page.screenshot({path:path.join(dir,`student-${width}.png`),fullPage:true})}checks.push('mobile-no-horizontal-overflow')
 await page.route('**/api/knowledge-files/*/download',route=>route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({code:'KNOWLEDGE_FILE_UNAVAILABLE',message:'文件暂不可用，请联系老师确认。'})}))
 await page.getByRole('button',{name:'查看原文件',exact:true}).click();await page.getByRole('alert').filter({hasText:'文件暂不可用'}).waitFor();assert.ok(await page.getByRole('button',{name:'查看原文件',exact:true}).isEnabled());checks.push('injected-download-503-shown-with-retry')
 await page.getByRole('button',{name:'重新回答上一条',exact:true}).click();await page.waitForFunction(()=>document.querySelectorAll('.b-assistant-response').length===2);assert.equal(await page.getByRole('button',{name:'重新回答上一条',exact:true}).count(),0);checks.push('explicit-regeneration-creates-new-answer-without-rewriting-history');
 await page.getByRole('button',{name:'新建对话'}).click()
 await page.getByLabel('咨询内容').fill('本科生请假找谁？');await page.getByRole('button',{name:'发送',exact:true}).click()
 await page.getByRole('button',{name:'前往我的请假',exact:true}).waitFor();checks.push('same-window-life-workflow-next-action')
 const answerResponse=page.waitForResponse(r=>r.url().endsWith('/api/ai/consult')&&r.request().method()==='POST');
 await page.getByLabel('咨询内容').fill(overview?'综测的细则':'综测计分构成');await page.getByRole('button',{name:'发送',exact:true}).click()
 const policyResult=await (await answerResponse).json();if(live&&overview){assert.doesNotMatch(policyResult.answer,/excel|复制粘贴|表格格式|以专业为单位进行排序/i);for(const section of ['计分构成','测评流程','材料与加分','公示与复核','适用范围'])assert.ok(policyResult.answer.includes(section),'missing overview section '+section);}if(live){assert.equal(policyResult.engine,'hybrid-rag');assert.ok(policyResult.answer.length>50);for(const weight of ['25%','70%','5%'])assert.ok(policyResult.answer.includes(weight),'missing composition weight '+weight);assert.ok(policyResult.citations.length>0);await page.locator('.b-consult-answer').last().waitFor()}else{await page.locator('.b-consult-answer').last().filter({hasText:'AI本次未能完成整理'}).waitFor()}
 assert.equal(await page.getByText('查看依据',{exact:false}).count(),0);const response=page.locator('.b-assistant-response').last();assert.equal(await response.locator('footer').locator(':scope > a.b-original-action, :scope > button.b-original-action').count(),1);assert.equal(await response.locator(':scope > :last-child').getAttribute('class'),'b-original-footer');checks.push('one-prominent-original-link-at-answer-end-no-evidence-panels');checks.push(live?'same-window-real-model-hybrid-answer-with-sources':'same-window-real-retrieval-sources-with-explicit-model-unavailable')
 await page.screenshot({path:path.join(dir,'unified-sources.png'),fullPage:true})
 assert.deepEqual(errors,[]);const report={passed:true,mode:'actual-http-browser-with-only-failure-response-injected',paidModelCalls:live?'bounded-one-consultation-see-policy-result':0,policyResult:live?{answer:policyResult.answer,engine:policyResult.engine,telemetry:policyResult.telemetry}:null,checks,downloadSha256:item.sha256,screenshots:path.relative(process.cwd(),dir)};await fs.writeFile(path.join(dir,'report.json'),JSON.stringify(report,null,2));await fs.writeFile('reports/2026-12-03/consultation-format-ui.json',JSON.stringify(report,null,2));console.log(JSON.stringify(report))
}catch(error){if(page)await page.screenshot({path:path.join(dir,'failure.png'),fullPage:true}).catch(()=>{});throw error}
finally{release?.();await browser?.close();await web?.close();if(child&&child.exitCode===null){const exited=once(child,'exit');child.kill();await exited}}
