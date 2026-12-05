import test from 'node:test'
import assert from 'node:assert/strict'
import {createMemoryJobs} from './memory-jobs.js'
function fixture(){const actor={id:'c',role:'counselor',active:true},event={id:'e',type:'awaiting_confirm'},ticket={id:'t',studentId:'s',status:'awaiting_confirm',resolutionMode:'counselor-direct',timeline:[event]},account={enabled:true,hidden:[],audit:[],records:{}},db={users:[actor],tickets:[ticket],ticketMessages:[],consultMemory:{byCounselor:{c:account}}};let finish;const response=new Promise(r=>finish=r);const job=createMemoryJobs({db,save:()=>{},canAccess:u=>u.allowed!==false,isActive:u=>u.active!==false,select:()=>response});return {db,actor,ticket,event,account,job,finish}}
for(const [name,mutate] of [
 ['reopen',f=>{f.ticket.status='pending_review'}],
 ['new message',f=>f.db.ticketMessages.push({id:'new',ticketId:'t',text:'更正'})],
 ['hide and restore',f=>{f.account.audit.push({action:'hide'},{action:'restore'})}],
 ['disable and reenable',f=>{f.account.audit.push({action:'disable'},{action:'enable'})}],
 ['revoke relationship',f=>{f.actor.allowed=false}],
 ['inactive account',f=>{f.actor.active=false}],
 ['new resolution',f=>f.ticket.timeline.push({id:'e2',type:'awaiting_confirm'})]
])test('delayed selection invalidated by '+name,async()=>{const f=fixture();f.job.queueMemory(f.ticket,f.actor,f.event,'答复');await new Promise(setImmediate);mutate(f);f.finish({schema:3,status:'ready',eventId:'e',actions:['old']});await f.job.settled();assert.equal(f.account.records.t.status,'stale');assert.deepEqual(f.account.records.t.actions,[])})
test('unchanged context writes result',async()=>{const f=fixture();f.job.queueMemory(f.ticket,f.actor,f.event,'答复');f.finish({schema:3,status:'ready',eventId:'e',actions:[]});await f.job.settled();assert.equal(f.account.records.t.status,'ready')})
test('newer job cannot be overwritten',async()=>{const f=fixture();f.job.queueMemory(f.ticket,f.actor,f.event,'答复');const replacement={status:'ready',eventId:'later'};f.account.records.t=replacement;f.finish({status:'ready',eventId:'e'});await f.job.settled();assert.equal(f.account.records.t,replacement)})
