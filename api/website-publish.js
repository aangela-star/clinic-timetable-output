// Publish the generator's website image to a clinic's fixed address, or put the previous image
// back. Only for a signed-in generator session (same cookie as the schedule proxy); the browser
// never sees a storage credential.
//
//   GET  /api/website-publish?clinic=jinan                -> what the address shows now
//   POST { action:'publish', clinic, month, name, image } -> image is base64 PNG or JPEG
//   POST { action:'rollback', clinic }                    -> previous image back
const { hasValidSession } = require('../lib/server-session');
const site = require('../lib/website-timetable');

const MESSAGES = {
  STORE_NOT_CONFIGURED: '官網圖片儲存空間還沒建立，或還沒連到這個 Vercel 專案。',
  PUBLISH_FAILED: '發布失敗，官網圖片沒有更換。請稍後再試。',
};

function json(res, status, payload) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(payload));
}

function publicUrl(req, clinic) {
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '');
  return host ? `https://${host}/api/website-timetable/${clinic}` : `/api/website-timetable/${clinic}`;
}

function createPublishHandler({ store, configured = site.blobConfigured, session = hasValidSession } = {}) {
  return async function handler(req, res) {
    try {
      if (!session(req)) return json(res, 401, { ok: false, error: 'AUTH_REQUIRED', message: '請重新登入後再操作。' });
      if (req.method !== 'GET' && req.method !== 'POST') {
        res.setHeader('Allow', 'GET, POST');
        return json(res, 405, { ok: false, error: 'METHOD_NOT_ALLOWED' });
      }
      if (!store && !configured()) return json(res, 503, { ok: false, error: 'STORE_NOT_CONFIGURED', message: MESSAGES.STORE_NOT_CONFIGURED });
      const blobStore = store || site.createBlobStore();

      if (req.method === 'GET') {
        const status = await site.getStatus(blobStore, req.query && req.query.clinic);
        return json(res, 200, { ok: true, ...status, url: publicUrl(req, status.clinic) });
      }

      const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});
      if (body.action === 'publish') {
        const bytes = Buffer.from(String(body.image || ''), 'base64');
        const result = await site.publish(blobStore, { clinic: body.clinic, bytes, month: body.month, name: body.name });
        return json(res, 200, { ok: true, ...result, url: publicUrl(req, result.clinic) });
      }
      if (body.action === 'rollback') {
        const result = await site.rollback(blobStore, { clinic: body.clinic });
        return json(res, 200, { ok: true, ...result, url: publicUrl(req, result.clinic) });
      }
      return json(res, 400, { ok: false, error: 'INVALID_REQUEST' });
    } catch (error) {
      if (error && error.status) return json(res, error.status, { ok: false, error: error.code, message: error.message });
      console.error(`website publish failed code=${(error && (error.code || error.name)) || 'UNKNOWN'}`);
      return json(res, 502, { ok: false, error: 'PUBLISH_FAILED', message: MESSAGES.PUBLISH_FAILED });
    }
  };
}

module.exports = createPublishHandler();
module.exports.createPublishHandler = createPublishHandler;
