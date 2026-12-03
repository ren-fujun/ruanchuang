import {useEffect,useState} from 'react'
import {getToken} from '../../lib/api'
type Image={id:string;name:string;type:string;bytes:number}
export function RepairImageGallery({repairId,images=[]}:{repairId:string;images?:Image[]}){
 const [items,setItems]=useState<{url:string;name:string}[]>([]),[error,setError]=useState('')
 const key=images.map(i=>i.id).join(',')
 useEffect(()=>{let active=true;const urls:string[]=[];const controller=new AbortController();setItems([]);setError('');if(!images.length)return
 Promise.all(images.map(async image=>{const response=await fetch('/api/repairs/'+encodeURIComponent(repairId)+'/images/'+encodeURIComponent(image.id),{headers:{Authorization:'Bearer '+getToken()},cache:'no-store',signal:controller.signal});if(!response.ok)throw Error('图片暂不可用，请刷新重试。');const blob=await response.blob();if(!['image/png','image/jpeg','image/webp'].includes(blob.type))throw Error('图片格式无效。');const url=URL.createObjectURL(blob);urls.push(url);if(!active)URL.revokeObjectURL(url);return {url,name:image.name}})).then(result=>{if(active)setItems(result)}).catch(e=>{if(active)setError(e.message)})
 return()=>{active=false;controller.abort();urls.forEach(url=>URL.revokeObjectURL(url))}
 },[repairId,key])
 if(!images.length)return null
 return <section className="repair-image-gallery"><h3>现场图片</h3>{error&&<p role="alert">{error}</p>}<div className="repair-photo-grid">{items.map((image,i)=><a href={image.url} target="_blank" rel="noreferrer" key={i}><img src={image.url} alt={image.name}/></a>)}</div></section>
}
