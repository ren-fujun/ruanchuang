import test from 'node:test'
import assert from 'node:assert/strict'
import {extractTicketMemory} from './ai/consult-memory.js'
const ticket={id:'t1',studentId:'s1',title:'综测材料',description:'综测材料问题',timeline:[{id:'e1',type:'awaiting_confirm'}]}
test('extracts teacher reply separately from recorded actions and uses latest correction',()=>{const card=extractTicketMemory({ticket,counselorId:'c1',eventId:'e1',at:'2026',messages:[{id:'m1',ticketId:'t1',seq:1,senderId:'s1',text:'更正：助学金材料的问题'},{id:'m2',ticketId:'t1',seq:2,senderId:'c1',text:'建议核对当期政策，电话13800138000'},{id:'m3',ticketId:'t1',seq:3,senderId:'s1',text:'请核对材料'}]});assert.equal(card.facet,'助学金');assert.equal(card.status,'ready');assert.deepEqual(card.actions,[]);assert.equal(card.replyPoints[0].ref.id,'m2');assert.doesNotMatch(JSON.stringify(card),/13800138000/);assert.equal(card.outcome,'辅导员认为已解决')})
test('insufficient data does not fabricate methods',()=>{const c=extractTicketMemory({ticket,counselorId:'c1',eventId:'e1',at:'2026',messages:[]});assert.equal(c.status,'insufficient');assert.deepEqual(c.replyPoints,[])})
