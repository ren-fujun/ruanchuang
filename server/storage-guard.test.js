import test from 'node:test'
import assert from 'node:assert/strict'
import { storageGuard } from './storage-guard.js'

test('write acknowledgement flushes; failure returns 503 and quarantined reads are blocked', () => {
  let quarantined = false, calls = 0
  const guard = storageGuard({ storageStatus: () => ({quarantined}), flushPending: () => {calls++;quarantined=true;throw Error('secret path')} })
  const response = () => ({statusCode:200,status(code){this.statusCode=code;return this},json(body){this.body=body;return this}})
  const res = response();guard({path:'/api/tickets'},res,()=>res.json({item:'unconfirmed'}))
  assert.equal(calls,1);assert.equal(res.statusCode,503);assert.equal(res.body.code,'STORAGE_UNAVAILABLE');assert.equal(res.body.retrySafe,false)
  const read=response();guard({path:'/api/tickets'},read,()=>assert.fail('must not serve unconfirmed memory'));assert.equal(read.statusCode,503)
  let health=false;guard({path:'/api/health'},response(),()=>{health=true});assert.equal(health,true)
})
