import {isAcademicPersonActive} from './academic-relations.js'
export function suggestedKnowledgeFiles(){return []}
export function mountKnowledgeFiles(app,{requireAuth}){
 const authorize=(req,res,next)=>isAcademicPersonActive(req.user)&&['student','counselor'].includes(req.user.role)?next():res.status(403).json({message:'该身份无权访问资料。'})
 app.get('/api/knowledge-files',requireAuth,authorize,(_req,res)=>res.set('Cache-Control','no-store').json({items:[]}))
 app.get('/api/knowledge-files/:id/download',requireAuth,authorize,(_req,res)=>res.status(410).set('Cache-Control','no-store').json({code:'KNOWLEDGE_DOWNLOAD_DISABLED',message:'原文件下载已关闭，可核对回答中的资料摘录。'}))
}
