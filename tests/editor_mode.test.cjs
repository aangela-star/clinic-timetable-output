const test=require('node:test'),assert=require('node:assert/strict');
const handler=require('../api/editor-mode');
function mode(env,branch){const oldEnv=process.env.VERCEL_ENV,oldBranch=process.env.VERCEL_GIT_COMMIT_REF;try{process.env.VERCEL_ENV=env;process.env.VERCEL_GIT_COMMIT_REF=branch;let payload;handler({}, {setHeader(){},end(s){payload=JSON.parse(s)}});return payload.preview}finally{if(oldEnv===undefined)delete process.env.VERCEL_ENV;else process.env.VERCEL_ENV=oldEnv;if(oldBranch===undefined)delete process.env.VERCEL_GIT_COMMIT_REF;else process.env.VERCEL_GIT_COMMIT_REF=oldBranch}}
test('only the approved calendar preview is passwordless',()=>{assert.equal(mode('preview','feat/calendar-release'),true);assert.equal(mode('production','feat/calendar-release'),false);assert.equal(mode('preview','other'),false);assert.equal(mode('development','feat/calendar-release'),false)});

test('cloud readiness reveals only safe status, never the secret',()=>{const old=process.env.CLINIC_SERVER_SECRET,env=process.env.VERCEL_ENV,branch=process.env.VERCEL_GIT_COMMIT_REF;try{process.env.VERCEL_ENV='preview';process.env.VERCEL_GIT_COMMIT_REF='feat/calendar-release';for(const [value,ready,issue] of [['',false,'missing'],['short',false,'invalid-length'],['x'.repeat(32),true,null]]){process.env.CLINIC_SERVER_SECRET=value;let result;handler({}, {setHeader(){},end(s){result=JSON.parse(s)}});assert.equal(result.cloudLoginReady,ready);assert.equal(result.cloudLoginIssue,issue);assert.deepEqual(Object.keys(result).sort(),['cloudLoginIssue','cloudLoginReady','preview']);}}finally{if(old===undefined)delete process.env.CLINIC_SERVER_SECRET;else process.env.CLINIC_SERVER_SECRET=old;if(env===undefined)delete process.env.VERCEL_ENV;else process.env.VERCEL_ENV=env;if(branch===undefined)delete process.env.VERCEL_GIT_COMMIT_REF;else process.env.VERCEL_GIT_COMMIT_REF=branch}});

test('only configured websites appear in editor mode, independently and without credentials',()=>{
 const previous={...process.env};
 try{
  const read=()=>{let result;handler({}, {setHeader(){},end(s){result=JSON.parse(s)}});return result};
  Object.assign(process.env,{VERCEL_ENV:'production',CLINIC_SERVER_SECRET:'x'.repeat(40),
   PUBLISH_FLOW_ENABLED:'false',YIAN_PUBLISH_FLOW_ENABLED:'true',YIAN_PUBLISH_IMAGE_ENABLED:'true',
   YIAN_PUBLISH_PUBLIC_PAGE_URL:'https://www.ian-tainan.com/time.html',
   YIAN_PUBLISH_PUBLIC_IMAGE_URL:'https://clinic-timetable-output.vercel.app/api/publish-image?channel=yian-website',
   YIAN_PUBLISH_PUBLIC_TARGET_SHA256:'a'.repeat(64)});
  assert.deepEqual(read(),{preview:false,publishChannels:['yian-website']});
  process.env.YIAN_PUBLISH_IMAGE_ENABLED='false';
  assert.deepEqual(read(),{preview:false});
 }finally{
  for(const key of Object.keys(process.env))if(!(key in previous))delete process.env[key];
  Object.assign(process.env,previous);
 }
});
