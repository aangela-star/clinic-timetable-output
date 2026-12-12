module.exports = function handler(req, res) {
  const preview=process.env.VERCEL_ENV === 'preview' && process.env.VERCEL_GIT_COMMIT_REF === 'feat/calendar-release';
  const secret=String(process.env.CLINIC_SERVER_SECRET || '');
  const {createProvider}=require('../lib/publish-provider');
  const publishChannels=['jinan-website','yian-website'].filter(channel=>createProvider({channel}).publishReady);
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.statusCode = 200;
  res.end(JSON.stringify({preview,...(publishChannels.length?{publishChannels}:{}),...(preview?{cloudLoginReady:secret.length>=32,cloudLoginIssue:secret.length>=32?null:secret.length===0?'missing':'invalid-length'}:{})}));
};
