import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {retrieve} from './index.js'
import {createConsultService} from '../consult.js'
test('reference sources require an explicit option and test snapshots are rejected',async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'reference-access-')),previous=process.env.RAG_DATA_DIR
 process.env.RAG_DATA_DIR=dir;t.after(()=>{if(previous===undefined)delete process.env.RAG_DATA_DIR;else process.env.RAG_DATA_DIR=previous;fs.rmSync(dir,{recursive:true,force:true})})
 const scope={school:'合成大学',college:'合成学院',grade:'2023'}
 const chunk={id:'p',title:'学生证补办',excerpt:'学生证遗失请核实补办手续。',source:'https://example.org/p',scope,kind:'reference',reviewed:false,referenceOnly:true,verificationStatus:'pending-reference'}
 const file=path.join(dir,'index.json');fs.writeFileSync(file,JSON.stringify({chunks:[chunk]}))
 assert.equal((await retrieve('学生证补办',{scope,mode:'lexical'})).citations.length,0)
 assert.equal((await retrieve('学生证补办',{scope,mode:'lexical',includeReferences:true})).citations.length,1)
 assert.equal((await retrieve('学生证补办',{scope:{...scope,school:'其他大学'},mode:'lexical',includeReferences:true})).citations.length,0)
 fs.writeFileSync(file,JSON.stringify({testOnly:true,chunks:[chunk]}))
 assert.equal((await retrieve('学生证补办',{scope,mode:'lexical',includeReferences:true})).reason,'test-corpus-disabled')
})
test('consultation exposes pending status without inventing a review',async()=>{
 const c={id:'ref',title:'合成流程',excerpt:'学生证遗失请核实补办手续。',source:'https://example.org/p',referenceOnly:true,reviewed:false,verificationStatus:'pending-reference'}
 const service=createConsultService({db:{},save(){},retrieve:async(_,options)=>{assert.equal(options.includeReferences,true);return {engine:'hybrid',citations:[c]}},generate:async({prompt})=>({ok:true,data:prompt.id.endsWith('understand')?{}:{insufficient:false,claims:[{text:c.excerpt,citationIds:['ref'],support:[{citationId:'ref',quote:c.excerpt}]}]}})})
 const r=await service.consult({id:'s'},{text:'学生证丢了怎么补'})
 assert.equal(r.evidenceStatus,'partial');assert.match(r.answer,/待核实参考资料/);assert.equal(r.citations[0].reviewed,false)
})
