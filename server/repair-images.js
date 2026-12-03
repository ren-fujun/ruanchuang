import crypto from 'node:crypto'
import {RepairWorkflowError} from './repair-workflow.js'
const fail=message=>{throw new RepairWorkflowError(message,400)}
export function normalizeRepairImages(images){
 if(images===undefined)return []
 if(!Array.isArray(images)||images.length>3)fail('最多上传3张图片。')
 return images.map(image=>{
  if(!image||typeof image.name!=='string'||!image.name.trim()||image.name.length>120||!['image/jpeg','image/png','image/webp'].includes(image.type)||typeof image.dataUrl!=='string'||image.dataUrl.length>1400000)fail('图片信息无效，请选择1MB以内的JPG、PNG或WebP图片。')
  const match=image.dataUrl.match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/]+={0,2})$/)
  if(!match||match[1]!==image.type)fail('图片格式无效。')
  const bytes=Buffer.from(match[2],'base64')
  if(!bytes.length||bytes.length>1024*1024||bytes.toString('base64')!==match[2])fail('图片编码无效或超过1MB。')
  const valid=image.type==='image/png'?bytes.length>=24&&bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))&&bytes.toString('ascii',12,16)==='IHDR':image.type==='image/jpeg'?bytes.length>=5&&bytes[0]===255&&bytes[1]===216&&bytes[2]===255&&bytes.at(-2)===255&&bytes.at(-1)===217:bytes.length>=16&&bytes.toString('ascii',0,4)==='RIFF'&&bytes.toString('ascii',8,12)==='WEBP'&&bytes.readUInt32LE(4)+8===bytes.length
  if(!valid)fail('文件内容与图片格式不匹配。')
  return {id:crypto.randomUUID(),name:image.name.trim(),type:image.type,bytes:bytes.length,base64:match[2]}
 })
}
export const publicRepairImages=images=>(images||[]).map(({id,name,type,bytes})=>({id,name,type,bytes}))
