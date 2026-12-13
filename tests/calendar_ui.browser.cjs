// Run with Playwright. Every request is intercepted, including the startup read.
const {chromium}=require(process.env.MANUAL_PUBLISH_PLAYWRIGHT||'playwright');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.join(__dirname,'..');
const scripts=[...fs.readFileSync(path.join(root,'index.html'),'utf8').matchAll(/<script src="([\w-]+\.js)"/g)].map(m=>m[1]);
const state=require('./fixtures/cloud-sync-20261122/november-2026.json').state;
const draft={state,currentMonth:'2026-11',view:{format:'dual',template:'calendar',clinicId:'jin',topClinicId:'jin'}};
const html='<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><link rel="stylesheet" href="calendar.css"><style id="paper-rule"></style><div id="app"></div>'+
 scripts.map(s=>'<script src="'+s+'"></script>').join('')+
 '<script>document.querySelector("#app").innerHTML=CalendarMarkup;startCalendarEditor({preview:false})</script>';
(async()=>{
 const browser=await chromium.launch({headless:true});
 try{
  const page=await browser.newPage(),errors=[],requests=[];
  page.setDefaultTimeout(6000);
  page.on('pageerror',e=>{errors.push(e.message);console.error(e.message)});
  await page.addInitScript(d=>localStorage.setItem('clinic-timetable.calendar-integrated-draft.v1',JSON.stringify(d)),draft);
  await page.route('**/*',route=>{
   const name=new URL(route.request().url()).pathname.slice(1);
   if(!name)return route.fulfill({contentType:'text/html',body:html});
   if(scripts.includes(name)||name==='calendar.css')return route.fulfill({path:path.join(root,name)});
   if(name==='manual-publish.mjs')return route.fulfill({contentType:'text/javascript',body:'throw Error("offline")'});
   requests.push([route.request().method(),name]);
   return route.fulfill({json:{ok:true,found:false,readOnly:true,month:'2026-11'}});
  });
  await page.goto('https://calendar.test/');
  assert.deepEqual(errors,[]);
  assert.equal(await page.locator('.website-publish button,#download-png-current,#baseline-grid button,.rotation-row button').count(),0);
  assert.equal(await page.locator('#website-channels .website-pending').count(),2);
  assert.equal(await page.locator('#website-channels + #manual-guide').count(),1);
  await page.locator('.shortcuts a[href="#website-channels"]').click();
  assert.equal(await page.locator('#website-channels h2').textContent(),'發布到官網');
  assert.equal(await page.locator('#query').isVisible(),false);
  assert.equal(await page.locator('#local-save').evaluate(e=>getComputedStyle(e).position),'static');
  for(const [width,height] of [[1280,882],[882,1280],[390,844]]){
   await page.setViewportSize({width,height});
   await page.waitForFunction(()=>{const rect=s=>document.querySelector(s).getBoundingClientRect(),f=rect('.preview-frame'),p=rect('#poster');return p.width>0&&p.right<=f.right+1&&Math.abs(f.height-p.height)<2});
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);
   if(process.env.CALENDAR_UI_EVIDENCE)await page.screenshot({path:path.join(process.env.CALENDAR_UI_EVIDENCE,width+'.png'),fullPage:true});
  }
  const row=page.locator('#event-list li').first();
  assert.match(await row.innerText(),/(晉安|毅安) (早診|午診|晚診)/);
  await row.getByText('編輯',{exact:true}).click();
  assert.equal(await page.evaluate(()=>document.activeElement.id),'clinic');
  await page.click('#reset');
  assert.equal(await page.evaluate(()=>window.calendarCanLeave()),true);
  await page.selectOption('#type','cancel');
  assert.equal(await page.locator('#cancel-label').isVisible(),true);
  assert.equal(await page.locator('#doctor').isVisible(),false);
  await page.click('#reset');
  assert.equal(await page.evaluate(()=>window.calendarCanLeave()),true);
  const before=await page.locator('#event-list li').count();
  page.once('dialog',dialog=>dialog.dismiss());
  await row.getByText('刪除',{exact:true}).click();
  assert.equal(await page.locator('#event-list li').count(),before);
  await page.click('#save-all');
  assert.equal(await page.locator('#output button').filter({hasText:'PNG'}).count(),1);
  assert.equal(await page.inputValue('#format'),'dual');
  const names=new Set();
  for(const [format,w,h] of [['dual',2480,3506],['long',2160,3840],['a4',3508,2480]]){
   if(format!=='dual')await page.selectOption('#format',format);
   const ratio=await page.locator('#poster svg').evaluate(svg=>{const box=svg.getBoundingClientRect();return box.width/box.height});
   assert.ok(Math.abs(ratio-w/h)<0.002,format+' '+ratio+' '+w/h);
   const button='#download-png';
   const [download]=await Promise.all([page.waitForEvent('download',{timeout:25000}),page.click(button)]);
   names.add(download.suggestedFilename());
   const png=fs.readFileSync(await download.path());
   assert.deepEqual([png.readUInt32BE(16),png.readUInt32BE(20)],[w,h]);
  }
  assert.equal(names.size,3);
  assert.equal(await page.locator('#print-clinic').isVisible(),true);
  assert.equal(await page.locator('#top-clinic').isVisible(),false);
  await page.emulateMedia({media:'print'});
  assert.equal(await page.locator('.editor').isVisible(),false);
  assert.equal(await page.locator('#print-host svg').first().isVisible(),true);
  assert.deepEqual(requests,[['GET','api/schedule']]);
  assert.deepEqual(errors,[]);
  console.log('Calendar UI PASS');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
