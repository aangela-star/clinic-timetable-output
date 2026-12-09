const {parsePngDataUrl,parseWebsitePngDataUrl} = require('./publish-contract');
const {readBounded}=require('./publish-http');
const {createHash} = require('node:crypto');
const {savedScheduleEqual,scheduleFacts,reconcilePublishOutcome} = require('../publish-core');
const MAX_BODY_BYTES=3500000, MAX_PNG_BYTES=2500000;
const hash=b=>createHash('sha256').update(b).digest('hex');
function createAdapter({enabled=false,store,readSchedule,executorId='vercel-publish-v1',mock=false,publicRead,checkPage,targetPointerId='jinan-website/current'}={}) {
  async function verify(result) {
    async function record(status) {
      if(['MUTATING','CONSUMED'].includes(result.job?.status)){
        try{
          const saved=await store.call('recordResult',{approvalId:result.job.approvalId,nonce:result.job.nonce,
            session:result.job.session,executorId:result.job.executorId,resultStatus:status});
          if(saved.status!=='RECORDED')return {status:'MANUAL_CHECK_REQUIRED'};
        }catch(_){return {status:'MANUAL_CHECK_REQUIRED'};}
      }
      return {status,...(status==='PUBLISHED'?{mock}:{})};
    }
    if(result.status!=='RECONCILE')return result;
    const j=result.job;
    for(let i=0;i<3;i++) {
      try {
        const p=await store.call('pointer');
        const bytes=await store.bytes(j.blobId);
        const current=await publicRead();
        const after=await store.call('pointer');
        if(reconcilePublishOutcome(j,{...p,verifiedSha256:hash(bytes)}).status==='PUBLISHED' && reconcilePublishOutcome(j,{...after,verifiedSha256:hash(current)}).status==='PUBLISHED' && after.pointerEtag===p.pointerEtag) return record('PUBLISHED');
      }catch(_){}
      if(i<2)await new Promise(r=>setTimeout(r,20*(i+1)));
    }
    return record('MANUAL_CHECK_REQUIRED');
  }
  return {async handle(op,input,session) {
    if(!enabled)return {status:'CMS_RESPONSE_CONTRACT_UNVERIFIED'};
    if(checkPage && ['pointer','prepare','confirm'].includes(op)){try{await checkPage();}catch(_){return {status:'MANUAL_CHECK_REQUIRED'};}}
    if(op==='status'){
      const before=await store.call('pointer');
      if(!before.pngSha256)return {status:'CURRENT',current:{targetPointerId,empty:true}};
      const bytes=await publicRead(),after=await store.call('pointer');
      if(before.pointerEtag!==after.pointerEtag||hash(bytes)!==after.pngSha256)return {status:'MANUAL_CHECK_REQUIRED'};
      return {status:'CURRENT',current:{targetPointerId,monthKey:after.monthKey||null,publishedAt:after.publishedAt||null,pngSha256:after.pngSha256,verified:true}};
    }
    if(op==='pointer')return {status:'BASELINE',baseline:await store.call('pointer'),mock};
    if(op==='prepare') {
      if(!input || Object.keys(input).sort().join(',')!=='baseline,data,monthKey,pngDataUrl,pngSha256,targetPointerId' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(input.monthKey))return {status:'INVALID_REQUEST'};
      if(input.targetPointerId!==targetPointerId)return {status:'INVALID_REQUEST'};
      if(input.data?.calendarVersion===1&&input.data.calendar?.currentMonth!==input.monthKey)return {status:'INVALID_REQUEST'};
      if(typeof input.data?.title!=='string'||!input.data.title.trim()||input.data.title.length>100||/[\u0000-\u001f\u007f-\u009f]/.test(input.data.title))return {status:'INVALID_REQUEST'};
      if(typeof input.pngDataUrl!=='string'||input.pngDataUrl.length>Math.ceil(MAX_PNG_BYTES/3)*4+22)return {status:'BODY_TOO_LARGE'};
      const {png}=(input.data?.calendarVersion===1?parseWebsitePngDataUrl:parsePngDataUrl)(input.pngDataUrl);
      if(hash(png)!==input.pngSha256)return {status:'INVALID_PNG'};
      if(!savedScheduleEqual(input.data,await readSchedule(input.monthKey)))return {status:'SAVE_REQUIRED'};
      return store.call('prepare',{baseline:input.baseline,monthKey:input.monthKey,pngBase64:png.toString('base64'),pngSha256:hash(png),targetPointerId:input.targetPointerId,factsVersion:2,factsSha256:hash(Buffer.from(JSON.stringify(scheduleFacts(input.data)))),session,executorId});
    }
    if(!['confirm','reconcile'].includes(op)||Object.keys(input).sort().join(',')!=='approvalId,nonce')return {status:'INVALID_REQUEST'};
    const binding={...input,session,executorId};
    try{
      if(op==='confirm'){
        const pending=await store.call('reconcile',binding);
        if(pending.status!=='RECONCILE')return pending;
        if(pending.job.status==='PREPARED'&&pending.job.factsVersion===2){
          const saved=await readSchedule(pending.job.monthKey);
          if(!saved||hash(Buffer.from(JSON.stringify(scheduleFacts(saved))))!==pending.job.factsSha256)return {status:'SAVE_REQUIRED'};
        }
      }
      return await verify(await store.call(op,binding));
    }
    catch(_){try{return await verify(await store.call('reconcile',binding));}catch(_){return {status:'MANUAL_CHECK_REQUIRED'};}}
  }};
}
// One request per operation. Timeouts after a write are ambiguous: caller reconciles only.
function createAppsScriptTransport({url,secret,fetchImpl=fetch,enabled=false,targetPointerId='jinan-website/current'}) {
  async function request(payload) {
    if(!enabled)throw Error('DISABLED');
    const response=await fetchImpl(url,{method:'POST',redirect:'follow',headers:{'Content-Type':'text/plain;charset=UTF-8'},signal:AbortSignal.timeout(25000),body:JSON.stringify({...payload,secret})});
    if(!response.ok)throw Error('STORE_UNAVAILABLE');
    const result=response.body?.getReader?JSON.parse((await readBounded(response,MAX_BODY_BYTES)).toString('utf8')):await response.json();
    if(!result || result.ok!==true)throw Error('STORE_UNAVAILABLE');
    return result;
  }
  async function call(op,input={}) {
    if(!['pointer','prepare','confirm','reconcile','recordResult','blob'].includes(op))throw Error('INVALID_REQUEST');
    const result=await request({action:'publish',op,input:{...input,targetPointerId}});
    if(!result.result || typeof result.result!=='object')throw Error('STORE_UNAVAILABLE');
    return result.result;
  }
  return {request,call,async bytes(blobId){
    const {base64}=await call('blob',{blobId});
    if(typeof base64!=='string'||base64.length>Math.ceil(MAX_PNG_BYTES/3)*4||! /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(base64))throw Error('INVALID_PNG');
    return Buffer.from(base64,'base64');
  }};
}
module.exports={createAdapter,createAppsScriptTransport,MAX_BODY_BYTES,MAX_PNG_BYTES};
