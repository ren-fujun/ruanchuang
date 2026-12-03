import test from 'node:test'
import assert from 'node:assert/strict'
import express from 'express'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {mountRepairRoutes} from './repair-routes.js'
import {normalizeRepairImages} from './repair-images.js'
const bytes=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=','base64')
const image={name:'现场.png',type:'image/png',dataUrl:'data:image/png;base64,'+bytes.toString('base64')}
test('image validation rejects forged formats, excessive count and size',()=>{
 assert.equal(normalizeRepairImages([image])[0].bytes,bytes.length)
 for(const invalid of [[{...image,type:'image/svg+xml'}],[{...image,dataUrl:'data:image/png;base64,'+Buffer.from('<html>invalid</html>').toString('base64')}],Array(4).fill(image),[{...image,dataUrl:'data:image/png;base64,'+Buffer.alloc(1024*1024+1).toString('base64')}]])assert.throws(()=>normalizeRepairImages(invalid))
})
test('actual repair HTTP stores original image, gates access, preserves retry and reload',async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'repair-images-')),file=path.join(dir,'db.json');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
 let db={repairs:[],notifications:[],users:[{id:'s',name:'合成学生',role:'student',campus:'主校区'},{id:'other',name:'另一学生',role:'student',campus:'主校区'},{id:'staff',role:'logistics',repairScopes:['主校区']}]}
 const start=async()=>{const app=express();app.use(express.json({limit:'6mb'}));mountRepairRoutes(app,{db,save:()=>fs.writeFileSync(file,JSON.stringify(db)),requireAuth:(req,res,next)=>{req.user=db.users.find(u=>u.id===req.headers['x-user']);return req.user?next():res.sendStatus(401)}});const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));return server}
 let server=await start();t.after(()=>server.close())
 const call=async(route,who='s',body)=>fetch('http://127.0.0.1:'+server.address().port+'/api/repairs'+route,{method:body?'POST':'GET',headers:{'content-type':'application/json','x-user':who},...(body?{body:JSON.stringify(body)}:{})})
 const body={repairType:'水电',location:'本部校区一栋101',description:'合成故障说明',requestId:'images-once',images:[image],requireCampusInLocation:true}
 assert.equal((await call('','s',{...body,location:'一栋101'})).status,400);assert.equal(db.repairs.length,0)
 assert.equal((await call('','s',{...body,images:[{...image,type:'image/svg+xml'}]})).status,400);assert.equal(db.repairs.length,0)
 const created=await call('','s',body);assert.equal(created.status,201);const r=(await created.json()).repair;assert.equal(r.images.length,1);assert.equal(r.images[0].base64,undefined)
 const url='/'+r.id+'/images/'+r.images[0].id
 const picture=await call(url);assert.equal(picture.status,200);assert.equal(picture.headers.get('cache-control'),'no-store');assert.deepEqual(Buffer.from(await picture.arrayBuffer()),bytes)
 assert.equal((await call(url,'other')).status,403);assert.equal((await call(url,'staff')).status,200)
 assert.equal((await call('','s',body)).status,200);assert.equal(db.repairs.length,1)
 assert.equal((await call('','s',{...body,description:'不同的故障说明'})).status,409)
 const listing=await (await call('')).json();assert.ok(!JSON.stringify(listing).includes(bytes.toString('base64')))
 await new Promise(r=>server.close(r));db=JSON.parse(fs.readFileSync(file));server=await start();assert.deepEqual(Buffer.from(await (await call(url)).arrayBuffer()),bytes)
})
