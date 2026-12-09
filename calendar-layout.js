(function(root){'use strict';
const source=typeof module!=='undefined'&&module.exports?require('./calendar-metrics.json'):root.CalendarMetrics;
let context=null;try{const c=root.document?.createElement('canvas');context=c?.getContext?.('2d')||null}catch(_){}
function measure(text,size,bold=false,serif=false){if(context){context.font=(bold?'700 ':'400 ')+size+'px '+(serif?'"Noto Serif TC",serif':'"Microsoft JhengHei",sans-serif');const m=context.measureText(text);return {width:m.width,top:-(m.actualBoundingBoxAscent||size*.85),bottom:m.actualBoundingBoxDescent||size*.1}}
const map=source[(serif?'serif':bold?'bold':'regular')+'|'+size]||{};let width=0,top=0,bottom=0;for(const ch of text){const g=map[ch]||[size,-size*.9,size*.1];width+=g[0];top=Math.min(top,g[1]);bottom=Math.max(bottom,g[2])}return {width,top,bottom}}
function make(s,month,meta,M,options={}){const commands=[],warnings=[],cellBounds=[],dual=meta.clinics.length>1,W=3508,H=dual?(options.compactDual?4960:6236):2480;const color='#236d70',ink='#233f49',muted='#536b75';
function rect(x,y,w,h,fill,stroke=null,lineWidth=2){commands.push({type:'rect',x,y,w,h,fill,stroke,lineWidth})}function line(x1,y1,x2,y2,stroke,width=2){commands.push({type:'line',x1,y1,x2,y2,stroke,width})}
function text(t,x,y,size=40,fill=ink,bold=false,serif=false,align='left'){const m=measure(t,size,bold,serif),left=align==='center'?x-m.width/2:align==='right'?x-m.width:x,baseline=y-(m.top+m.bottom)/2;const c={type:'text',text:t,x:left,y:baseline,size,fill,bold,serif,bbox:[left,baseline+m.top,left+m.width,baseline+m.bottom]};commands.push(c);return c.bbox}
// An ordinary cancellation prints 停診; one carrying the allowlisted clinic-rest label prints those
// words instead. The label can only be one of M.CANCEL_LABELS, so no free text reaches the poster.
function cancelWords(label){return label||'停診'}
// A Saturday rotation cell prints ONE line per date, so unlike the weekday grid it has no group
// structure that could carry a second wording. A labelled cancellation is therefore renderable
// only when the whole date collapses to that single wording: every cancellation on the date
// agrees, and no doctor is left on duty to be named instead.
function rotationCancelLabels(resolved){return new Set((resolved.changes||[]).filter(e=>e.type==='cancel').map(e=>e.cancelLabel||null))}
function rotationCancelWords(resolved){const labels=rotationCancelLabels(resolved);return labels.size===1?cancelWords([...labels][0]):'停診'}
// When it is NOT renderable, printing the neutral 停診 (or just the remaining doctor's name) would
// quietly understate an explicit 診所休息 on an otherwise finished-looking poster. That is the one
// outcome the wording must never have, so this fails closed exactly like an unresolvable 異動:
// the words are kept in the data, the date is marked 異動待處理, and printing is blocked.
function rotationLabelUnrenderable(resolved){
 if(!(resolved.changes||[]).some(e=>e.type==='cancel'&&e.cancelLabel))return false;
 return Boolean(resolved.doctors&&resolved.doctors.length)||rotationCancelLabels(resolved).size!==1}
function eventParts(group){return [{text:group.dates.map(d=>Number(d.slice(8))).join('、')+' ',size:42,fill:muted,bold:true},...(group.type==='cancel'?[{text:cancelWords(group.cancelLabel),size:50,fill:'#922f37',bold:true}]:[{text:M.doctor(s,group.doctorId).name,size:50,fill:M.doctor(s,group.doctorId).color,bold:true},{text:group.type==='add'?'加診':'代診',size:50,fill:ink,bold:true}])]}
function parts(items,cx,cy){const measured=items.map(v=>({...v,m:measure(v.text,v.size,v.bold)})),width=measured.reduce((n,v)=>n+v.m.width,0),top=Math.min(...measured.map(v=>v.m.top)),bottom=Math.max(...measured.map(v=>v.m.bottom));let x=cx-width/2;const baseline=cy-(top+bottom)/2,boxes=[];for(const v of measured){commands.push({type:'text',text:v.text,x,y:baseline,size:v.size,fill:v.fill,bold:v.bold,serif:false});boxes.push([x,baseline+v.m.top,x+v.m.width,baseline+v.m.bottom]);x+=v.m.width}return [Math.min(...boxes.map(v=>v[0])),Math.min(...boxes.map(v=>v[1])),Math.max(...boxes.map(v=>v[2])),Math.max(...boxes.map(v=>v[3]))]}
for(let ci=0;ci<meta.clinics.length;ci++){const c=meta.clinics[ci],offset=dual?ci*(options.compactDual?2480:3118):0,brand=c.theme==='blue'?'#2a608d':color,pale=c.theme==='blue'?'#edf3fa':'#edf4f4';
rect(140,offset+140,415,335,pale);text(month.slice(0,4),182,offset+205,62,brand,true);text(String(Number(month.slice(5))),345,offset+338,218,brand,true,false,'center');text('月',514,offset+445,44,brand,true,false,'right');text(c.name,655,offset+225,104,brand,true);text('醫師門診表',650,offset+385,112,ink,false,true);
// Reserved, initially blank header slot. Public output shows nothing here; renderPrint fills it in
// only when the month is still incomplete, so a draft print is still clearly marked as not official.
commands.push({type:'text',role:'draft-notice',text:'',x:3368,y:offset+170,size:38,fill:'#922f37',bold:false,serif:false,bbox:[3368,offset+170,3368,offset+170]});
line(655,offset+520,3368,offset+520,'#b7cdd0',3);text('民國 '+(Number(month.slice(0,4))-1911)+' 年 '+Number(month.slice(5))+' 月，異動以本月日數列示',655,offset+590,40,muted);
const top=offset+700,x0=140,x1=3368,side=168,cw=510,hh=110,rh=360;rect(x0,top,3228,1190,'white',ink,4);rect(x0,top,side,1190,brand);line(x0,top+hh,x1,top+hh,ink,4);text('診次',224,top+55,48,'white',true,false,'center');for(let day=0;day<6;day++)text(meta.days[day],x0+side+(day+.5)*cw,top+55,60,ink,true,false,'center');
for(let ri=0;ri<meta.slots.length;ri++){const slot=meta.slots[ri],y=top+hh+ri*rh;if(ri)line(x0,y,x1,y,'#bccdd0',2);text(slot[1],224,y+122,60,'white',true,false,'center');const times=slot[2].split('–');text(times[0],224,y+202,42,'white',false,false,'center');text('– '+times[1],224,y+262,42,'white',false,false,'center');
for(let day=0;day<6;day++){const l=x0+side+day*cw,r=l+cw;line(l,y,l,y+rh,'#bccdd0',2);const cellStart=commands.length;const weekly=M.base(s,month,c.id,day,slot[0],meta);
if(day===5&&weekly.status==='rotation'){
const dates=M.saturdayDates(month),lineHeight=62,total=dates.length*lineHeight,boxes=[];let complete=true,fatal=false;let cy=y+rh/2-total/2;
for(const date of dates){const resolved=M.resolveDay(s,meta,c.id,date,slot[0]);let items=[{text:String(Number(date.slice(8)))+' ',size:42,fill:muted,bold:true}];
if(resolved.status==='unannounced'||resolved.status==='unknown'){items.push({text:'未公布',size:50,fill:muted,bold:true});complete=false;warnings.push(c.name+' '+date+' '+slot[1]+'：輪診未公布。')}
else if(resolved.status==='needs-review'){items.push({text:'異動待處理',size:50,fill:'#922f37',bold:true});complete=false;fatal=true;warnings.push(c.name+' '+date+' '+slot[1]+'：輪診異動待處理。')}
else if(rotationLabelUnrenderable(resolved)){items.push({text:'異動待處理',size:50,fill:'#922f37',bold:true});complete=false;fatal=true;warnings.push(c.name+' '+date+' '+slot[1]+'：同日停診字樣無法完整呈現（含「診所休息」），已保留原始資料，不能視為完整海報。')}
else if(!resolved.doctors.length){items.push({text:resolved.status==='cancel'?rotationCancelWords(resolved):'無醫師',size:50,fill:'#922f37',bold:true})}
else{resolved.doctors.forEach((person,i)=>{if(i)items.push({text:'／',size:50,fill:ink,bold:true});items.push({text:person.name,size:50,fill:person.color,bold:true})});if(resolved.changes.length)items.push({text:resolved.status==='substitute'?'代診':resolved.status==='add'?'加診':'異動',size:42,fill:ink,bold:true})}
if(items.reduce((n,t)=>n+measure(t.text,t.size,t.bold).width,0)>cw-24){complete=false;fatal=true;warnings.push(c.name+' '+date+'：輪診姓名行過長，資料保留，需處理排版。');items=[{text:String(Number(date.slice(8)))+' 待處理（內容過長）',size:42,fill:'#922f37',bold:true}]}
boxes.push(parts(items,(l+r)/2,cy+31));cy+=lineHeight;
}
cellBounds.push({clinicId:c.id,day,slot:slot[0],cell:[l,y,r,y+rh],ink:boxes,complete,commandRange:[cellStart,commands.length],rotationDates:dates,fatal});continue;
}
const b=weekly,g=M.groupCell(s,month,c.id,day,slot[0],meta),people=b.known?(b.doctorIds.length?b.doctorIds.map(id=>M.doctor(s,id)):[{name:b.status==='no-doctor'?'●':'休診',color:muted}]):[{name:'待確認',color:muted}],invalid=!b.known||!g.complete||people.length>2;let reason=!b.known?'固定班表未確認':g.issues.length?'異動與固定班表不符':g.groups.length>2?'超過兩組異動':people.length>2?'固定醫師超過版面容量':null;
const annotation=b.status==='no-doctor'?'當時段無醫師':!b.known?'本診次尚未設定':null;const nameSize=88,nameLine=100,eventLine=62,groupGap=16;const tooWide=people.some(d=>measure(d.name,nameSize,true).width>cw-24)||g.groups.some(v=>eventParts(v).reduce((n,t)=>n+measure(t.text,t.size,t.bold).width,0)>cw-24);const blocked=invalid||tooWide;if(tooWide)reason='完整姓名或日期行超出版面容量';if(blocked)warnings.push(c.name+' '+meta.days[day]+slot[1]+'：'+reason+'，不能視為完整海報。');const rows=blocked?1:g.groups.length,total=(people.length>2?1:people.length)*nameLine+(annotation?48:0)+(rows?groupGap+rows*eventLine:0),bounds=[];let cy=y+rh/2-total/2;
if(people.length>2){bounds.push(text('多位醫師待排版',(l+r)/2,cy+50,60,muted,true,false,'center'));cy+=100}else for(const person of people){const n=tooWide&&measure(person.name,nameSize,true).width>cw-24?'姓名待排版':person.name;bounds.push(text(n,(l+r)/2,cy+50,nameSize,person.color,true,false,'center'));cy+=nameLine}
if(annotation){bounds.push(text(annotation,(l+r)/2,cy+24,42,muted,false,false,'center'));cy+=48}if(rows){cy+=groupGap;if(blocked){bounds.push(text('待處理，非完整海報',(l+r)/2,cy+31,42,'#922f37',true,false,'center'))}else for(const group of g.groups){bounds.push(parts(eventParts(group),(l+r)/2,cy+31));cy+=eventLine}}
cellBounds.push({clinicId:c.id,day,slot:slot[0],cell:[l,y,r,y+rh],ink:bounds,complete:!blocked,fatal:tooWide||g.issues.length>0||g.groups.length>2||people.length>2,commandRange:[cellStart,commands.length]});}
}
text('就診提醒',140,offset+2058,52,ink,true);text('就診前請確認當日診次及醫師。',700,offset+2055,46,ink);line(140,offset+2265,3368,offset+2265,'#b7cdd0',2);text('月曆款 ／ 醫師門診（非復健服務時間）',140,offset+2332,38,muted);text('本月日期 '+month,3368,offset+2332,38,muted,false,false,'right');}
return {fatal:cellBounds.some(c=>c.fatal),width:W,height:H,commands,warnings,cellBounds,complete:!warnings.length,month,clinicIds:meta.clinics.map(c=>c.id)}}
function escape(value){return String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
function svg(layout){const single=layout.clinicIds.length===1,box=single?'118 118 3272 2244':`0 0 ${layout.width} ${layout.height}`;
// Describe what the image actually is. The previous label called every poster a mock-up with
// unofficial content -- including a finished one. Whether a month is still provisional is said by
// the draft-notice slot and the warning list, both driven by the data.
const label=(single?'單院':'雙院')+'醫師門診表 '+layout.month;const body=layout.commands.map(c=>c.type==='rect'?`<rect x="${c.x}" y="${c.y}" width="${c.w}" height="${c.h}" fill="${c.fill}" ${c.stroke?`stroke="${c.stroke}" stroke-width="${c.lineWidth}"`:''}/>`:c.type==='line'?`<line x1="${c.x1}" y1="${c.y1}" x2="${c.x2}" y2="${c.y2}" stroke="${c.stroke}" stroke-width="${c.width}"/>`:`<text x="${c.x}" y="${c.y}" font-family="${c.serif?'Noto Serif TC,serif':'Microsoft JhengHei,sans-serif'}" font-size="${c.size}" font-weight="${c.bold?700:400}" fill="${escape(c.fill)}">${escape(c.text)}</text>`).join('');return `<svg xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${escape(label)}" viewBox="${box}" preserveAspectRatio="xMidYMid meet">${body}</svg>`}
const api={make,svg,measure,escape};if(typeof module!=='undefined'&&module.exports)module.exports=api;root.CalendarLayout=api;
})(typeof globalThis!=='undefined'?globalThis:window);
