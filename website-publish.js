(function(root){
'use strict';
const channels=Object.freeze([
 Object.freeze({id:'jinan-website',name:'晉安官網',clinicId:'jin',url:'https://www.tainanrehab.com/time.html'}),
 Object.freeze({id:'yian-website',name:'毅安官網',clinicId:'yi',url:'https://www.ian-tainan.com/time.html'})
]);
const messages={SCHEDULE_INCOMPLETE:'班表尚有未公布或待確認診次，請完成後再發布。',AUTH_REQUIRED:'請先登入或重新登入。',CMS_RESPONSE_CONTRACT_UNVERIFIED:'此官網的自動發布尚未啟用。',
 SAVE_REQUIRED:'班表與雲端不一致，請儲存或重新載入後，再預覽發布。',STALE_BASELINE:'官網已由其他人更新，請重新預覽核對。',
 EXPIRED_APPROVAL:'預覽已超過五分鐘，請重新預覽。',BODY_TOO_LARGE:'圖片超過發布容量，請保留原圖並聯絡管理者。',
 MANUAL_CHECK_REQUIRED:'結果尚未確認，請查詢結果；不要再次發布。'};
async function request(channel,op,input,fetchImpl=root.fetch.bind(root)){
 const url='/api/website-publish?channel='+encodeURIComponent(channel)+(op==='status'?'&status=true':'');
 const read=op==='pointer'||op==='status';
 const response=await fetchImpl(url,{method:read?'GET':'POST',credentials:'same-origin',cache:'no-store',
  ...(read?{}:{headers:{'Content-Type':'application/json'},body:JSON.stringify({op,input})})});
 const result=await response.json();if(!response.ok||!result.ok){const error=Error(result.error||'MANUAL_CHECK_REQUIRED');error.definitive=['SAVE_REQUIRED','STALE_BASELINE','EXPIRED_APPROVAL','AUTH_REQUIRED','CMS_RESPONSE_CONTRACT_UNVERIFIED'].includes(error.message);throw error;}return result;
}
function mount({host,getSnapshot,preview,onUnauthorized,env=root,enabledChannels=channels.map(c=>c.id)}){
 const doc=env.document,records=new Map();let working=false,disposed=false;
 const section=doc.createElement('section');section.className='website-publish';
 const heading=doc.createElement('h2');heading.textContent='發布到官網';
 const note=doc.createElement('p');note.textContent=preview?'請先雲端登入，才能發布。':enabledChannels.length?'先儲存到雲端，再選擇官網預覽。確認後只更新所選官網，無須登入後台。':'儲存與發布分開操作。官網連接完成後，這裡會顯示預覽與確認發布按鈕。';
 section.append(heading,note);host.append(section);
 function button(label,fn){const b=doc.createElement('button');b.type='button';b.textContent=label;b.addEventListener('click',fn);return b;}
 function setMessage(record,value){record.message.textContent=value;}
 function refresh(){for(const r of records.values()){
  r.reset.hidden=r.phase!=='prepared'&&r.phase!=='published';
  r.reset.disabled=working;
  r.confirm.hidden=r.phase!=='prepared'&&r.phase!=='confirming';
  r.prepare.hidden=r.phase==='prepared'||r.phase==='published'||r.phase==='uncertain';
  r.prepare.disabled=preview||working||r.phase==='confirming'||r.phase==='uncertain'||r.phase==='published';
  r.confirm.disabled=preview||working||r.phase!=='prepared';r.check.disabled=preview||working;
 }}
 async function run(r,fn){if(working||disposed)return;working=true;refresh();try{await fn();}catch(e){if(!disposed&&e.message==='AUTH_REQUIRED')onUnauthorized?.();setMessage(r,messages[e.message]||'操作未完成，請核對連線與登入狀態。');}finally{working=false;if(!disposed)refresh();}}
 for(const channel of channels){
  if(!enabledChannels.includes(channel.id)){
   const pending=doc.createElement('article'),label=doc.createElement('h3'),status=doc.createElement('p');
   label.textContent=channel.name;
   status.textContent='尚未連接自動換圖，儲存班表不會更新此官網。';
   pending.className='website-pending';
   pending.append(label,status);section.append(pending);
   continue;
  }
  const card=doc.createElement('article'),title=doc.createElement('h3'),message=doc.createElement('p'),image=doc.createElement('img');
  title.textContent=channel.name;message.setAttribute('role','status');image.hidden=true;image.alt=channel.name+'待發布門診表';image.style.maxWidth='100%';
  const r={channel,message,image,phase:'idle',approval:null,objectUrl:null};records.set(channel.id,r);
  r.prepare=button('預覽發布內容',()=>run(r,async()=>{
   r.phase='idle';r.approval=null;
   setMessage(r,'正在核對雲端與產生官網圖片…');
   // Snapshot before any asynchronous work. getSnapshot rejects unsaved inputs.
   const source=getSnapshot(channel.clinicId);
   const baseline=await request(channel.id,'pointer',null,env.fetch.bind(env));
   const blob=await env.CalendarExport.png(source.image,env);
   const bytes=new Uint8Array(await blob.arrayBuffer());
   const digest=await env.crypto.subtle.digest('SHA-256',bytes);
   const pngSha256=Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');
   const pngDataUrl=await new Promise((resolve,reject)=>{const reader=new env.FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=reject;reader.readAsDataURL(blob);});
   const prepared=await request(channel.id,'prepare',{baseline:baseline.baseline,data:source.data,monthKey:source.image.month,pngDataUrl,pngSha256,targetPointerId:channel.id+'/current'},env.fetch.bind(env));
   if(prepared.status!=='PREPARED'||prepared.pngSha256!==pngSha256||prepared.targetPointerId!==channel.id+'/current')throw Error('MANUAL_CHECK_REQUIRED');
   if(disposed)return;
   if(r.objectUrl)env.URL.revokeObjectURL(r.objectUrl);r.objectUrl=env.URL.createObjectURL(blob);image.src=r.objectUrl;image.hidden=false;
   r.source=source;r.approval={approvalId:prepared.approvalId,nonce:prepared.nonce};r.phase='prepared';
   setMessage(r,source.image.month+'・'+(channel.clinicId==='jin'?'晉安':'毅安')+'在上方。請核對圖片，確認後才更新'+channel.name+'。');
  }));
  r.confirm=button('確認發布到'+channel.name,()=>run(r,async()=>{
   if(r.phase!=='prepared')return;
   const current=getSnapshot(channel.clinicId);
   if(!env.PublishCore.savedScheduleEqual(current.data,r.source.data)){r.phase='idle';throw Error('SAVE_REQUIRED');}
   // Durable pending binding before the first confirm. A lost response is never retried.
   const key='clinic-website-publish.pending.'+channel.id;
   env.sessionStorage.setItem(key,JSON.stringify(r.approval));
   r.phase='confirming';setMessage(r,'正在更新並驗證官網…');
   try{
    const result=await request(channel.id,'confirm',r.approval,env.fetch.bind(env));
    if(result.status!=='PUBLISHED')throw Error('MANUAL_CHECK_REQUIRED');
    r.phase='published';env.sessionStorage.removeItem(key);setMessage(r,'已更新'+channel.name+'，公開圖片驗證成功。');
   }catch(e){r.phase=e.definitive?'idle':'uncertain';if(e.definitive)env.sessionStorage.removeItem(key);throw e;}
  }));
  r.confirm.className='website-confirm';
  r.check=button('查詢官網結果',()=>run(r,async()=>{
   const key='clinic-website-publish.pending.'+channel.id;
   const pending=env.sessionStorage.getItem(key);
   if(pending){
    const result=await request(channel.id,'reconcile',JSON.parse(pending),env.fetch.bind(env));
    if(result.status!=='PUBLISHED')throw Error('MANUAL_CHECK_REQUIRED');
    env.sessionStorage.removeItem(key);r.phase='published';setMessage(r,'此筆發布已完成，公開圖片驗證成功。');return;
   }
   const result=await request(channel.id,'status',null,env.fetch.bind(env));
   if(result.current?.empty){setMessage(r,'此官網尚未設定第一張發布圖片。');return;}
   if(!result.current?.verified)throw Error('MANUAL_CHECK_REQUIRED');
   setMessage(r,'官網目前圖片已驗證'+(result.current.monthKey?'：'+result.current.monthKey:'')+'。');
  }));
  const reset=r.reset=button('準備另一版',()=>{if(working||r.phase==='uncertain'||r.phase==='confirming')return;r.phase='idle';r.approval=null;image.hidden=true;setMessage(r,'可重新預覽下一版；尚未發布。');refresh();});
  try{if(env.sessionStorage.getItem('clinic-website-publish.pending.'+channel.id)){r.phase='uncertain';setMessage(r,'有一筆發布結果尚待核對，請先查詢官網結果。');}}catch(_){setMessage(r,'瀏覽器無法保存發布紀錄，確認發布前需允許此功能。');}
  card.append(title,r.prepare,image,r.confirm,r.check,reset,message);section.append(card);
 }
 refresh();
 return {isBusy:()=>working,destroy(){disposed=true;for(const r of records.values())if(r.objectUrl)env.URL.revokeObjectURL(r.objectUrl);}};
}
const api={channels,request,mount};if(typeof module!=='undefined'&&module.exports)module.exports=api;root.WebsitePublish=api;
})(typeof globalThis!=='undefined'?globalThis:window);
