import fs from 'node:fs/promises'
import path from 'node:path'
import assert from 'node:assert/strict'
import {pathToFileURL} from 'node:url'
import {chromium} from 'playwright'
const root='D:/知行桥/运行/辅导员P0执行证据'
const out=path.join(root,'表单验证');await fs.mkdir(out,{recursive:true})
const version=await fs.access(path.join(root,'老师评审发放包-v2')).then(()=> 'v2').catch(()=> 'v1')
const browser=await chromium.launch({channel:'msedge',headless:true})
try{
 const page=await browser.newPage({viewport:{width:1280,height:900}})
 const external=[];page.on('request',r=>{if(/^https?:/.test(r.url()))external.push(r.url())})
 const errors=[];page.on('pageerror',e=>errors.push(e.message))
 await page.goto(pathToFileURL(path.join(root,'老师评审发放包-'+version,'T01-评审.html')).href+'?test=1')
 assert.equal(await page.locator('article[data-case]').count(),4)
 assert.equal(await page.locator('#consent').isChecked(),false)
 for(const select of await page.locator('select').all())assert.equal(await select.inputValue(),'')
 page.once('dialog',d=>d.accept());await page.getByRole('button',{name:'导出匿名评审结果'}).click()
 await page.locator('#consent').check()
 await page.screenshot({path:path.join(out,'评审表-desktop.png'),fullPage:true})
 await page.setViewportSize({width:390,height:844})
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true)
 await page.screenshot({path:path.join(out,'评审表-mobile.png'),fullPage:true})
 const cards=await page.locator('article[data-case]').all()
 for(const card of cards){
  await card.locator('[name=ratingA]').selectOption('3')
  await card.locator('[name=ratingB]').selectOption('4')
  await card.locator('[name=preference]').selectOption('差不多')
  await card.locator('[name=errorsA]').selectOption('无')
  await card.locator('[name=errorsB]').selectOption('无')
  await card.locator('[name=edits]').fill('表单自动化测试，非真实老师评价。')
 }
 await cards.at(-1).locator('[name=skip]').check()
 const pending=page.waitForEvent('download');await page.getByRole('button',{name:'导出匿名评审结果'}).click()
 const download=await pending,target=path.join(out,'TEST-T01-review.json');await download.saveAs(target)
 const payload=JSON.parse(await fs.readFile(target,'utf8'))
 assert.equal(payload.testOnly,true);assert.equal(payload.records.length,4);assert.equal(payload.consent,true)
 assert.equal(payload.records.at(-1).skipped,true);assert.equal(payload.records.at(-1).ratingA,null)
 assert.deepEqual(errors,[]);assert.deepEqual(external,[])
 console.log('PASS 离线表单：初始空白、同意门槛、手机排版、跳题、JSON导出、测试标记、无网络请求')
}finally{await browser.close()}
