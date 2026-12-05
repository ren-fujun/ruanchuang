import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {createServer} from 'node:net'
import {chromium} from 'playwright'
import {createServer as createViteServer} from 'vite'
import {seedData} from '../../server/seed.js'
import {hashPassword} from '../../server/trial-auth.js'

const out='D:/知行桥/运行/辅导员咨询记忆验收'
await fs.mkdir(out,{recursive:true})
const temp=await fs.mkdtemp(path.join(out,'isolated-'))
const freePort=async()=>{const s=createServer().listen(0,'127.0.0.1');await once(s,'listening');const p=s.address().port;await new Promise(r=>s.close(r));return p}
const port=await freePort(), webPort=await freePort(), db=seedData()
const student={id:'memory-ui-s',role:'student',name:'演示学生',account:'memory-ui-s',educationLevel:'undergraduate',counselorIds:['memory-ui-c'],passwordHash:hashPassword('test-only-password')}
const counselor={id:'memory-ui-c',role:'counselor',name:'演示辅导员',account:'memory-ui-c',studentIds:['memory-ui-s'],passwordHash:hashPassword('test-only-password')}
db.users.push(student,counselor)
const base=structuredClone(db.tickets[0])
const make=id=>({...base,id,studentId:student.id,studentName:student.name,chatCounselorId:counselor.id,title:'综测加分材料咨询',description:'想咨询综测加分材料如何提交',category:'学籍教务',status:'pending_review',departmentIds:[],ai:{...base.ai,tags:['综测','材料'],summary:'综测加分材料咨询'},timeline:[],updatedAt:'2026-12-04T00:00:00.000Z'})
db.tickets.push(make('memory-ui-old'),make('memory-ui-new'),{...make('memory-ui-repair'),category:'宿舍生活',location:'演示宿舍'})
const store=path.join(temp,'store.json');await fs.writeFile(store,JSON.stringify(db))
let server,web,browser
try {
 server=spawn(process.execPath,['server/index.js'],{windowsHide:true,stdio:'ignore',env:{...process.env,PORT:String(port),TRIAL_MODE:'false',B_DEMO:'false',ZHIHUI_DATA_FILE:store,DEEPSEEK_API_KEY:'',EMBEDDING_API_KEY:''}})
 const baseUrl='http://127.0.0.1:'+port
 for(let i=0;i<100;i++){try{if((await fetch(baseUrl+'/api/health')).ok)break}catch{}await new Promise(r=>setTimeout(r,50))}
 const login=await fetch(baseUrl+'/api/auth/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({account:counselor.account,password:'test-only-password'})}).then(r=>r.json())
 const resolved=await fetch(baseUrl+'/api/tickets/memory-ui-old/progress',{method:'PATCH',headers:{'content-type':'application/json',authorization:'Bearer '+login.token},body:JSON.stringify({action:'resolve',result:'请查看当年学院通知。',expectedUpdatedAt:'2026-12-04T00:00:00.000Z',markResolved:true,resolutionSummary:'核对学院政策，确认材料提交记录。'})});assert.equal(resolved.status,200)
 process.env.PORTAL_API_URL=baseUrl
 web=await createViteServer({configFile:'apps/counselor/vite.config.mjs',server:{port:webPort,strictPort:true}});await web.listen()
 browser=await chromium.launch({channel:'msedge',headless:true})
 for(const viewport of [{width:390,height:844},{width:1280,height:900}]) {
  const page=await browser.newPage({viewport,serviceWorkers:'block'})
  await page.goto('http://127.0.0.1:'+webPort);await page.evaluate(t=>localStorage.setItem('zhihui_token',t),login.token)
  await page.goto('http://127.0.0.1:'+webPort+'/counselor/tickets/memory-ui-new')
  await page.getByText('找到 1 条相似咨询，样本较少。').waitFor()
  const draft=page.getByLabel('回复内容');await draft.fill('正在编辑的文字')
  page.once('dialog',dialog=>dialog.dismiss())
  await page.getByRole('button',{name:'套用为回复草稿'}).click()
  assert.equal(await draft.inputValue(),'正在编辑的文字')
  page.once('dialog',dialog=>dialog.accept())
  await page.getByRole('button',{name:'套用为回复草稿'}).click()
  await page.waitForFunction(()=>document.querySelector('#ticket-assist-draft')?.value.includes('核对适用的当期规定'))
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth),true)
  await page.screenshot({path:path.join(out,viewport.width+'-参考.png'),fullPage:true})
  if(viewport.width===1280){
   await page.getByRole('button',{name:'直接答复'}).click()
   await page.getByRole('textbox',{name:'处置结果',exact:true}).fill('请以当年学院通知为准。')
   await page.getByLabel('辅导员认为已解决并记入处理参考').check()
   await page.getByLabel('处理说明（至少 10 字）').fill('核对学院政策后确认材料提交记录。')
   await page.screenshot({path:path.join(out,'直接答复.png'),fullPage:true})
   await page.getByRole('button',{name:'提交答复并通知学生'}).click()
   await page.getByText('提醒学生确认',{exact:true}).waitFor()
  }
  if(viewport.width===390) {
   await page.getByRole('button',{name:'不适用，隐藏',exact:true}).click()
   await page.getByText('暂无相似历史参考。',{exact:true}).waitFor()
   await page.getByText('管理处理参考：来源、未采用原因与恢复',{exact:true}).click()
   await page.getByRole('button',{name:'恢复此来源',exact:true}).click()
   await page.getByText('找到 1 条相似咨询，样本较少。').waitFor()
   await page.getByRole('button',{name:'关闭参考',exact:true}).click()
   await page.getByRole('button',{name:'开启参考',exact:true}).waitFor()
   assert.equal(await draft.inputValue().then(x=>x.length>0),true)
   await page.getByRole('button',{name:'开启参考',exact:true}).click()
   await page.getByText('找到 1 条相似咨询，样本较少。').waitFor()
   await page.goto('http://127.0.0.1:'+webPort+'/counselor/tickets/memory-ui-repair')
   await page.getByRole('heading',{name:'与学生沟通',exact:true}).waitFor()
   assert.equal(await page.getByRole('region',{name:'相似咨询处理参考'}).count(),0)
  }
  await page.close()
 }
 console.log('PASS 桌面和手机参考展示、草稿替换、直接答复与标记')
} finally {await browser?.close();await web?.close();if(server&&server.exitCode===null){const done=once(server,'exit');server.kill();await done};await fs.rm(temp,{recursive:true,force:true})}
