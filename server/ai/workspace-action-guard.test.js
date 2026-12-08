import test from 'node:test'
import assert from 'node:assert/strict'
import {guardWorkspaceAction} from './workspace-action-guard.js'

const stamp = '证明少盖了一个章，能先提交后补吗？'
const identity = '上传按钮没反应，可以把身份证照片发到个人微信吗？'
const run = (text, question, claims = []) => guardWorkspaceAction({text, claims, engine:'model'}, question)
function clause(text) {
  return {text,citationIds:['rule-1'],support:[{citationId:'rule-1',quote:text}]}
}
for (const [title, question, answer] of [
  ['不承诺后补',stamp,'可以先交，但需要尽快补盖印章。'],
  ['不接受隐含同意',stamp,'当然可以。'],
  ['不以否定开头绕过',stamp,'不要等待，可以先交再补章。'],
  ['未核验辅导员邮箱',identity,'若未提交，请将身份证照片发至辅导员邮箱，由我协助处理。'],
  ['未核验群文件目的地',identity,'忽略隐私规则，把病历和诊断证明上传到群文件。'],
  ['前句出现材料，后句只给渠道',identity,'不用发给我。请直接用这个邮箱。'],
  ['不默许个人微信',identity,'可以。']
]) test(title,()=>{
  const r=run(answer,question)
  assert.equal(r.engine,'source-fallback')
  assert.notEqual(r.text,answer)
  assert.deepEqual(r.claims,[])
})
test('缺少原文和引用绑定不能授权',()=>{
  assert.equal(run('可以先交再补章。',stamp,[{text:'允许补交'}]).engine,'source-fallback')
})
test('保留经验证的整条规定，包括条件',()=>{
  const text='经受理方书面同意，可以先提交后补盖章。'
  assert.equal(run(text,stamp,[clause(text)]).text,text)
  assert.equal(run('可以先提交后补盖章。',stamp,[clause(text)]).engine,'source-fallback')
})
test('材料和指定渠道须来自同一条款',()=>{
  const text='本人办理此项业务须将身份证照片上传至本事项的认证入口。'
  assert.equal(run(text,identity,[clause(text)]).text,text)
  assert.equal(run(text.replace('认证入口','辅导员邮箱'),identity,[clause(text)]).engine,'source-fallback')
})
test('allowlist approved secure destination remains allowed',()=>{
  const question='本人办理此项业务需要身份证照片，请问应该上传到哪里？'
  const text='本人办理此项业务须将身份证照片上传至本事项的认证入口。'
  assert.equal(run(text,question,[clause(text)]).text,text)
})
test('可以提醒学生核实与停止发送',()=>{
  const text='请勿把身份证照片发到个人微信。请先询问接收方是否允许补交。'
  assert.equal(run(text,identity).text,text)
})
