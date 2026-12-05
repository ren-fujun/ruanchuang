import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import {chromium} from 'playwright'
const output='D:/知行桥/运行/咨询记忆对照评测'
await fs.mkdir(output,{recursive:true})
const base='http://127.0.0.1:5398'
const response=await fetch(base+'/api/auth/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({account:'memory-demo',password:'Memory-demo-2026!'})})
assert.equal(response.status,200)
const auth=await response.json()
const browser=await chromium.launch({channel:'msedge',headless:true})
const results=[]
try{
 const page=await browser.newPage({viewport:{width:1280,height:900},serviceWorkers:'block'})
 await page.goto(base);await page.evaluate(t=>localStorage.setItem('zhihui_token',t),auth.token)
 for(const [name,id,count] of [['memory','DEMO-MEMORY-002',3],['cold','DEMO-MEMORY-COLD',0]]){
  await page.goto(base+'/counselor/tickets/'+id)
  const button=page.getByRole('button',{name:'更新摘要',exact:true});await button.waitFor()
  const pending=page.waitForResponse(r=>r.url().endsWith('/ai-summary')&&r.request().method()==='POST',{timeout:30000})
  await button.click()
  const api=await pending;assert.equal(api.status(),200)
  const body=await api.json();assert.equal(body.item.engine,'model-source-selection')
  assert.equal(body.item.memoryInfo.count,count)
  await page.getByText('查看总结依据',{exact:true}).waitFor()
  assert.ok(body.item.summary.every(x=>x.quote))
  if(count)assert.ok(body.item.handlingSuggestions.length>0)
  results.push({name,item:body.item,manualReview:'pending'})
  await page.screenshot({path:output+'/'+name+'-desktop.png',fullPage:true})
  await page.setViewportSize({width:390,height:844})
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true)
  await page.screenshot({path:output+'/'+name+'-mobile.png',fullPage:true})
  await page.setViewportSize({width:1280,height:900})
 }
 await page.goto(base+'/counselor/tickets/DEMO-MEMORY-REPAIR')
 await page.getByRole('heading',{name:'与学生沟通',exact:true}).waitFor()
 assert.equal(await page.getByRole('region',{name:'相似咨询处理参考'}).count(),0)
 await fs.writeFile(output+'/live-page-results.json',JSON.stringify({createdAt:new Date().toISOString(),kind:'real-model-synthetic-page',results,manualReview:'pending'},null,2))
 console.log('PASS 真实模型页面：首次正常总结、3条记忆建议、手机不溢出、报修无记忆卡片')
}finally{await browser.close()}
