import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {loadCorpus,lexicalSearch,permitted} from './index.js'
const manifest=JSON.parse(fs.readFileSync(new URL('../../knowledge-source/rag-catalog.json',import.meta.url)))
const directory=new URL('../../knowledge-source/',import.meta.url)
import {fileURLToPath} from 'node:url'
const chunks=loadCorpus(manifest,fileURLToPath(directory))
const scope={school:'中南大学',college:'计算机学院',grade:'2023'}
const cases=[['加分申请需要什么证明材料，同一项目能累计吗？','csu-cse-evaluation-bonus-general-2024'],['英语四六级和志愿服务能直接加分吗？','csu-cse-evaluation-no-bonus-2024'],['新闻稿件加分由谁审核？','csu-cse-evaluation-bonus-other-2024'],['智育成绩由哪个系统生成？','csu-cse-evaluation-academic-sports-2024']]
test('reviewed local policy additions cover expected source topics without publishing pending forms',()=>{
 const allowed=chunks.filter(c=>permitted(c,scope))
 for(const [query,id] of cases){const top=lexicalSearch(query,allowed,5).map(row=>allowed.find(c=>c.id===row.id));assert.ok(top.some(c=>c.documentId===id),query)}
 assert.ok(!chunks.some(c=>c.documentId.endsWith('-pending')))
 for(const id of cases.map(c=>c[1])){const own=chunks.filter(c=>c.documentId===id);assert.ok(own.length);assert.ok(own.every(c=>!permitted(c,{...scope,college:'其他学院'})&&!permitted(c,{...scope,grade:'2022'})&&!permitted(c,{...scope,grade:'2026'})))}
})
