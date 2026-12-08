import {chromium} from 'playwright';
import fs from 'node:fs';
const phase=process.argv[2]||'before';
const out='D:/知行桥/运行/三页设计迭代-20261208/'+phase;
fs.mkdirSync(out,{recursive:true});
const browser=await chromium.launch({channel:'msedge',headless:true});
try{
 const page=await browser.newPage({viewport:{width:1440,height:1000}});
 const auth=await(await fetch('http://127.0.0.1:5392/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({account:'zx-demo-counselor',password:process.env.REVIEW_DEMO_PASSWORD})})).json();
 if(!auth.token)throw Error('Review login unavailable');
 await page.goto('http://127.0.0.1:5392');await page.evaluate(t=>localStorage.setItem('zhihui_token',t),auth.token);
 const pages=[['home','/counselor/home','.workspace-ai'],['memories','/counselor/memories','.memory-library'],['detail','/counselor/tickets/REVIEW-DEMO-CONSULT-002','.counselor-ai-brief']];
 const checks=[];
 for(const [name,url,ready]of pages){
  await page.setViewportSize({width:1440,height:1000});await page.goto('http://127.0.0.1:5392'+url);await page.locator(ready).waitFor();await page.waitForTimeout(700);
  const desktop=await page.evaluate(()=>({fits:document.documentElement.scrollWidth<=innerWidth,primaryButtons:document.querySelectorAll('main .primary-button:not(:disabled)').length}));
  await page.screenshot({path:out+'/'+name+'-desktop.png',fullPage:true});
  await page.setViewportSize({width:390,height:844});await page.waitForTimeout(200);
  const mobile=await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth);await page.screenshot({path:out+'/'+name+'-mobile.png',fullPage:true});checks.push({name,desktop,mobileFits:mobile});
 }
 fs.writeFileSync(out+'/checks.json',JSON.stringify(checks,null,2));console.log(JSON.stringify(checks));
}finally{await browser.close()}
