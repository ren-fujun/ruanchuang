import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {mountB} from './b/routes.js';
const header='studentId,course,mentorId,counselorId';
async function fixture(run){
 const users=[{id:'a',role:'academic',college:'甲',academicStudentIds:['s1','s2']},{id:'c',role:'counselor',college:'甲',studentIds:['s1','s2']},{id:'m',role:'mentor',college:'甲'},...['s1','s2'].map(id=>({id,role:'student',name:id,college:'甲',counselorIds:['c']})),{id:'outsider',role:'academic',college:'甲',academicStudentIds:['s1']}];
 const db={users,b:{cases:[],knowledge:[],conversations:[],audit:[]},notifications:[]};const app=express();app.use(express.json());mountB(app,{db,save(){},requireAuth(req,res,next){req.user=users.find(u=>u.id===req.headers.actor);next()},modelFor(){}});const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
 const call=async(path,body,actor='a')=>{const r=await fetch('http://127.0.0.1:'+server.address().port+'/api/b'+path,{method:body?'POST':'GET',headers:{actor,'content-type':'application/json'},body:body?JSON.stringify(body):undefined});return {status:r.status,data:await r.json()}};
 try{await run(db,call)}finally{await new Promise(r=>server.close(r))}
}
const finalBody={term:'2026-2027-1',phase:'final',source:'虚构期末成绩名单',csv:header+'\ns1,高数,m,c\ns2,高数,m,c'};
async function submit(call,body,id){const p=await call('/exam-rosters/preview',body);assert.equal(p.status,200,JSON.stringify(p));return call('/exam-rosters',{...body,fingerprint:p.data.fingerprint,requestId:id})}
test('final contact and makeup reconcile one continuous case, retain history, re-alert and idempotency',()=>fixture(async(db,call)=>{
 const f=await submit(call,finalBody,'final-request-1');assert.equal(f.status,201);assert.equal(db.b.cases.length,2);const first=db.b.cases[0];assert.equal(first.examCycle.needsContact,true);
 await call('/cases/'+first.id+'/contact-note',{version:1,contacted:true,text:'已联系，约定准备补考。',requestId:'contact-first'},'c');assert.equal(first.examCycle.needsContact,false);
 const body={term:finalBody.term,phase:'makeup',baseId:f.data.item.id,complete:true,source:'虚构完整补考未通过名单',csv:header+'\ns1,高数,m,c'};
 const preview=await call('/exam-rosters/preview',body);assert.deepEqual(preview.data.counts,{created:0,reminded:1,archived:1});assert.equal(first.examCycle.phase,'final');
 const payload={...body,fingerprint:preview.data.fingerprint,requestId:'makeup-request-1'};assert.equal((await call('/exam-rosters',payload)).status,201);assert.equal((await call('/exam-rosters',payload)).status,201);
 assert.equal(db.b.cases.length,2);assert.equal(first.examCycle.needsContact,true);assert.equal(first.examCycle.phase,'makeup');assert.equal(first.records.filter(r=>r.type==='contact_note').length,1);assert.equal(db.b.cases[1].status,'completed');assert.equal(db.b.cases[1].result.value,'passed');
 const contact=await call('/cases/'+first.id+'/contact-note',{version:first.version,contacted:true,text:'已再次联系，核对本次补考问题。',requestId:'contact-second'},'c');assert.equal(contact.status,200);assert.equal(first.examCycle.needsContact,false);
}));
test('incomplete/foreign/duplicate/stale lists never clear cases; empty complete makeup list archives all',()=>fixture(async(db,call)=>{
 assert.equal((await call('/exam-rosters/preview',finalBody,'c')).status,403);const f=await submit(call,finalBody,'final-request-2');assert.equal((await call('/exam-rosters/preview',finalBody)).status,409);
 const body={term:finalBody.term,phase:'makeup',baseId:f.data.item.id,source:'完整正式补考结果',csv:header};
 assert.equal((await call('/exam-rosters/preview',body)).status,400);assert.equal((await call('/exam-rosters/preview',{...body,complete:true},'outsider')).status,403);
 const p=await call('/exam-rosters/preview',{...body,complete:true});assert.equal(p.data.counts.archived,2);db.b.cases[0].version++;
 assert.equal((await call('/exam-rosters',{...body,complete:true,fingerprint:p.data.fingerprint,requestId:'stale-request'})).status,409);assert.ok(db.b.cases.every(c=>!c.examCycle.archived));
 const done=await submit(call,{...body,complete:true},'empty-request');assert.equal(done.status,201);assert.ok(db.b.cases.every(c=>c.examCycle.archived));
}));
test('out-of-batch courses, wrong term and revoked relations cannot update or archive anything',()=>fixture(async(db,call)=>{
 const f=await submit(call,finalBody,'scope-final-request');const body={term:finalBody.term,phase:'makeup',baseId:f.data.item.id,source:'正式结果',complete:true,csv:header+'\ns1,英语,m,c'};
 assert.equal((await call('/exam-rosters/preview',body)).status,400);assert.equal((await call('/exam-rosters/preview',{...body,term:'另一学期',csv:header})).status,403);
 db.users.find(u=>u.id==='c').studentIds=['s1'];assert.equal((await call('/exam-rosters/preview',{...body,csv:header})).status,403);assert.ok(db.b.cases.every(c=>c.status==='pending_contact'));
}));
test('worklist reminders follow current exam round and contact records remain private',()=>fixture(async(db,call)=>{
 const {counselorWorklist}=await import('./counselor-worklist.js');const f=await submit(call,finalBody,'worklist-final');const c=db.users.find(u=>u.id==='c'),item=db.b.cases[0];
 assert.equal(counselorWorklist(db,c,[]).items.filter(x=>x.kind==='academic').length,2);
 await call('/cases/'+item.id+'/contact-note',{version:item.version,contacted:false,text:'本次电话未接，稍后再联系。',requestId:'worklist-no-answer'},'c');assert.equal(item.examCycle.needsContact,true);
 await call('/cases/'+item.id+'/contact-note',{version:item.version,contacted:true,text:'已联系，约定核对复习进度。',requestId:'worklist-contact'},'c');assert.equal(counselorWorklist(db,c,[]).items.filter(x=>x.kind==='academic').length,1);
 const visible=await call('/cases',undefined,'a');assert.ok(!visible.data.items[0].records.some(r=>r.text?.includes('复习进度')));
 const makeup=await submit(call,{phase:'makeup',term:finalBody.term,source:'补考正式结果',baseId:f.data.item.id,complete:true,csv:header+'\ns1,高数,m,c'},'worklist-makeup');assert.equal(makeup.status,201);
 const reminders=counselorWorklist(db,c,[]).items.filter(x=>x.kind==='academic');assert.equal(reminders.length,1);assert.equal(reminders[0].id,item.id);assert.match(reminders[0].reason,/补考/);
}));
