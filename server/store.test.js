import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,writeFileSync,readFileSync,rmSync} from 'node:fs'
import {spawnSync} from 'node:child_process'
import path from 'node:path'
import os from 'node:os'

test('invalid data is preserved and startup fails', () => {
 const dir=mkdtempSync(path.join(os.tmpdir(),'zh-store-check-'))
 try {
  const file=path.join(dir,'store.json'), broken='{bad json'
  writeFileSync(file,broken)
  const child=spawnSync(process.execPath,['--input-type=module','-e',"import './server/store.js'"],{env:{...process.env,ZHIHUI_DATA_FILE:file},encoding:'utf8'})
  assert.notEqual(child.status,0)
  assert.equal(readFileSync(file,'utf8'),broken)
 } finally { rmSync(dir,{recursive:true,force:true}) }
})

test('valid JSON with incomplete structure is preserved', () => {
 const dir=mkdtempSync(path.join(os.tmpdir(),'zh-store-check-'))
 try {
  const file=path.join(dir,'store.json'), incomplete='{"tickets":[]}'
  writeFileSync(file,incomplete)
  const child=spawnSync(process.execPath,['--input-type=module','-e',"import './server/store.js'"],{env:{...process.env,ZHIHUI_DATA_FILE:file},encoding:'utf8'})
  assert.notEqual(child.status,0)
  assert.equal(readFileSync(file,'utf8'),incomplete)
 } finally { rmSync(dir,{recursive:true,force:true}) }
})

test('saveNow persists changes across a fresh process', () => {
 const dir=mkdtempSync(path.join(os.tmpdir(),'zh-store-check-'))
 try {
  const file=path.join(dir,'store.json')
  writeFileSync(file,JSON.stringify({users:[],tickets:[]}))
  const env={...process.env,ZHIHUI_DATA_FILE:file}
  const child=spawnSync(process.execPath,['--input-type=module','-e',"import {db,saveNow} from './server/store.js'; db.tickets.push({id:'test'}); saveNow()"],{env,encoding:'utf8'})
  assert.equal(child.status,0,child.stderr)
  const read=spawnSync(process.execPath,['--input-type=module','-e',"import {db} from './server/store.js'; process.stdout.write(db.tickets[0].id)"],{env,encoding:'utf8'})
  assert.equal(read.status,0,read.stderr)
  assert.equal(read.stdout,'test')
 } finally { rmSync(dir,{recursive:true,force:true}) }
})

test('normal exit and handled signals flush the pending debounce with metadata-only diagnostics', () => {
 for (const finish of ["process.exit(0)", "process.emit('SIGTERM')", "process.emit('SIGINT')"]) {
  const dir=mkdtempSync(path.join(os.tmpdir(),'zh-store-exit-'))
  try {
   const file=path.join(dir,'store.json'), diagnostics=path.join(dir,'events.jsonl')
   writeFileSync(file,JSON.stringify({users:[],tickets:[]}))
   const child=spawnSync(process.execPath,['--input-type=module','-e',`import {db,save} from './server/store.js'; db.tickets.push({id:'private-body-should-not-log'}); save(); ${finish}`],{env:{...process.env,ZHIHUI_DATA_FILE:file,ZHIHUI_STORE_DIAGNOSTICS:diagnostics},encoding:'utf8'})
   assert.equal(child.status,0,child.stderr)
   assert.equal(JSON.parse(readFileSync(file,'utf8')).tickets.length,1)
   const text=readFileSync(diagnostics,'utf8'), events=text.trim().split('\n').map(JSON.parse)
   assert.equal(text.includes('private-body'),false);assert.equal(text.includes(dir),false)
   assert.ok(events.some(e=>e.event==='write_start'));assert.ok(events.some(e=>e.event==='write_success'&&e.persistedRevision===1));assert.equal(events.at(-1).event,'process_exit')
  } finally {rmSync(dir,{recursive:true,force:true})}
 }
})

test('rename failure preserves old snapshot and reports only safe error code; recovery clears dirty state', () => {
 const dir=mkdtempSync(path.join(os.tmpdir(),'zh-store-failure-'))
 try {
  const file=path.join(dir,'store.json'), diagnostics=path.join(dir,'events.jsonl'), original=JSON.stringify({users:[],tickets:[]})
  writeFileSync(file,original)
  const source="import fs from 'node:fs';import assert from 'node:assert/strict';import {db,saveNow,storageStatus} from './server/store.js';const rename=fs.renameSync;fs.renameSync=()=>{throw Object.assign(Error('sensitive path and secret'),{code:'EACCES'})};db.tickets.push({id:'private'});assert.throws(saveNow,{code:'EACCES'});assert.equal(JSON.parse(fs.readFileSync(process.env.ZHIHUI_DATA_FILE,'utf8')).tickets.length,0);assert.equal(storageStatus().persistedRevision,0);fs.renameSync=rename;db.tickets=[];saveNow();assert.equal(storageStatus().lastErrorCode,null)"
  const child=spawnSync(process.execPath,['--input-type=module','-e',source],{env:{...process.env,ZHIHUI_DATA_FILE:file,ZHIHUI_STORE_DIAGNOSTICS:diagnostics},encoding:'utf8'})
  assert.equal(child.status,0,child.stderr)
  assert.equal(JSON.parse(readFileSync(file,'utf8')).tickets.length,0)
  const text=readFileSync(diagnostics,'utf8'), events=text.trim().split('\n').map(JSON.parse)
  assert.ok(events.some(e=>e.event==='write_failure'&&e.code==='EACCES'))
  assert.equal(text.includes('sensitive'),false);assert.equal(text.includes('private'),false)
 } finally {rmSync(dir,{recursive:true,force:true})}
})

test('debounced writes recover from a transient Windows rename EPERM', () => {
 const dir=mkdtempSync(path.join(os.tmpdir(),'zh-store-retry-'))
 try {
  const file=path.join(dir,'store.json')
  writeFileSync(file,JSON.stringify({users:[],tickets:[]}))
  const source="import fs from 'node:fs';import assert from 'node:assert/strict';import {db,save,storageStatus} from './server/store.js';const rename=fs.renameSync;let calls=0;fs.renameSync=(...args)=>{if(++calls===1)throw Object.assign(Error('locked'),{code:'EPERM'});return rename(...args)};db.tickets.push({id:'retry-fixture'});save();await new Promise(r=>setTimeout(r,250));assert.equal(calls,2);assert.equal(storageStatus().lastErrorCode,null);assert.equal(JSON.parse(fs.readFileSync(process.env.ZHIHUI_DATA_FILE,'utf8')).tickets[0].id,'retry-fixture')"
  const child=spawnSync(process.execPath,['--input-type=module','-e',source],{env:{...process.env,ZHIHUI_DATA_FILE:file},encoding:'utf8'})
  assert.equal(child.status,0,child.stderr)
 } finally {rmSync(dir,{recursive:true,force:true})}
})
