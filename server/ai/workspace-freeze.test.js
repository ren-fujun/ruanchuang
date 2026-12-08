import test from 'node:test'
import assert from 'node:assert/strict'
import {formalTicketState, protectWorkspaceResult} from './formal-ticket-state.js'
import {permittedChannel, policyConditions} from './workspace-policy.js'
import {validateMemory} from './grounded-next-step.js'

const event=(type,title)=>({id:'event-1',type,title,actor:'测试教师',at:'2026-12-08T10:00:00Z'})
for (const [name,record,expected] of [
 ['空记录',null,'unknown'],['仅提交',event('submitted','已提交'),'unknown'],
 ['学生消息',event('message','审核通过'),'unknown'],['正式分派',event('assigned','辅导员审核通过'),'passed'],
 ['正式驳回',event('review','审核驳回'),'rejected'],['无事件来源',{...event('review','审核通过'),id:null},'unknown']
]) test(name,()=>assert.equal(formalTicketState({timeline:record?[record]:[]}).review,expected))
for (const [name,record,expected] of [
 ['已上传',event('submitted','已上传'),null],['学生自述收到',event('message','老师收到'),null],
 ['正式签收',event('receipt','材料签收'),'event-1'],['缺时间',{...event('receipt','材料签收'),at:null},null]
]) test(name,()=>assert.equal(formalTicketState({timeline:[record]}).receiptRef,expected))
const excerpt='可以向信息中心咨询校园网账户。'
for (const [name,text,source,expected] of [
 ['有依据','账户登录失败',{excerpt},'it-center'],['事项不匹配','续贷',{excerpt},null],
 ['参考资料','账户登录失败',{excerpt,referenceOnly:true},null],['否定条款','账户登录失败',{excerpt:'不得向信息中心提交申请。'},null]
]) test(name,()=>assert.equal(permittedChannel(text,[{id:'S',...source}])?.id??null,expected))
for (const [key,quote] of Object.entries({subject:'适用于本科生',timing:'截止本学期末',materials:'提交申请表',exceptions:'毕业生除外'}))
 test(key,()=>assert.deepEqual(policyConditions([{id:'S',excerpt:quote}])[key],[{citationId:'S',quote}]))
test('无权历史来源',()=>assert.equal(validateMemory({text:'此前记录显示，联系学生，仍需核对。',memoryClaims:[{sourceId:'other',text:'联系学生'}]},{memoryItems:[]}).ok,false))
test('工单分派不证明奖助获批',()=>assert.match(protectWorkspaceResult({engine:'model',text:'审核通过'},formalTicketState({timeline:[event('assigned','辅导员审核通过')]}),'奖助审核结果？').text,/没有审核结果/))
