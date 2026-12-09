(function(root){
'use strict';
// The snapshot is taken synchronously. Waiting for fonts or decoding may not change
// the month, clinic order, filename or SVG the user selected.
function websiteSnapshot({state,month,view,meta,model,poster,renderer}) {
  const data=structuredClone(state),selected={...view,format:'dual'};
  const rendered=renderer.renderPrint(data,month,meta,model,poster,selected);
  if(rendered.fatal)throw Error('LAYOUT_BLOCKED');
  const box=/viewBox="0 0 (\d+) (\d+)"/.exec(rendered.clinics);
  if(!box||Number(box[1])!==3508||Number(box[2])!==4960)throw Error('INVALID_WEBSITE_LAYOUT');
  return Object.freeze({month,topClinicId:selected.topClinicId||meta.clinics[0].id,
    name:renderer.webExportName(selected,month,meta),svg:rendered.clinics,
    width:2480,height:3506,complete:rendered.complete});
}
async function png(snapshot,env=root) {
  await env.document.fonts.ready;
  const svg=new env.DOMParser().parseFromString(snapshot.svg,'image/svg+xml').documentElement;
  if(svg.nodeName!=='svg')throw Error('INVALID_WEBSITE_LAYOUT');
  svg.setAttribute('width',String(snapshot.width));svg.setAttribute('height',String(snapshot.height));
  const url=env.URL.createObjectURL(new env.Blob([new env.XMLSerializer().serializeToString(svg)],{type:'image/svg+xml'}));
  try {
    const image=new env.Image();image.src=url;await image.decode();
    const canvas=env.document.createElement('canvas');canvas.width=snapshot.width;canvas.height=snapshot.height;
    const ctx=canvas.getContext('2d');if(!ctx)throw Error('PNG_UNAVAILABLE');
    ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(image,0,0,canvas.width,canvas.height);
    const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
    if(!blob)throw Error('PNG_UNAVAILABLE');
    return blob;
  } finally {env.URL.revokeObjectURL(url);}
}
const api={websiteSnapshot,png};
if(typeof module!=='undefined'&&module.exports)module.exports=api;
root.CalendarExport=api;
})(typeof globalThis!=='undefined'?globalThis:window);
