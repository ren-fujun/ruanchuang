import test from 'node:test'
import assert from 'node:assert/strict'
import {occursInWeek} from './schedule-weeks.ts'
test('teaching weeks respect ranges, lists, parity and mixed segments',()=>{
 for(const [text,week,want] of [['1—16周',1,true],['1—16周',17,false],['2-16双周',3,false],['2-16双周',4,true],['1-9周(单)',2,false],['1、3、5周',3,true],['1、3、5周',2,false],['1-8单周,10-16双周',12,true],['第1至8周',9,false],['每周',20,true],['单周',6,false],['待确认',1,null],['1-16周及其他',1,null],['16-1周',3,null]])assert.equal(occursInWeek(text,week),want,text)
})
