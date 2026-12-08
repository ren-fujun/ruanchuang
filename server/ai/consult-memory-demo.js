import { seedData } from '../seed.js'
import { hashPassword } from '../trial-auth.js'
import { safeMemoryActions, consultationFacet } from './consult-memory.js'
export function createMemoryDemo() {
 const db=structuredClone(seedData()), passwordHash=hashPassword('Memory-demo-2026!')
 const teacher={id:'memory-demo-c',role:'counselor',name:'演示辅导员',account:'memory-demo',studentIds:['memory-demo-s'],passwordHash}
 const student={id:'memory-demo-s',role:'student',name:'演示学生',account:'memory-demo-student',educationLevel:'undergraduate',counselorIds:[teacher.id],passwordHash}
 db.users.push(student,teacher)
 const base=structuredClone(db.tickets[0]),now=Date.now()
 const make=(id,title,minutes=30)=>({...base,id,title,studentId:student.id,studentName:student.name,chatCounselorId:teacher.id,description:title,category:'奖助资助',location:'线上咨询',status:'pending_review',departmentIds:[],attachments:[],notes:[],risk:'low',urgency:'normal',source:'虚构演示数据',ai:{summary:title,tags:['综测','材料'],confidence:0,risk:'low',riskReason:'当前未检测到紧急信号，仍需辅导员核实。',sentiment:'待核实',suggestedDepartments:[],draft:''},timeline:[],updatedAt:new Date(now-minutes*60000).toISOString(),createdAt:new Date(now-(minutes+100)*60000).toISOString(),dueAt:new Date(now+3600000).toISOString()})
 const definitions=[
 ['DEMO-MEMORY-001','综测加分材料提交记录如何核对','先核对学院当期通知。再确认材料提交记录。说明办理流程并留存材料凭证。'],
 ['DEMO-MEMORY-003','综测加分材料错过截止怎么咨询','先核对所在学院和年级。再核对当期细则。告知申请截止时间。说明负责部门的咨询途径。'],
 ['DEMO-MEMORY-004','综测加分材料提交后如何跟进','先确认材料提交记录。再说明办理流程。处理后回访学生确认情况。保存处理记录。'],
 ['DEMO-MEMORY-OTHER','奖学金材料申请需要什么证明','先核对奖学金政策。确认申请材料。说明办理流程。']
 ]
 const records={}
 for(const [id,title,description] of definitions){
  const source=make(id,title,240)
  source.status='awaiting_confirm';source.resolutionMode='counselor-direct'
  source.timeline=[{id:id+'-resolved',type:'awaiting_confirm',title:'处置完成，等待学生确认',desc:'已答复咨询，请以当期学院通知为准。',at:source.updatedAt,actor:teacher.name},{id:id+'-marked',type:'counselor_resolved',title:'辅导员认为已解决',desc:'已标记处理参考。',at:source.updatedAt,actor:teacher.name}]
  source.timeline[0].desc=description
  records[id]={schema:4,status:'ready',method:'rules',finalQuestion:{text:title,refs:[{kind:'ticket',id}]},replies:[{text:description,kind:'resolution-result',ref:{kind:'timeline',id:id+'-resolved'}}],facet:consultationFacet(title),policyRefs:[],policyClaims:[],policyMappingStatus:'methods-only',eventId:id+'-resolved',at:source.updatedAt,actions:safeMemoryActions(description)}
  db.tickets.push(source)
 }
 const target=make('DEMO-MEMORY-002','综测加分材料已提交，只想核对是否还要重交')
 target.description='我已经提交综测加分材料，也保存了提交凭证。学院通知版本我不确定，只想核对是否需要重交，不是重新申请。'
 target.ai.summary=target.description
 db.tickets.push(target)
 const cold=make('DEMO-MEMORY-COLD','学生证补办需要带什么材料')
 cold.category='学籍教务';cold.ai.tags=['学生证','补办'];db.tickets.push(cold)
 const repair=make('DEMO-MEMORY-REPAIR','宿舍水龙头漏水需要维修')
 repair.category='宿舍生活';repair.location='演示宿舍';db.tickets.push(repair)
 db.consultMemory={byCounselor:{[teacher.id]:{enabled:true,hidden:[],records}}}
 return {db,teacher,student,target,cold,repair}
}
