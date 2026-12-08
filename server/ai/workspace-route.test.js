import test from 'node:test'
import assert from 'node:assert/strict'
import {chooseWorkspaceRoute,validAdvice} from './workspace-route.js'
for(const [question,id] of [
 ['材料收到没？','receipt'],['你可以陪我聊聊吗？','support'],['报修师傅出发了吗？','service'],
 ['综测公示期限怎么算？','policy'],['材料在草稿箱里能说送达吗？','unsent'],
 ['截止时间群里说是周五','unverified-deadline'],['我可以把原话转给别人吗？','privacy']
])test(question,()=>assert.equal(chooseWorkspaceRoute(question).id,id))
test('rejects unrelated receipt instructions',()=>assert.equal(validAdvice('建议先问清是否提交，再按实际环节处理。',{},''),false))
