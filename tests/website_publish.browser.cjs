// Isolated local browser acceptance. Never uses existing browser sessions or real APIs.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),http=require('node:http'),os=require('node:os');
const {chromium}=require(process.env.MANUAL_PUBLISH_PLAYWRIGHT||'playwright');
const {LocalStore}=require('../lib/publish-store-mock');
const {createAdapter}=require('../lib/publish-store-adapter');
const {createPublishApi}=require('../lib/publish-api');
const root=path.resolve(__dirname,'..'),tmp=fs.mkdtempSync(path.join(os.tmpdir(),'website-browser-'));
const output=process.env.WEBSITE_PUBLISH_EVIDENCE||tmp;fs.mkdirSync(output,{recursive:true});
const state=JSON.parse(fs.readFileSync(path.join(root,'tests/fixtures/cloud-sync-20261122/november-2026.json'))).state;
const meta=new Function(fs.readFileSync(path.join(root,'calendar-meta.js'),'utf8')+';return TEST_DATA')();
const data={title:'2026-11',note:'',clinics:meta.clinics,calendarVersion:1,calendar:{state,currentMonth:'2026-11',view:{template:'calendar',format:'dual',clinicId:'jin',topClinicId:'jin'}}};
const storage=new LocalStore(tmp),calls=[];let dropYian=false;
const sites=new Map(['jinan-website','yian-website'].map(channel=>{
 const targetPointerId=channel+'/current';
 const store={call:(op,input={})=>storage.call(op,{...input,targetPointerId}),bytes:id=>storage.bytes(id)};
 const adapter=createAdapter({enabled:true,store,targetPointerId,readSchedule:async()=>data,publicRead:async()=>store.bytes((await store.call('pointer')).blobId)});
 return [channel,{store,api:createPublishApi({adapter,identity:()=> 'local-browser'})}];
}));
const scripts=['schedule-core.js','timetable-model.js','calendar-assets.js','calendar-layout.js','timetable-poster.js','timetable-view.js','calendar-meta.js','calendar-export.js','publish-core.js','website-publish.js'];
const html=`<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><link rel="stylesheet" href="/calendar.css"></head><body><main id="host"></main>${scripts.map(s=>`<script src="/${s}"></script>`).join('')}<script>
window.data=${JSON.stringify(data)};
window.editorChanged=false;
window.publisher=WebsitePublish.mount({host:document.getElementById('host'),preview:false,getSnapshot(topClinicId){
 if(editorChanged)throw Error('SAVE_REQUIRED');
 const snapshot=structuredClone(data);
 const image=CalendarExport.websiteSnapshot({state:snapshot.calendar.state,month:'2026-11',view:{...snapshot.calendar.view,topClinicId},meta:TEST_DATA,model:TimetableModelV2,poster:TimetablePosterV2,renderer:TimetableView});
 if(!image.complete)throw Error('SCHEDULE_INCOMPLETE');return {data:snapshot,image};
}});
</script></body></html>`;
const server=http.createServer(async(req,res)=>{
 try{
 const u=new URL(req.url,'http://localhost');
 if(u.pathname==='/'){res.setHeader('Content-Type','text/html');return res.end(html);}
 if(u.pathname==='/api/website-publish'){
  const chunks=[];for await(const chunk of req)chunks.push(chunk);req.body=Buffer.concat(chunks).toString();req.query=Object.fromEntries(u.searchParams);
  const op=req.method==='GET'?(req.query.status?'status':'pointer'):JSON.parse(req.body).op;
  calls.push({channel:req.query.channel,op});
  if(dropYian&&req.query.channel==='yian-website'&&op==='confirm'){
   dropYian=false;const mock={setHeader(){},end(){res.statusCode=502;res.setHeader('Content-Type','application/json');res.end(JSON.stringify({ok:false,error:'MANUAL_CHECK_REQUIRED'}));}};
   return await sites.get(req.query.channel).api(req,mock);
  }
  return await sites.get(req.query.channel).api(req,res);
 }
 const name=u.pathname.slice(1);if(![...scripts,'calendar.css'].includes(name)){res.statusCode=404;return res.end();}
 res.setHeader('Content-Type',name.endsWith('.css')?'text/css':'text/javascript');res.end(fs.readFileSync(path.join(root,name)));
 }catch(e){res.statusCode=500;res.end(JSON.stringify({ok:false,error:'LOCAL_TEST_ERROR'}));}
});
(async()=>{
 let browser,page;
 try{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
 browser=await chromium.launch({headless:true});page=await browser.newPage({viewport:{width:1200,height:900}});
 page.setDefaultTimeout(12000);
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
 await page.goto(origin);const jin=page.locator('article').nth(0),yi=page.locator('article').nth(1);
 assert.equal(calls.length,0,'mount must not save or publish');
 await jin.getByRole('button',{name:'預覽發布內容',exact:true}).click();
 await jin.getByRole('button',{name:'確認發布到晉安官網',exact:true}).waitFor();
 await page.waitForFunction(()=>!document.querySelectorAll('article')[0].querySelectorAll('button')[1].disabled,{},{timeout:15000}).catch(async e=>{console.error({messages:await page.locator('[role=status]').allTextContents(),calls,errors});throw e;});
 assert.equal((await sites.get('jinan-website').store.call('pointer')).pointerVersion,0);
 await page.screenshot({path:path.join(output,'website-preview-desktop.png'),fullPage:true});
 await jin.getByRole('button',{name:'確認發布到晉安官網',exact:true}).click();
 await jin.getByText('已更新晉安官網，公開圖片驗證成功。',{exact:true}).waitFor();
 await yi.getByRole('button',{name:'預覽發布內容',exact:true}).click();
 await page.waitForFunction(()=>!document.querySelectorAll('article')[1].querySelectorAll('button')[1].disabled);
 dropYian=true;
 await yi.getByRole('button',{name:'確認發布到毅安官網',exact:true}).click();
 await page.waitForFunction(()=>document.querySelectorAll('article')[1].querySelector('[role=status]').textContent.includes('結果尚未確認'));
 assert.equal(await yi.getByRole('button',{name:'確認發布到毅安官網',exact:true,includeHidden:true}).isDisabled(),true);
 await page.reload();
 await yi.getByText('有一筆發布結果尚待核對，請先查詢官網結果。',{exact:true}).waitFor();
 await yi.getByRole('button',{name:'查詢官網結果',exact:true}).click();
 await yi.getByText('此筆發布已完成，公開圖片驗證成功。',{exact:true}).waitFor();
 assert.equal(calls.filter(x=>x.channel==='yian-website'&&x.op==='confirm').length,1);
 for(const channel of sites.keys())assert.equal((await sites.get(channel).store.call('pointer')).pointerVersion,1);
 await page.setViewportSize({width:390,height:844});await page.screenshot({path:path.join(output,'website-status-mobile.png'),fullPage:true});
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 assert.deepEqual(errors,[]);console.log(JSON.stringify({status:'PASS',evidence:output,confirmCalls:calls.filter(x=>x.op==='confirm').length}));
 }catch(e){if(page)console.error({messages:await page.locator('[role=status]').allTextContents(),calls});throw e;}finally{if(browser)await browser.close();server.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
