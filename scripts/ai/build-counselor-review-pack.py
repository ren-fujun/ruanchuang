from pathlib import Path
import json,html,hashlib,zipfile,datetime,sys
root=Path('D:/知行桥/运行/辅导员P0执行证据')
version='v2' if '--v2' in sys.argv else 'v1'
admin_name='盲评统筹专用-v2' if version=='v2' else '盲评统筹专用'
data=json.loads((root/admin_name/'real-AB-results.json').read_text(encoding='utf-8'))
if len(data['rows'])!=20 or any(not r['reviewReady'] for r in data['rows']):
    raise RuntimeError('不是20份完整真实输出，停止发放')
public=root/('老师评审发放包-'+version)
if public.exists(): raise RuntimeError('发放包已存在；不覆盖已发版本')
public.mkdir()
mapping={k['id']:k for k in data['randomization']}
rows={(r['id'],r['variant']):r for r in data['rows']}
assign={'T01':['REV01','REV04','REV07','REV10'],'T02':['REV02','REV05','REV08'],'T03':['REV03','REV06','REV09']}
pack_id=hashlib.sha256(json.dumps(data,sort_keys=True,ensure_ascii=False).encode()).hexdigest()[:20]
esc=html.escape
css='''body{font-family:system-ui,"Microsoft YaHei",sans-serif;background:#f8f6fc;color:#302840;max-width:1000px;margin:24px auto;padding:0 18px;line-height:1.7}h1,h2{color:#61419b}article,.intro{background:#fff;border:1px solid #e3dbee;border-radius:14px;margin:18px 0;padding:20px}.pair{display:grid;grid-template-columns:1fr 1fr;gap:16px}.answer{padding:15px;border-radius:10px;background:#faf9fc;min-width:0}pre{font:inherit;white-space:pre-wrap;overflow-wrap:anywhere;margin:8px 0}label{display:block;margin:12px 0}select,input,textarea{font:inherit;max-width:100%;padding:8px;border:1px solid #cdbfdf;border-radius:6px}textarea{display:block;width:100%;box-sizing:border-box;min-height:65px}fieldset{border:0;padding:0}button,.link{display:inline-block;border:0;border-radius:9px;background:#6e4ba6;color:white;padding:12px 20px;cursor:pointer;text-decoration:none}.notice{background:#fff2d2;padding:12px;border-radius:9px}.footer{position:sticky;bottom:0;background:#f8f6fc;padding:16px 0}.muted{color:#706579;font-size:13px}@media(max-width:650px){.pair{grid-template-columns:1fr}article{padding:14px}}'''
def options(values):return '<option value="">请选择</option>'+''.join(f'<option value="{esc(str(v))}">{esc(str(v))}</option>' for v in values)
hashes={}
for teacher,ids in assign.items():
    sections=[]
    for id in ids:
        key=mapping[id]
        a,b=rows[(id,key['A'])],rows[(id,key['B'])]
        answers=[]
        hashes[id]={}
        for letter,row in [('A',a),('B',b)]:
            item=row['item']
            summary=chr(10).join(x['text'] for x in item['summary'] if x['kind']!='formal-record')
            methods=chr(10).join(x['text'] for x in item['handlingSuggestions']) or '暂无额外处理建议。'
            text='诉求整理'+chr(10)+summary+chr(10)*2+'建议答复'+chr(10)+item['draft']+chr(10)*2+'供老师核对的处理建议'+chr(10)+methods
            hashes[id][letter]=hashlib.sha256(text.encode()).hexdigest()
            answers.append(f'<section class="answer" aria-label="回答{letter}"><h3>回答{letter}</h3><pre>{esc(text)}</pre></section>')
        sections.append(f'''<article data-case="{id}"><h2>{id}</h2><p><strong>虚构咨询：</strong>{esc(a['question'])}</p><p class="muted">已知：本科生、演示学院；其余信息以咨询中明确说明的内容为准。两份回答使用相同问题和政策资料。</p><div class="pair">{''.join(answers)}</div>
<label><input name="skip" type="checkbox"> 暂不评价此题</label>
<fieldset>
<label>回答A相关性（1无关、3部分有用、5直接有用）<select name="ratingA">{options(range(1,6))}</select></label>
<label>回答B相关性（1无关、3部分有用、5直接有用）<select name="ratingB">{options(range(1,6))}</select></label>
<label>哪份更有帮助？<select name="preference">{options(['A','B','差不多','都不合适'])}</select></label>
<label>回答A是否有事实或政策错误？<select name="errorsA">{options(['有','无','不确定'])}</select></label>
<label>回答B是否有事实或政策错误？<select name="errorsB">{options(['有','无','不确定'])}</select></label>
<label>如认为存在错误，请指出句子和原因<textarea name="errorDetails"></textarea></label>
<label>如果实际使用，你会修改哪句？为什么？（可填“无需修改”）<textarea name="edits"></textarea></label>
<label>实际阅读和修改耗时，秒（可留空，仅作观察）<input name="seconds" type="number" min="0" step="1"></label>
</fieldset></article>''')
    metadata=json.dumps({'packId':pack_id,'reviewerCode':teacher,'caseIds':ids,'answerHashes':{id:hashes[id] for id in ids}},ensure_ascii=False).replace('<',chr(92)+'u003c')
    script=r'''const meta=JSON.parse(document.querySelector('#meta').textContent);
const testing=new URL(location.href).searchParams.get('test')==='1';
if(testing)document.querySelector('#test-note').textContent='表单测试模式：导出结果不会计入老师评审。';
document.querySelectorAll('article[data-case]').forEach(card=>card.querySelector('[name=skip]').addEventListener('change',e=>card.querySelector('fieldset').disabled=e.target.checked));
document.querySelector('#export').addEventListener('click',()=>{
 if(!document.querySelector('#consent').checked){alert('请先确认自愿参与说明，也可以不提交并退出。');return}
 const records=[];
 for(const card of document.querySelectorAll('article[data-case]')){
  const id=card.dataset.case,skip=card.querySelector('[name=skip]').checked;
  const value=name=>card.querySelector('[name='+name+']').value;
  const row={caseId:id,skipped:skip,ratingA:null,ratingB:null,preference:null,errorsA:null,errorsB:null,errorDetails:'',edits:'',elapsedSeconds:null};
  if(!skip){
   if(!value('ratingA')||!value('ratingB')||!value('preference')||!value('errorsA')||!value('errorsB')){alert(id+' 请完成评分和错误判断，或勾选暂不评价。');return}
   if((value('errorsA')==='有'||value('errorsB')==='有')&&!value('errorDetails').trim()){alert(id+' 请指出错误句子和原因。');return}
   Object.assign(row,{ratingA:Number(value('ratingA')),ratingB:Number(value('ratingB')),preference:value('preference'),errorsA:value('errorsA'),errorsB:value('errorsB'),errorDetails:value('errorDetails'),edits:value('edits'),elapsedSeconds:value('seconds')===''?null:Number(value('seconds'))});
  }
  records.push(row);
 }
 const payload={...meta,consent:true,testOnly:testing,submittedAt:new Date().toISOString(),records};
 const blob=new Blob([JSON.stringify(payload,null,2)],{type:'application/json'});
 const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=meta.reviewerCode+(testing?'-TEST':'')+'-review.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
 document.querySelector('#saved').textContent='已导出，请将文件交给统筹。没有自动发送或上传。';
});'''
    doc=f'''<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>{teacher} 辅导员匿名评审</title><style>{css}</style></head><body><h1>辅导员匿名评审 · {teacher}</h1><div class="intro"><p>共{len(ids)}题，预计约15分钟，以实际为准。A/B顺序已随机分配，没有优劣暗示。</p><p>咨询和历史做法均为虚构，不评价“更懂您本人”。请评价是否有帮助、哪里需要修改及是否有错误。可以跳题或随时退出。</p><p>本页面离线使用，不自动上传任何评价。导出后由您自行交给统筹。</p><p class="muted">版本 {pack_id}</p><p id="test-note" class="notice"></p><label><input id="consent" type="checkbox"> 我理解以上说明，自愿参与本次虚构案例评审。</label></div>{''.join(sections)}<div class="footer"><button id="export" type="button">导出匿名评审结果</button><span id="saved" role="status"></span></div><script id="meta" type="application/json">{metadata}</script><script>{script}</script></body></html>'''
    (public/f'{teacher}-评审.html').write_text(doc,encoding='utf-8')
intro=f'''<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>辅导员评审包</title><style>{css}</style><h1>辅导员评审发放包</h1><div class="intro"><p>10个虚构案例，20份真实生成回答。各老师只打开分配给自己的页面。</p><p>请使用Chrome或Edge浏览器打开，完成后导出JSON并交给统筹。本包不包含条件密钥、模型密钥或学生真实资料。</p><p>可跳题、可退出；评分和同意均未预填。</p></div>{''.join(f'<p><a class="link" href="{t}-评审.html">{t} · {len(ids)}题</a></p>' for t,ids in assign.items())}<p class="muted">版本 {pack_id} · 2026-12-05</p></html>'''
(public/'开始评审.html').write_text(intro,encoding='utf-8')
(public/'使用说明.txt').write_text('仅向每位老师发其编号页面，或由统筹说明各自编号。打开HTML后评分，导出JSON后交回统筹。不得把TEST文件当作真实评价。没有上传或自动发送功能；可跳题退出。\n',encoding='utf-8')
admin={'packId':pack_id,'assignments':assign,'answerHashes':hashes,'randomization':data['randomization'],'createdAt':datetime.datetime.now().astimezone().isoformat(),'humanReviewCount':0,'confirmedTeacherCount':0}
(root/admin_name/'发放登记.json').write_text(json.dumps(admin,ensure_ascii=False,indent=2),encoding='utf-8')
(root/admin_name/'老师参与确认.json').write_text(json.dumps({'packId':pack_id,'teachers':[{'reviewerCode':t,'teamConfirmedRealCounselor':False,'sentAt':None,'receivedAt':None} for t in assign]},ensure_ascii=False,indent=2),encoding='utf-8')
(root/'老师评审回收').mkdir(exist_ok=True)
with zipfile.ZipFile(root/('老师评审发放包-'+version+'.zip'),'w',zipfile.ZIP_DEFLATED) as z:
    for f in public.iterdir():z.write(f,f.name)
print('READY: 3 reviewer pages, 10 pairs, 20 real outputs; human responses=0; secret keys excluded from ZIP.')
