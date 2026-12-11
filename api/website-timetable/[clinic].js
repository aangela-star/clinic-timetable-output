// Public, fixed image address for a clinic website, e.g.
//   https://clinic-timetable-output.vercel.app/api/website-timetable/jinan
// It always serves the image last published from the generator. The clinic website points its
// timetable <img> here once; after that, publishing in the generator is the only monthly step.
//
// Caching: the image is public clinic information, so the response is cacheable by browsers and
// by Vercel's CDN for a few minutes. That keeps reads from the private blob store rare (the store
// has small free monthly limits) while a newly published image still shows within minutes.
const { Readable } = require('node:stream');
const { blobConfigured, clinicConfig, createBlobStore, paths } = require('../../lib/website-timetable');

const CACHE_CONTROL = 'public, max-age=300, s-maxage=600, stale-while-revalidate=86400';

function createImageHandler({ store, configured = blobConfigured } = {}) {
  return async function handler(req, res) {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.setHeader('Allow', 'GET, HEAD');
      res.statusCode = 405;
      return res.end();
    }
    let config;
    try {
      config = clinicConfig(req.query && req.query.clinic);
    } catch (_) {
      res.setHeader('Cache-Control', 'no-store');
      res.statusCode = 404;
      return res.end();
    }
    if (!store && !configured()) {
      res.setHeader('Cache-Control', 'no-store');
      res.statusCode = 503;
      return res.end();
    }
    try {
      const blobStore = store || createBlobStore();
      const result = await blobStore.getImage(paths(config.key).current, req.headers['if-none-match']);
      if (!result) {
        res.setHeader('Cache-Control', 'no-store');
        res.statusCode = 404;
        return res.end();
      }
      res.setHeader('Cache-Control', CACHE_CONTROL);
      res.setHeader('ETag', result.blob.etag);
      if (result.statusCode === 304) {
        res.statusCode = 304;
        return res.end();
      }
      res.setHeader('Content-Type', result.blob.contentType === 'image/jpeg' ? 'image/jpeg' : 'image/png');
      res.statusCode = 200;
      if (req.method === 'HEAD' || !result.stream) return res.end();
      return Readable.fromWeb(result.stream).pipe(res);
    } catch (error) {
      console.error(`website timetable read failed clinic=${config.key} code=${(error && (error.code || error.name)) || 'UNKNOWN'}`);
      res.setHeader('Cache-Control', 'no-store');
      res.statusCode = 502;
      return res.end();
    }
  };
}

module.exports = createImageHandler();
module.exports.createImageHandler = createImageHandler;
module.exports.CACHE_CONTROL = CACHE_CONTROL;
