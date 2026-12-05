from pathlib import Path
import json,sys,statistics,datetime
root=Path('D:/知行桥/运行/辅导员P0执行证据')
folder=Path(sys.argv[1]) if len(sys.argv)>1 else root/'老师评审回收'
admin_dir=root/('盲评统筹专用-v2' if (root/'盲评统筹专用-v2/发放登记.json').exists() else '盲评统筹专用')
admin=json.loads((admin_dir/'发放登记.json').read_text(encoding='utf-8'))
confirmed=json.loads((admin_dir/'老师参与确认.json').read_text(encoding='utf-8'))
accepted=[];rejected=[];test_files=[]
for p in sorted(folder.glob('*.json')):
 try:
  data=json.loads(p.read_text(encoding='utf-8'))
  if data.get('testOnly') is True:
   test_files.append(p.name);continue
  if data.get('packId')!=admin['packId'] or data.get('consent') is not True:raise ValueError('版本或同意状态无效')
  teacher=data.get('reviewerCode')
  if teacher not in admin['assignments']:raise ValueError('未知匿名编号')
  records=data.get('records')
  if not isinstance(records,list) or len(records)!=len(admin['assignments'][teacher]):raise ValueError('记录不完整')
  if set(r.get('caseId') for r in records)!=set(admin['assignments'][teacher]):raise ValueError('案例不匹配')
  when=datetime.datetime.fromisoformat(data['submittedAt'].replace('Z','+00:00')).timestamp()
  for row in records:
   id=row['caseId']
   if data.get('answerHashes',{}).get(id)!=admin['answerHashes'][id]:raise ValueError('回答版本不匹配')
   if type(row.get('skipped')) is not bool:raise ValueError('跳题状态无效')
   if not row['skipped']:
    if any(type(row.get(k)) is not int or not 1<=row[k]<=5 for k in ['ratingA','ratingB']):raise ValueError('评分无效')
    if row.get('preference') not in ['A','B','差不多','都不合适']:raise ValueError('偏好选项无效')
    if any(row.get(k) not in ['有','无','不确定'] for k in ['errorsA','errorsB']):raise ValueError('错误判断无效')
    if ('有' in [row['errorsA'],row['errorsB']]) and not str(row.get('errorDetails','')).strip():raise ValueError('缺少错误理由')
    seconds=row.get('elapsedSeconds')
    if seconds is not None and (type(seconds) not in [int,float] or seconds<0):raise ValueError('耗时无效')
  accepted.append({'file':p.name,'teacher':teacher,'when':when,'records':records})
 except Exception as e:rejected.append({'file':p.name,'reason':str(e)})
latest={}
for file in sorted(accepted,key=lambda f:f['when']):
 for row in file['records']:latest[(file['teacher'],row['caseId'])]={'teacher':file['teacher'],'file':file['file'],**row}
rated=[r for r in latest.values() if not r['skipped']]
participants={r['teacher'] for r in rated}
attested={t['reviewerCode'] for t in confirmed['teachers'] if t.get('teamConfirmedRealCounselor') is True}
times=[r['elapsedSeconds'] for r in rated if r.get('elapsedSeconds') is not None]
summary={'packId':admin['packId'],'createdAt':datetime.datetime.now().astimezone().isoformat(),'status':'pending-real-reviews' if not rated else 'imported-awaiting-team-verification','selfDeclaredParticipants':len(participants),'teamConfirmedCounselors':len(participants&attested),'independentCases':len({r['caseId'] for r in rated}),'ratingRecords':len(rated),'skippedRecords':sum(r['skipped'] for r in latest.values()),'excludedTestFiles':test_files,'rejectedFiles':rejected,'preferences':{x:sum(r['preference']==x for r in rated) for x in ['A','B','差不多','都不合适']},'medianReportedSeconds':statistics.median(times) if times else None,'timeObservationCount':len(times),'efficiencyImprovement':None,'note':'本汇总不验证真实身份。真实辅导员人数须团队确认；计时不是对照试验，不推算节省比例。重复提交按老师+案例保留最新记录，不增加独立题数。','records':list(latest.values())}
name='表单验证-汇总.json' if folder.name=='表单验证' else '真实评审汇总.json'
(root/name).write_text(json.dumps(summary,ensure_ascii=False,indent=2),encoding='utf-8')
print(json.dumps({k:summary[k] for k in ['status','selfDeclaredParticipants','teamConfirmedCounselors','independentCases','ratingRecords','excludedTestFiles','rejectedFiles']},ensure_ascii=False))
