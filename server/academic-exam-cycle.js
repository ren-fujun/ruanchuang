import crypto from 'node:crypto'
import {parseAcademicCsv} from './academic-csv.js'
import {prepareAcademicBatch} from './academic-batch.js'
import {academicRelationsValid,canAccessAcademicCase,isAcademicPersonActive} from './academic-relations.js'
import {operation,notice} from './b/operations.js'
const fail=(message,status=400)=>{throw Object.assign(new Error(message),{status})}
const key=row=>JSON.stringify([row.studentId,row.course])
export function planExamRoster(db,actor,body){
 if(actor?.role!=='academic'||!isAcademicPersonActive(actor))fail('仅有效教务账号可更新考试名单',403)
 const {phase,baseId}=body;const term=typeof body.term==='string'?body.term.trim():'';const source=typeof body.source==='string'?body.source.trim():''
 if(!term||term.length>60||!source||source.length>500||!['final','makeup'].includes(phase))fail('请填写学期、考试阶段和正式名单来源')
 const rows=parseAcademicCsv(body.csv,{allowEmpty:phase==='makeup'});const checked=rows.length?prepareAcademicBatch(rows):{valid:true,batch:{items:[]}}
 if(!checked.valid)fail('名单存在空字段或重复学生课程，请核对')
 const items=checked.batch.items
 if(!actor.college||!Array.isArray(actor.academicStudentIds)||items.some(row=>!actor.academicStudentIds.includes(row.studentId))||!academicRelationsValid(actor,items,db.users))fail('名单存在无权管理的学生或人员关系不匹配',403)
 let base=null,targets=[]
 if(phase==='makeup'){
  if(body.complete!==true)fail('请确认这是所选期末批次全部学生和课程的完整补考未通过名单')
  base=(db.examRosters||[]).find(x=>x.id===baseId&&x.phase==='final')
  if(!base||base.ownerId!==actor.id||base.term!==term)fail('无权对账该期末名单或学期不一致',403)
  if(base.makeupRosterId)fail('该期末名单已完成补考对账，请使用正式结果更正流程',409)
  targets=base.caseIds.map(id=>(db.b?.cases||[]).find(c=>c.id===id))
  if(targets.some(c=>!c||!canAccessAcademicCase(c,actor,db.users)||c.correctionCancelled||!academicRelationsValid(actor,[c],db.users)))fail('原名单的人员权限或状态已变化，请先核对',403)
  if(items.some(row=>!targets.some(c=>key(c)===key(row)&&c.mentorId===row.mentorId&&c.counselorId===row.counselorId)))fail('补考名单只能包含所选期末批次内的同一学生、课程和负责人')
 }else if(items.some(row=>(db.b?.cases||[]).some(c=>key(c)===key(row)&&c.examCycle?.term===term&&!c.correctionCancelled)))fail('该学期已有同一学生课程事项，请勿重复上传',409)
 const failed=new Set(items.map(key));const counts={created:phase==='final'?items.length:0,reminded:phase==='makeup'?items.length:0,archived:phase==='makeup'?targets.filter(c=>!failed.has(key(c))).length:0}
 const fingerprint=crypto.createHash('sha256').update(JSON.stringify({actor:actor.id,term,source,phase,baseId,items,complete:body.complete===true,targets:targets.map(c=>[c.id,c.version]),existing:(db.b?.cases||[]).map(c=>[c.id,c.version])})).digest('hex')
 return {term,source,phase,base,items,targets,counts,fingerprint}
}
export function mountExamRosters(r,{db,save,state,audit}){
 const handle=fn=>(req,res)=>{try{return fn(req,res)}catch(e){return res.status(e.status||400).json({message:e.message})}}
 r.get('/exam-rosters',handle((req,res)=>{if(req.user.role!=='academic')fail('无权访问考试名单',403);res.json({items:(db.examRosters||[]).filter(x=>x.ownerId===req.user.id&&x.caseIds.every(id=>{const c=state.cases.find(c=>c.id===id);return c&&canAccessAcademicCase(c,req.user,db.users)}))})}))
 r.post('/exam-rosters/preview',handle((req,res)=>{const p=planExamRoster(db,req.user,req.body||{});res.json({fingerprint:p.fingerprint,counts:p.counts,items:p.items,changes:p.targets.map(c=>({id:c.id,studentName:c.studentName,course:c.course,action:p.items.some(row=>key(row)===key(c))?'remind':'archive'}))})}))
 r.post('/exam-rosters',handle((req,res)=>{
  if(req.user.role!=='academic')fail('无权更新考试名单',403)
  const finish=operation(req,res,state,'exam-roster');if(!finish)return
  const p=planExamRoster(db,req.user,req.body||{});if(req.body.fingerprint!==p.fingerprint)fail('名单或跟进记录已变化，请重新预览核对',409)
  const at=new Date().toISOString(),id=crypto.randomUUID();const batch={id,ownerId:req.user.id,term:p.term,phase:p.phase,source:p.source,baseId:p.base?.id||null,createdAt:at,items:p.items,caseIds:[]}
  if(p.phase==='final')for(const row of p.items){const student=db.users.find(u=>u.id===row.studentId);const c={...row,id:crypto.randomUUID(),studentName:student.name,college:student.college,status:'pending_contact',version:1,result:null,records:[],createdAt:at,examCycle:{term:p.term,phase:'final',roundId:id,needsContact:true,archived:false}};c.records.push({id:crypto.randomUUID(),type:'exam_final',summary:'期末未通过，待联系',at,actor:req.user.id});state.cases.push(c);batch.caseIds.push(c.id);notice(db,c.counselorId,'期末未通过：待联系学生',c.course+' · 请联系并记录关键内容')}
  else {for(const c of p.targets){const failed=p.items.some(row=>key(row)===key(c)),before=c.result?structuredClone(c.result):null;c.examCycle={term:p.term,phase:'makeup',roundId:id,needsContact:failed,archived:!failed};c.result={value:failed?'failed':'passed',source:p.source,actor:req.user.id,at};c.resultHistory||=[];c.resultHistory.push({before,after:structuredClone(c.result),reason:'教务确认完整补考未通过名单后对账',actor:req.user.id,at});c.records.push({id:crypto.randomUUID(),type:'official_result',summary:failed?'补考未通过，再次联系':'补考通过，移入历史记录',text:p.source,actor:req.user.id,at,roundId:id});c.status=failed?'pending_contact':'completed';c.version++;batch.caseIds.push(c.id);if(failed)notice(db,c.counselorId,'补考未通过：需再次联系',c.course+' · 之前的联系记录已保留')}p.base.makeupRosterId=id}
  db.examRosters||=[];db.examRosters.push(batch);audit(req,'exam_roster_imported',id);save();finish({item:batch,counts:p.counts},201)
 }))
}
