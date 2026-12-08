import { Link } from 'react-router-dom'
import { useApi } from '../../lib/useApi'
const cases=[
 ['工单与 AI','/counselor/tickets/REVIEW-DEMO-CONSULT-002','材料已提交，只核对收件。生成摘要与草稿，核对是否重复问已知信息；修改后手动发送。'],
 ['最新补充','/counselor/tickets/REVIEW-DEMO-CONSULT-CORRECTION','核对 AI 是否按最新补充整理，而非重复回答最初问题。'],
 ['处理记忆','/counselor/memories','已有虚构历史可供参考；查看来源，隐藏后再生成。预置历史不代表真实老师经验。'],
 ['学业跟进','/counselor/academic','高数未通过待联系、物理帮扶执行、程序设计补考未通过续跟；与导师协商，教务回写结果。'],
 ['请假审批','/counselor/leaves','查看两小时待批与已批案例，老师核对后决定。这里是流程功能，不是 AI 自动审批。'],
 ['预约排班','/counselor/appointments','查看挂科复习咨询预约，体验排班和沟通。'],
 ['报修监督','/counselor/repairs','查看待后勤受理和维修异议协调案例，核对流程、提醒与人工协调。'],
 ['通知答疑','/counselor/notice-faq','粘贴下方虚构通知与重复问题，生成有原句依据的答疑。'],
 ['查寝','/counselor/dorm-check','查看虚构异常，核对记录与后续联系，不将失联直接判断为心理问题。'],
 ['协同洞察','/counselor/insights','查看当前演示数据汇总；统计不是效率提升证据。'],
 ['知识纠错','/counselor/knowledge','体验问题反馈与待审核边界，不将虚构通知加入正式政策库。'],
 ['消息中心','/counselor/messages','查看提醒与已发送对话；未发送草稿不算老师答复。'],
] as const
export function ReviewDemoGuide(){const {data}=useApi<{enabled:boolean}>('/counselor/review-demo');if(!data?.enabled)return null;return <details style={{marginBottom:20,padding:16,border:'1px solid #cbd5e1',borderRadius:12,background:'#f8fafc'}}><summary style={{cursor:'pointer',fontWeight:600}}>虚构案例体验 · 辅导员测评</summary><p>以下均为预置虚构案例。请按真实工作习惯操作，记录需要修改的地方；不会自动发送或替你审批。</p><div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(240px,1fr))',gap:12}}>{cases.map(([label,href,body])=><article key={label} style={{padding:12,background:'white',borderRadius:8}}><Link to={href}>{label}</Link><p style={{lineHeight:1.7,marginBottom:0}}>{body}</p></article>)}</div><details><summary>可复制的助手与通知答疑输入</summary><p>助手：学生高等数学期末未通过，已和导师约好周三谈话，学生表示复习抓不住重点。请整理已知事实、待核实问题和可执行的跟进安排，不推定心理诊断，不编造补考时间。</p><p>助手：综测材料已经提交并保存凭证，只想确认是否收到。请帮我起草给学生的回复，并列出对方反馈没收到、缺材料、已收到时的下一步。</p><p>虚构通知：本次学习方法交流会面向全体本科生，12月10日18:00报名截止，12月11日15:00在演示楼交流室举行。报名提交报名表即可；具体补充安排另行通知。仅供测评，不是真实学校通知。</p><p>问题：什么时候截止？报名哪天截止？在哪里参加？需要什么材料？是否有学分奖励？</p></details></details>}
