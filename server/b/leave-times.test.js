import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {leaveDateRange,mountLeaves} from './leaves.js';
test('short, half-day and cross-day leave intervals keep exact Shanghai times',()=>{
 const now=Date.parse('2026-12-03T00:00:00Z');
 for(const [start,end] of [['2026-12-04T08:00:00+08:00','2026-12-04T09:40:00+08:00'],['2026-12-04T14:00:00+08:00','2026-12-04T18:00:00+08:00'],['2026-12-04T08:00:00+08:00','2026-12-05T18:00:00+08:00']]){
  const range=leaveDateRange({startsAt:start,endsAt:end},now);assert.equal(Date.parse(range.startsAt),Date.parse(start));assert.equal(Date.parse(range.endsAt),Date.parse(end));
 }
 for(const body of [{startsAt:'bad',endsAt:'bad'},{startsAt:'2026-12-02T08:00:00+08:00',endsAt:'2026-12-04T18:00:00+08:00'},{startsAt:'2026-12-04T18:00:00+08:00',endsAt:'2026-12-04T14:00:00+08:00'}]) assert.throws(()=>leaveDateRange(body,now));
});
test('isolated leave API: overlap rejected, adjacent allowed, approval retained',async()=>{
 const student={id:'s',name:'Test Student',role:'student',educationLevel:'undergraduate',counselorIds:['c']};const counselor={id:'c',name:'Test Counselor',role:'counselor'};
 const db={users:[student,counselor]},state={};const app=express();app.use(express.json());app.use((req,res,next)=>{req.user=req.headers['x-test-role']==='c'?counselor:student;next()});mountLeaves(app,{db,state,save:()=>{},audit:()=>{}});
 const server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.once('listening',resolve));
 try {const url='http://127.0.0.1:'+server.address().port;let counter=0;const post=async(path,body,role='s')=>fetch(url+path,{method:'POST',headers:{'content-type':'application/json','x-test-role':role},body:JSON.stringify({...body,requestId:'isolated-test-'+(++counter)})});
 const start=Date.now()+86400000;const body={approverId:'c',startsAt:new Date(start).toISOString(),endsAt:new Date(start+3600000).toISOString(),reason:'Synthetic test'};
 let response=await post('/leaves',body);assert.equal(response.status,201);const {item}=await response.json();
 response=await post('/leaves',body);assert.equal(response.status,409);
 response=await post('/leaves',{...body,startsAt:body.endsAt,endsAt:new Date(start+7200000).toISOString()});assert.equal(response.status,201);
 response=await post('/leaves',{...body,approverId:'other'});assert.equal(response.status,403);
 response=await post('/leaves/'+item.id+'/decision',{action:'approved',note:'Synthetic approval',version:1},'c');assert.equal(response.status,200);assert.equal((await response.json()).item.status,'approved');
 }finally{await new Promise(resolve=>server.close(resolve))}
});
