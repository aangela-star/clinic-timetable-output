'use strict';
const {hasValidSession}=require('../lib/server-session');
const {createPublishApi}=require('../lib/publish-api');
const {createProvider}=require('../lib/publish-provider');
// Explicit per-site route. Legacy /api/publish remains compatible.
function createHandler({provider=createProvider}={}){
 return async(req,res)=>{
  res.setHeader('Cache-Control','no-store');res.setHeader('Content-Type','application/json');
  let valid=false;try{valid=hasValidSession(req);}catch(_){}
  if(!valid){res.statusCode=401;return res.end(JSON.stringify({ok:false,error:'AUTH_REQUIRED'}));}
  const channel=req.query?.channel;
  if(!['jinan-website','yian-website'].includes(channel)){res.statusCode=400;return res.end(JSON.stringify({ok:false,error:'INVALID_TARGET'}));}
  return createPublishApi({adapter:provider({channel}).adapter})(req,res);
 };
}
module.exports=createHandler();module.exports.createHandler=createHandler;
