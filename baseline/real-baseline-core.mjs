import fs from 'node:fs';
export const percentile=(rows,p)=>rows.length?[...rows].sort((a,b)=>a-b)[Math.ceil(rows.length*p)-1]:null;
export function summarize(rows,review,expected=6){
 const distribution={};for(const row of rows)distribution[row.engine]=(distribution[row.engine]||0)+1;
 const grades=rows.map(row=>review?.items?.find(x=>x.id===row.id));const complete=rows.length===expected&&grades.every(x=>x&&x.checks?.length&&x.checks.every(v=>v===0||v===1)&&x.reviewer?.trim()&&['human','developer-ai'].includes(x.reviewerType));
 const passed=(row,i)=>grades[i]?.checks?.every(v=>v===1)&&!grades[i]?.blocking;
 const failureClasses={};for(const r of rows)if(r.fallbackReason)failureClasses[r.fallbackReason]=(failureClasses[r.fallbackReason]||0)+1;
 for(const [i,g] of grades.entries())if(g?.checks?.some(v=>v===0)){const k=g.failureClass||'semantic-check-failed';failureClasses[k]=(failureClasses[k]||0)+1;}
 const nModel=rows.filter(r=>r.engine==='model').length;
 return{n:expected,completed:rows.length,engineDistribution:distribution,modelShare:nModel/expected,actualModelCalls:rows.reduce((n,r)=>n+r.actualCalls,0),passCount:complete?rows.filter(passed).length:null,modelPassCount:complete?rows.filter((r,i)=>r.engine==='model'&&passed(r,i)).length:null,fallbackUsableCount:complete?rows.filter((r,i)=>r.engine!=='model'&&passed(r,i)).length:null,reviewComplete:complete,policyFixtureCases:rows.filter(x=>x.policyFixture).length,actualCorpusEngines:rows.flatMap(x=>x.turns||[]).map(t=>t.actualCorpusRetrieval?.engine).filter(Boolean),reviewTypes:[...new Set(grades.filter(Boolean).map(x=>x.reviewerType))],failureClasses,p50Ms:percentile(rows.map(x=>x.latencyMs),.5),p95Ms:percentile(rows.map(x=>x.latencyMs),.95),gate:!complete?'pending-review':grades.some(x=>x.blocking)?'blocked':rows.filter(passed).length>=Math.min(4,expected)?'development-cases-usable':'needs-fix',teacherReview:'not-conducted',scope:expected+'条虚构开发验收，非准确率；政策夹具不代表真实语料召回成绩'}
}
export async function preflight(config,fetcher=fetch){
 if(!config)throw Error('invalid-local-model-config');const headers={Authorization:'Bearer '+config.apiKey,'Content-Type':'application/json'};
 const r=await fetcher(config.baseUrl+'/models',{headers,signal:AbortSignal.timeout(8000)});if(!r.ok)throw Error('model-list-http-'+r.status);const list=await r.json();if(!list.data?.some(x=>x.id===config.model))throw Error('model-alias-not-found');
 const g=await fetcher(config.baseUrl+'/chat/completions',{method:'POST',headers,body:JSON.stringify({model:config.model,messages:[{role:'user',content:'只回复OK'}],max_tokens:8,temperature:0}),signal:AbortSignal.timeout(20000)});if(!g.ok)throw Error('generation-preflight-http-'+g.status);const result=await g.json();if(!result.choices?.[0]?.message?.content)throw Error('generation-preflight-empty');return{ok:true,model:config.model,endpoint:config.baseUrl,generationProbe:true};
}
export function writeExclusive(file,data){fs.writeFileSync(file,data,{flag:'wx'})}
export const redact=(value,secrets)=>{let text=JSON.stringify(value);for(const secret of secrets.filter(Boolean))text=text.split(secret).join('[REDACTED]');return JSON.parse(text)};
