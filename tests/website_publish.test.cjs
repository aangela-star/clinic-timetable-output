const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),vm=require('node:vm');
const {LocalStore,hash}=require('../lib/publish-store-mock');
const {createAdapter}=require('../lib/publish-store-adapter');
const {createProvider}=require('../lib/publish-provider');
const {createHandler}=require('../api/website-publish');
const {createSessionToken}=require('../lib/server-session');
const {request}=require('../website-publish');
const pngFixture={require,Buffer};
let fixtureCode=fs.readFileSync('tests/publish_contract.test.cjs','utf8').split("test('")[0];
fixtureCode=fixtureCode.replace("require('../lib/publish-contract.js')","({...require('../lib/publish-contract.js'),CAPTURE_WIDTH:2480,CAPTURE_HEIGHT:3506})");
vm.runInNewContext(fixtureCode+';globalThis.png=validPngBuffer();',pngFixture);
const png=pngFixture.png;
const data=()=>({title:'2026-11',note:'',clinics:[],calendarVersion:1,calendar:{currentMonth:'2026-11',state:{months:{'2026-11':{events:[]}},doctors:[]},view:{topClinicId:'jin'}}});
function setup(t){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'website-publish-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const storage=new LocalStore(root),saved=data();
 const site=channel=>{
  const targetPointerId=channel+'/current';
  const store={call:(op,input={})=>storage.call(op,{...input,targetPointerId}),bytes:id=>storage.bytes(id)};
  const adapter=createAdapter({enabled:true,store,targetPointerId,readSchedule:async()=>saved,
   publicRead:async()=>store.bytes((await store.call('pointer')).blobId)});
  return {store,adapter,targetPointerId};
 };
 return {site,saved,storage};
}
async function prepare(site,saved){return site.adapter.handle('prepare',{baseline:await site.store.call('pointer'),data:saved,monthKey:'2026-11',pngDataUrl:'data:image/png;base64,'+png.toString('base64'),pngSha256:hash(png),targetPointerId:site.targetPointerId},'session');}
const binding=p=>({approvalId:p.approvalId,nonce:p.nonce});
test('two sites have independent pointers, confirmations and verified cross-device status',async t=>{
 const s=setup(t),jin=s.site('jinan-website'),yi=s.site('yian-website');
 const a=await prepare(jin,s.saved),b=await prepare(yi,s.saved);
 assert.equal(a.status,'PREPARED');assert.equal(b.status,'PREPARED');
 assert.equal((await jin.store.call('pointer')).pointerVersion,0);
 assert.equal((await jin.adapter.handle('confirm',binding(a),'session')).status,'PUBLISHED');
 assert.equal((await yi.store.call('pointer')).pointerVersion,0);
 assert.equal((await yi.adapter.handle('confirm',binding(a),'session')).status,'INVALID_APPROVAL');
 assert.equal((await yi.adapter.handle('confirm',binding(b),'session')).status,'PUBLISHED');
 assert.equal((await jin.adapter.handle('confirm',binding(a),'session')).status,'PUBLISHED');
 assert.equal((await jin.store.call('pointer')).pointerVersion,1);
 assert.equal((await yi.store.call('pointer')).pointerVersion,1);
 assert.equal(s.storage.read('job-'+a.approvalId+'.json').result.status,'PUBLISHED');
 assert.equal(s.storage.read('job-'+b.approvalId+'.json').result.channelId,'yian-website');
 const status=await yi.adapter.handle('status',undefined,'another-device');
 assert.equal(status.current.monthKey,'2026-11');assert.equal(status.current.verified,true);
 assert.equal(status.current.targetPointerId,'yian-website/current');assert.ok(!JSON.stringify(status).includes('nonce'));
});
test('cloud edit after preview blocks confirm without changing either site',async t=>{
 const s=setup(t),jin=s.site('jinan-website'),p=await prepare(jin,s.saved);
 s.saved.calendar.state.months['2026-11'].events.push({id:'new-change'});
 assert.equal((await jin.adapter.handle('confirm',binding(p),'session')).status,'SAVE_REQUIRED');
 assert.equal((await jin.store.call('pointer')).pointerVersion,0);
});
test('one site failure leaves the other site published and reconcilable',async t=>{
 const s=setup(t),jin=s.site('jinan-website'),yi=s.site('yian-website');
 const a=await prepare(jin,s.saved),b=await prepare(yi,s.saved);
 assert.equal((await jin.adapter.handle('confirm',binding(a),'session')).status,'PUBLISHED');
 s.saved.note='updated';
 assert.equal((await yi.adapter.handle('confirm',binding(b),'session')).status,'SAVE_REQUIRED');
 assert.equal((await jin.adapter.handle('reconcile',binding(a),'session')).status,'PUBLISHED');
 assert.equal((await jin.store.call('pointer')).pointerVersion,1);
 assert.equal((await yi.store.call('pointer')).pointerVersion,0);
});
test('Yian gates never inherit Jinan production enablement',async()=>{
 let calls=0;const p=createProvider({channel:'yian-website',config:{PUBLISH_IMAGE_ENABLED:'true',PUBLISH_FLOW_ENABLED:'true'},fetchImpl:()=>{calls++;throw Error();}});
 assert.equal(p.store,undefined);assert.equal((await p.adapter.handle('pointer')).status,'CMS_RESPONSE_CONTRACT_UNVERIFIED');assert.equal(calls,0);
});
test('website route requires server login and an allowlisted site',async()=>{
 const prior=process.env.CLINIC_SERVER_SECRET;process.env.CLINIC_SERVER_SECRET='test-only-'.repeat(8);
 try{
  let calls=0;const handler=createHandler({provider:()=>{calls++;return {adapter:{handle:async()=>({status:'BASELINE',baseline:{pointerVersion:0,pointerEtag:'empty'}})}};}});
  async function call(query,cookie=''){let body;const res={setHeader(){},end:x=>body=JSON.parse(x)};await handler({method:'GET',query,headers:{cookie}},res);return {code:res.statusCode,body};}
  assert.equal((await call({channel:'yian-website'})).code,401);assert.equal(calls,0);
  const cookie='clinic_timetable_session='+createSessionToken();
  assert.equal((await call({channel:'other'},cookie)).code,400);assert.equal(calls,0);
  assert.equal((await call({channel:'yian-website'},cookie)).body.status,'BASELINE');
 }finally{if(prior===undefined)delete process.env.CLINIC_SERVER_SECRET;else process.env.CLINIC_SERVER_SECRET=prior;}
});
test('frontend does not treat a failed HTTP response as publication success',async()=>{
 await assert.rejects(()=>request('yian-website','confirm',{},async()=>({ok:false,json:async()=>({ok:false,error:'MANUAL_CHECK_REQUIRED'})})),/MANUAL_CHECK_REQUIRED/);
});
