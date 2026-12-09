const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const {savedScheduleEqual}=require('../publish-core');
const {parseWebsitePngDataUrl,parsePngDataUrl}=require('../lib/publish-contract');
const {websiteSnapshot,png}=require('../calendar-export');
const M=require('../timetable-model'),P=require('../timetable-poster'),V=require('../timetable-view');
const meta=new Function(fs.readFileSync('calendar-meta.js','utf8')+';return TEST_DATA')();
const fixture=JSON.parse(fs.readFileSync('tests/fixtures/cloud-sync-20261122/november-2026.json','utf8'));
const data=()=>({title:'2026-11',note:'',clinics:meta.clinics,calendarVersion:1,
 calendar:{state:structuredClone(fixture.state),currentMonth:'2026-11',view:{template:'calendar',format:'dual',clinicId:'jin',topClinicId:'jin'}}});
test('calendar publish compares actual saved facts, including events and doctor settings',()=>{
 const saved=data();assert.equal(savedScheduleEqual(data(),saved),true);
 for(const mutate of [x=>x.calendar.state.doctors[0].name='不同姓名',x=>x.calendar.state.months['2026-11'].events=[],x=>x.calendar.currentMonth='2026-12',x=>delete x.calendar,x=>delete x.calendarVersion]){
  const edited=data();mutate(edited);assert.equal(savedScheduleEqual(edited,saved),false);
 }
 const selected=data();selected.calendar.view.topClinicId='yi';assert.equal(savedScheduleEqual(selected,saved),true);
});
function image(width,height){
 let source=fs.readFileSync('tests/publish_contract.test.cjs','utf8').split("test('")[0];
 source=source.replace("require('../lib/publish-contract.js')",`({...require('../lib/publish-contract.js'),CAPTURE_WIDTH:${width},CAPTURE_HEIGHT:${height}})`);
 const ctx={require,Buffer};vm.runInNewContext(source+';globalThis.png=validPngBuffer();',ctx);
 return 'data:image/png;base64,'+ctx.png.toString('base64');
}
test('A4 website PNG is accepted only by the website contract; poster remains strict',()=>{
 const website=image(2480,3506),poster=image(2160,3840);
 assert.equal(parseWebsitePngDataUrl(website).height,3506);
 assert.throws(()=>parsePngDataUrl(website));assert.throws(()=>parseWebsitePngDataUrl(poster));
 assert.equal(parsePngDataUrl(poster).width,2160);
 assert.throws(()=>parseWebsitePngDataUrl(website.slice(0,-8)));
});
test('website snapshot is A4, carries selected clinic and is independent of later edits',()=>{
 const input=data(),view=input.calendar.view;
 const snapshot=websiteSnapshot({state:input.calendar.state,month:'2026-11',view,meta,model:M,poster:P,renderer:V});
 assert.equal(snapshot.complete,true);assert.equal(snapshot.width,2480);assert.equal(snapshot.height,3506);
 assert.equal(snapshot.name,'官網雙院晉安上十一月');assert.ok(Object.isFrozen(snapshot));
 const original=snapshot.svg;view.topClinicId='yi';input.calendar.state.doctors[0].name='事後修改';
 assert.equal(snapshot.svg,original);assert.ok(!snapshot.svg.includes('事後修改'));
 const yi=websiteSnapshot({state:data().calendar.state,month:'2026-11',view,meta,model:M,poster:P,renderer:V});
 assert.equal(yi.name,'官網雙院毅安上十一月');assert.equal(yi.topClinicId,'yi');
});
test('website PNG releases temporary SVG URL when decoding fails',async()=>{
 const revoked=[];
 const env={document:{fonts:{ready:Promise.resolve()}},DOMParser:class{parseFromString(){return{documentElement:{nodeName:'svg',setAttribute(){}}}}},
 XMLSerializer:class{serializeToString(){return '<svg/>'}},Blob,URL:{createObjectURL:()=> 'blob:test',revokeObjectURL:x=>revoked.push(x)},
 Image:class{async decode(){throw Error('decode failure')}}};
 await assert.rejects(()=>png({svg:'<svg/>',width:2480,height:3506},env),/decode failure/);
 assert.deepEqual(revoked,['blob:test']);
});
