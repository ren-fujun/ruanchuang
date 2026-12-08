import fs from 'node:fs/promises'
import path from 'node:path'
import {createConsultService} from '../../server/ai/consult.js'
import {retrieve} from '../../server/ai/rag/index.js'
import {chatJson} from '../../server/ai/llmClient.js'
try{process.loadEnvFile('.env')}catch{}
if((process.env.DEEPSEEK_BASE_URL||'https://api.deepseek.com').replace(/\/$/,'')!=='https://api.deepseek.com')throw Error('Generation endpoint differs from approved destination')
process.env.ANONYMOUS_CORPUS='true';process.env.ANONYMOUS_RULES_FILE='D:/知行桥/运行/知识库去标识-20261205/private-rules.json';process.env.RAG_DATA_DIR=path.resolve('server/data/rag-anonymous-v1');process.env.LLM_MAX_RETRIES='0';process.env.LLM_TIMEOUT_MS='12000'
const user={id:'anonymous-development-user',role:'student',school:'本校',college:'学院甲',grade:'2025'},db={users:[user]},cases=['综测分数由哪些部分构成？','本科生国家奖学金的基本申请条件是什么？','本科生转专业有哪些条件和限制？','对纪律处分有异议时，申诉期限如何规定？','心理咨询预约迟到后怎么办？'],rows=[];let calls=0
const service=createConsultService({db,save:()=>{},retrieve,generate:async args=>{if(++calls>10)return {ok:false,reason:'development-call-cap'};if(/中南|csu\.edu|中大学字|中大教字|计算机学院/i.test(JSON.stringify(args.payload)))throw Error('Identity preflight rejected payload');return chatJson(args)}})
for(const question of cases){const started=Date.now();const result=await service.consult(user,{text:question});rows.push({question,latencyMs:Date.now()-started,result,knownIdentityFound:/中南|csu\.edu|中大学字|计算机学院/i.test(JSON.stringify(result)),citationsInternal:result.citations.every(c=>c.source.startsWith('anon:doc-')),humanReview:'pending'});console.log(JSON.stringify({case:rows.length,engine:result.engine,claims:result.claims?.length||0,citations:result.citations.length,retrieval:result.telemetry?.retrieval?.engine,reason:result.telemetry?.generationReason||null}))}
await fs.writeFile('D:/知行桥/运行/知识库去标识-20261205/real-five-cases.json',JSON.stringify({date:'2026-12-05',cases:5,logicalModelCalls:calls,externalRetryLimit:0,rows,usage:db.aiConsultUsage,humanReview:'pending; not an accuracy estimate'},null,2))
