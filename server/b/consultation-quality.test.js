import test from 'node:test'
import assert from 'node:assert/strict'
import { campusProcedure } from '../campus-guidance.js'
import { specificClarification } from './consultation.js'
const user={educationLevel:'undergraduate'}
test('repair timing questions do not promise a deadline or assume an order exists',()=>{
 for(const text of ['宿舍空调坏了，多久能修？','维修肯定今天修好吗？','我今天提交了报修，几点有人来？']){
  const r=campusProcedure(text);assert.ok(r);assert.match(r.answer,/无法确认具体/);assert.match(r.answer,/如果已经提交/);assert.doesNotMatch(r.answer,/4\s*小时/)
 }
})
test('repair steps and followups do not invent a response deadline',()=>{
 for(const text of ['宿舍漏水','宿舍漏水已经报修了，还没接单','维修来过还是没解决']){const r=campusProcedure(text);assert.ok(r);assert.doesNotMatch(r.answer,/4\s*小时/)}
})
test('recognized student questions receive relevant limited guidance',()=>{
 assert.match(specificClarification('挂科两门，担心延毕'),/毕业条件/)
 assert.match(specificClarification('室友深夜吵闹，我想调宿'),/调宿/)
 assert.match(specificClarification('我能不能保证拿到助学金？'),/无法保证/)
 assert.match(specificClarification('心理咨询预约链接发我'),/无法核实/)
 assert.match(specificClarification('算了，问图书馆几点关门'),/图书馆/)
 assert.equal(specificClarification('其他问题'),null)
})