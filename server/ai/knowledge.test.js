import test from 'node:test'
import assert from 'node:assert/strict'
import {hasSelfServiceEvidence} from './knowledge.js'

test('new knowledge needs reviewed scoped evidence; unknown and expired entries cannot become confident',()=>{
 const scope={school:'虚构大学',college:'虚构学院',grade:'2023'}
 const item={id:'synthetic-new-entry',selfServiceEvidence:{reviewed:true,reviewedAt:'2026-01-01',source:'https://example.org/synthetic-policy',scope:{...scope,grades:['2023']},requiredTermGroups:[['成绩复核'],['材料','申请']]}}
 const query='成绩复核需要什么材料'
 assert.equal(hasSelfServiceEvidence({id:item.id},query,scope),false)
 assert.equal(hasSelfServiceEvidence(item,query,scope),true)
 assert.equal(hasSelfServiceEvidence(item,'复核',scope),false)
 assert.equal(hasSelfServiceEvidence(item,query,{...scope,college:'其他学院'}),false)
 assert.equal(hasSelfServiceEvidence(item,query),false)
 assert.equal(hasSelfServiceEvidence({...item,selfServiceEvidence:{...item.selfServiceEvidence,reviewed:false}},query,scope),false)
 assert.equal(hasSelfServiceEvidence({...item,selfServiceEvidence:{...item.selfServiceEvidence,effectiveUntil:'2020-01-01'}},query,scope),false)
 assert.equal(hasSelfServiceEvidence({...item,selfServiceEvidence:{...item.selfServiceEvidence,requiredTermGroups:[['']]}},query,scope),false)
})
