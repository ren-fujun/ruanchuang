import crypto from 'node:crypto'
export function studentAcademicCases(db,user){
 return (db.b?.cases||[]).filter(c=>c.studentId===user.id&&!c.correctionCancelled).map(c=>({id:c.id,course:c.course,status:c.status,version:c.version,createdAt:c.createdAt,
 result:c.result?{value:c.result.value,at:c.result.at}:null,
 records:(c.records||[]).filter(r=>['contact','interview','remind','referral','official_result'].includes(r.type)).map(r=>({type:r.type,at:r.at})),
 nextStep:c.status==='completed'?'本次学业事项已办结。':c.result?.value==='failed'?'请与辅导员或导师确认后续学习安排。':c.status==='awaiting_result'?'等待教务确认正式结果。':c.status==='pending_contact'?'等待老师联系；如需沟通，可预约学业面谈。':'请按与老师确认的安排继续跟进。'}))
}
export function validateLearningEvent(body){
 const {kind,title,course='',at,notes=''}=body||{}
 if(!['exam','assignment'].includes(kind)||typeof title!=='string'||!title.trim()||title.length>120||typeof course!=='string'||course.length>100||typeof notes!=='string'||notes.length>500||typeof at!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?(?:Z|[+-]\d{2}:\d{2})$/.test(at)||!Number.isFinite(Date.parse(at)))throw Error('请填写事项名称和有效时间，备注不超过500字。')
 return {kind,title:title.trim(),course:course.trim(),at:new Date(at).toISOString(),notes:notes.trim()}
}
export function mountStudentLearning(app,{db,save,requireAuth}){
 const student=(req,res,next)=>req.user.role==='student'?next():res.status(403).json({message:'仅学生可访问自己的学习信息。'})
 app.get('/api/academic/cases/mine',requireAuth,student,(req,res)=>res.json({items:studentAcademicCases(db,req.user)}))
 const visible=req=>(db.studentLearningEvents||[]).filter(x=>x.studentId===req.user.id&&!x.cancelled)
 app.get('/api/student/learning-events',requireAuth,student,(req,res)=>res.json({items:visible(req).sort((a,b)=>Number(a.completed)-Number(b.completed)||a.at.localeCompare(b.at))}))
 app.post('/api/student/learning-events',requireAuth,student,(req,res)=>{try{const fields=validateLearningEvent(req.body),key=req.body.requestId;if(typeof key!=='string'||key.length<8||key.length>100)return res.status(400).json({message:'请提供有效请求编号。'});db.studentLearningEvents||=[];const previous=db.studentLearningEvents.find(x=>x.studentId===req.user.id&&x.requestId===key);if(previous){if(['kind','title','course','at','notes'].some(k=>previous[k]!==fields[k]))return res.status(409).json({message:'请求编号已用于其他内容，请刷新重试。'});return res.json({item:previous})}if(visible(req).length>=300)return res.status(400).json({message:'最多保留300条学习日程，请先整理历史事项。'});const item={id:crypto.randomUUID(),studentId:req.user.id,...fields,completed:false,version:1,requestId:key,createdAt:new Date().toISOString()};db.studentLearningEvents.push(item);save();res.status(201).json({item})}catch(e){res.status(400).json({message:e.message})}})
 app.patch('/api/student/learning-events/:id',requireAuth,student,(req,res)=>{const item=visible(req).find(x=>x.id===req.params.id);if(!item)return res.status(404).json({message:'找不到该学习事项。'});if(item.version!==req.body?.version)return res.status(409).json({message:'日程已更新，请刷新后重试。'});try{const fields=validateLearningEvent(req.body);if(typeof req.body.completed!=='boolean')throw Error('事项状态无效。');Object.assign(item,fields,{completed:req.body.completed,version:item.version+1,updatedAt:new Date().toISOString()});save();res.json({item})}catch(e){res.status(400).json({message:e.message})}})
 app.delete('/api/student/learning-events/:id',requireAuth,student,(req,res)=>{const item=visible(req).find(x=>x.id===req.params.id);if(!item)return res.status(404).json({message:'找不到该学习事项。'});if(item.version!==req.body?.version)return res.status(409).json({message:'日程已更新，请刷新后重试。'});item.cancelled=true;item.version++;save();res.json({ok:true})})
}
