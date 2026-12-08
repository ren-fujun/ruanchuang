import test from 'node:test';import assert from 'node:assert/strict';import {workspaceFacts} from './workspace-assistant.js';import {answerPlan} from './answer-plan.js';
const a=text=>answerPlan(workspaceFacts(text));
test('a no-receipt message uses the known submission rather than a generic inquiry',()=>{const r=a('综测材料已经提交，没有回执，帮我写给接收老师的询问消息。');assert.equal(r.task,'message-draft');assert.match(r.core,/提交/);assert.match(r.core,/收到/) });
test('two-sentence and short inquiry draft requests remain drafts',()=>{for(const text of ['综测材料已提交，写两句话问是否缺项。','贷款材料已经交出，只想问收到没有，请给个简短询问草稿。']){const r=a(text);assert.equal(r.task,'message-draft');assert.match(r.core,/老师您好/);assert.match(r.core,/收到|缺项|补充/)}});
test('accepted and submitted wording is recognized without inventing approval',()=>{const r=a('综测已经受理但没有结果，下一步先核对什么？');assert.equal(r.intent,'approval-status');assert.match(r.core,/不等于/)});
test('current handling stage retains receipt context',()=>{const r=a('综测已交材料且有回执，我只想核对当前办理环节。');assert.equal(r.intent,'approval-status');assert.match(r.next,/回执/)});
test('explicit correction to unsubmitted gets a direct acknowledgement',()=>{const r=a('综测材料已交。更正：材料尚未提交，请别按已经提交来答。');assert.match(r.core,/尚未提交/)});
test('request not to draft is not turned into a draft',()=>{const r=a('不要帮我写消息，请给我核对综测收件的下一步。');assert.notEqual(r.task,'message-draft')});

test('request not to fabricate submitted status cannot overwrite the actual negative',()=>{const f=workspaceFacts('综测材料目前未提交，请不要替我说已经交了。');assert.equal(f.plan.submitted,false);assert.match(a('综测材料目前未提交，请不要替我说已经交了。').core,/未提交/)});
test('postposed receipt statement is retained as reported and used in stage checking',()=>{const f=workspaceFacts('综测已经提交，回执也保留了，现在要确认办到哪一步。');assert.equal(f.plan.hasReceipt,true);assert.match(a(f.text).next,/回执/)});

test('a receipt is acknowledged without inventing submission or approval',()=>{const facts=workspaceFacts('综测回执保留好了，我想了解当前办理环节。');assert.equal(facts.plan.submitted,false);const r=answerPlan(facts);assert.match(r.core,/回执/);assert.doesNotMatch(r.core,/材料已提交|已经审批通过/);assert.match(r.next,/回执/)});
