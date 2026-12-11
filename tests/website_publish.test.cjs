// 官網一鍵發布: fixed public image address per clinic, publish / rollback behind the session.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { Writable } = require('node:stream');

const site = require('../lib/website-timetable.js');
const { createPublishHandler } = require('../api/website-publish.js');
const { createImageHandler, CACHE_CONTROL } = require('../api/website-timetable/[clinic].js');

const root = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(4000, 1)]);
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(4000, 2)]);

function memoryStore() {
  const files = new Map();
  const ops = [];
  return {
    files,
    ops,
    async exists(p) { return files.has(p); },
    async readText(p) { return files.has(p) ? files.get(p).bytes.toString('utf8') : null; },
    async putText(p, text) { ops.push(['put', p]); files.set(p, { bytes: Buffer.from(text), contentType: 'application/json' }); },
    async putBytes(p, bytes, { contentType }) { ops.push(['put', p]); files.set(p, { bytes: Buffer.from(bytes), contentType }); },
    async copy(from, to, { contentType }) {
      ops.push(['copy', from, to]);
      if (!files.has(from)) throw Error('missing ' + from);
      files.set(to, { bytes: Buffer.from(files.get(from).bytes), contentType });
    },
    async remove(p) { ops.push(['del', p]); files.delete(p); },
    async getImage(p, ifNoneMatch) {
      if (!files.has(p)) return null;
      const f = files.get(p);
      const etag = '"' + f.bytes.length + '-' + f.bytes[f.bytes.length - 1] + '"';
      if (ifNoneMatch === etag) return { statusCode: 304, stream: null, blob: { etag, contentType: null } };
      return { statusCode: 200, stream: new Blob([f.bytes]).stream(), blob: { etag, contentType: f.contentType } };
    },
  };
}

function fakeRes() {
  const chunks = [];
  const res = new Writable({ write(chunk, _enc, cb) { chunks.push(Buffer.from(chunk)); cb(); } });
  res.headers = {};
  res.statusCode = 200;
  res.setHeader = (k, v) => { res.headers[k.toLowerCase()] = v; };
  const end = res.end.bind(res);
  res.end = (data) => { if (data) chunks.push(Buffer.from(data)); return end(); };
  res.done = new Promise((resolve) => res.on('finish', resolve));
  res.body = () => Buffer.concat(chunks);
  res.json = () => JSON.parse(res.body().toString('utf8'));
  return res;
}

async function call(handler, req) {
  const res = fakeRes();
  await handler({ headers: { host: 'clinic-timetable-output.vercel.app' }, query: {}, ...req }, res);
  await res.done;
  return res;
}

// ---- core ----

test('only 晉安 is a publish target for now, with 晉安 on the upper half', () => {
  assert.deepEqual(Object.keys(site.CLINICS), ['jinan']);
  assert.equal(site.CLINICS.jinan.topClinicId, 'jin');
  assert.equal(site.clinicConfig('jinan.png').key, 'jinan');
  assert.throws(() => site.clinicConfig('yian'), (e) => e.code === 'UNKNOWN_CLINIC');
  assert.throws(() => site.clinicConfig('../x'), (e) => e.code === 'UNKNOWN_CLINIC');
});

test('the image type comes from the bytes, and bad uploads are refused', () => {
  assert.equal(site.detectImageType(PNG), 'image/png');
  assert.equal(site.detectImageType(JPEG), 'image/jpeg');
  assert.equal(site.detectImageType(Buffer.from('<svg>' + 'x'.repeat(2000))), null);
  const ok = { bytes: PNG, month: '2026-12', name: '官網雙院晉安上十二月' };
  assert.equal(site.validateUpload(ok), 'image/png');
  assert.throws(() => site.validateUpload({ ...ok, month: '2026-13' }), (e) => e.code === 'INVALID_MONTH');
  assert.throws(() => site.validateUpload({ ...ok, name: 'a/b' }), (e) => e.code === 'INVALID_NAME');
  assert.throws(() => site.validateUpload({ ...ok, bytes: Buffer.alloc(10) }), (e) => e.code === 'INVALID_IMAGE');
  assert.throws(() => site.validateUpload({ ...ok, bytes: Buffer.concat([PNG, Buffer.alloc(site.MAX_IMAGE_BYTES)]) }), (e) => e.code === 'IMAGE_TOO_LARGE');
});

test('first publish writes current; the next one keeps the old image as previous first', async () => {
  const store = memoryStore();
  const first = await site.publish(store, { clinic: 'jinan', bytes: PNG, month: '2026-12', name: '官網雙院晉安上十二月', now: new Date('2026-12-11T10:00:00Z') });
  assert.equal(first.previous, null);
  assert.equal(store.files.has('website/jinan/previous'), false);

  store.ops.length = 0;
  const second = await site.publish(store, { clinic: 'jinan', bytes: JPEG, month: '2027-01', name: '官網雙院晉安上一月' });
  assert.deepEqual(store.ops[0], ['copy', 'website/jinan/current', 'website/jinan/previous'], 'old image saved before overwrite');
  assert.equal(second.previous.name, '官網雙院晉安上十二月');
  assert.equal(second.current.contentType, 'image/jpeg');
  assert.ok(store.files.get('website/jinan/previous').bytes.equals(PNG));
  assert.ok(store.files.get('website/jinan/current').bytes.equals(JPEG));
});

test('rollback swaps current and previous, so it can be undone', async () => {
  const store = memoryStore();
  await assert.rejects(site.rollback(store, { clinic: 'jinan' }), (e) => e.code === 'NO_PREVIOUS');
  await site.publish(store, { clinic: 'jinan', bytes: PNG, month: '2026-12', name: '十二月' });
  await site.publish(store, { clinic: 'jinan', bytes: JPEG, month: '2027-01', name: '一月' });
  const back = await site.rollback(store, { clinic: 'jinan' });
  assert.equal(back.current.name, '十二月');
  assert.ok(back.current.restoredAt);
  assert.ok(store.files.get('website/jinan/current').bytes.equals(PNG));
  assert.ok(store.files.get('website/jinan/previous').bytes.equals(JPEG));
  assert.equal(store.files.has('website/jinan/swap'), false);
  const again = await site.rollback(store, { clinic: 'jinan' });
  assert.equal(again.current.name, '一月');
});

test('the blob adapter always writes private, fixed, overwritable paths with a 60 s cache', async () => {
  const calls = [];
  class BlobNotFoundError extends Error {}
  const sdk = {
    BlobNotFoundError,
    put: async (...a) => calls.push(['put', ...a]),
    copy: async (...a) => calls.push(['copy', ...a]),
    del: async (...a) => calls.push(['del', ...a]),
    head: async (p) => { if (p.endsWith('missing')) throw new BlobNotFoundError(); return {}; },
    get: async (p, o) => { calls.push(['get', p, o]); return null; },
  };
  const store = site.createBlobStore(sdk);
  await store.putBytes('website/jinan/current', PNG, { contentType: 'image/png' });
  await store.copy('website/jinan/current', 'website/jinan/previous', { contentType: 'image/png' });
  assert.equal(await store.exists('website/jinan/missing'), false);
  assert.equal(await store.exists('website/jinan/current'), true);
  assert.equal(await store.readText('website/jinan/current.json'), null);
  for (const c of calls.filter((x) => x[0] === 'put' || x[0] === 'copy')) {
    const options = c[c.length - 1];
    assert.equal(options.access, 'private');
    assert.equal(options.allowOverwrite, true);
    assert.equal(options.addRandomSuffix, false);
    assert.equal(options.cacheControlMaxAge, 60);
  }
  assert.deepEqual(calls.find((x) => x[0] === 'get')[2], { access: 'private', useCache: false });
});

// ---- publish API ----

const okSession = () => true;

test('publish API needs the signed session and a configured store', async () => {
  const denied = await call(createPublishHandler({ store: memoryStore(), session: () => false }), { method: 'GET' });
  assert.equal(denied.statusCode, 401);
  const unconfigured = await call(createPublishHandler({ configured: () => false, session: okSession }), { method: 'GET', query: { clinic: 'jinan' } });
  assert.equal(unconfigured.statusCode, 503);
  assert.equal(unconfigured.json().error, 'STORE_NOT_CONFIGURED');
});

test('publish API publishes, reports the fixed address, and rolls back', async () => {
  const store = memoryStore();
  const handler = createPublishHandler({ store, session: okSession });
  const pub = await call(handler, { method: 'POST', body: { action: 'publish', clinic: 'jinan', month: '2026-12', name: '官網雙院晉安上十二月', image: PNG.toString('base64') } });
  assert.equal(pub.statusCode, 200);
  assert.equal(pub.json().url, 'https://clinic-timetable-output.vercel.app/api/website-timetable/jinan');
  const status = await call(handler, { method: 'GET', query: { clinic: 'jinan' } });
  assert.equal(status.json().current.name, '官網雙院晉安上十二月');
  const noPrev = await call(handler, { method: 'POST', body: { action: 'rollback', clinic: 'jinan' } });
  assert.equal(noPrev.statusCode, 409);
  const bad = await call(handler, { method: 'POST', body: { action: 'publish', clinic: 'jinan', month: '2026-12', name: 'x', image: Buffer.from('not an image'.repeat(200)).toString('base64') } });
  assert.equal(bad.statusCode, 400);
  assert.equal(store.files.get('website/jinan/current').bytes.equals(PNG), true, 'a refused upload leaves the live image alone');
  const unknown = await call(handler, { method: 'POST', body: { action: 'delete', clinic: 'jinan' } });
  assert.equal(unknown.statusCode, 400);
});

test('a storage failure answers 502 with a message and no internals', async () => {
  const store = memoryStore();
  store.putBytes = async () => { throw Object.assign(Error('token vercel_blob_rw_secret'), { code: 'X' }); };
  const res = await call(createPublishHandler({ store, session: okSession }), { method: 'POST', body: { action: 'publish', clinic: 'jinan', month: '2026-12', name: 'n', image: PNG.toString('base64') } });
  assert.equal(res.statusCode, 502);
  assert.doesNotMatch(res.body().toString(), /vercel_blob_rw/);
});

// ---- public image address ----

test('the fixed address serves the current image with short public caching and ETag', async () => {
  const store = memoryStore();
  const handler = createImageHandler({ store });
  const empty = await call(handler, { method: 'GET', query: { clinic: 'jinan' } });
  assert.equal(empty.statusCode, 404);
  await site.publish(store, { clinic: 'jinan', bytes: PNG, month: '2026-12', name: 'n' });
  const res = await call(handler, { method: 'GET', query: { clinic: 'jinan' } });
  assert.equal(res.statusCode, 200);
  assert.equal(res.headers['content-type'], 'image/png');
  assert.equal(res.headers['cache-control'], CACHE_CONTROL);
  assert.match(CACHE_CONTROL, /s-maxage=600/);
  assert.ok(res.body().equals(PNG));
  const again = await call(handler, { method: 'GET', query: { clinic: 'jinan' }, headers: { 'if-none-match': res.headers.etag } });
  assert.equal(again.statusCode, 304);
});

test('the fixed address refuses unknown clinics, writes, and a missing store', async () => {
  assert.equal((await call(createImageHandler({ store: memoryStore() }), { method: 'GET', query: { clinic: 'yian' } })).statusCode, 404);
  assert.equal((await call(createImageHandler({ store: memoryStore() }), { method: 'POST', query: { clinic: 'jinan' } })).statusCode, 405);
  assert.equal((await call(createImageHandler({ configured: () => false }), { method: 'GET', query: { clinic: 'jinan' } })).statusCode, 503);
});

// ---- generator wiring ----

test('the generator has its own publish, rollback and status buttons beside 下載官網用 PNG', () => {
  const t = read('calendar-template.js'), s = read('calendar-editor.js');
  for (const id of ['publish-web-jinan', 'rollback-web-jinan', 'status-web-jinan', 'web-publish-status']) assert.ok(t.includes('id=\\"' + id + '\\"'), id);
  const body = s.slice(s.indexOf('async function publishWeb'), s.indexOf('async function rollbackWeb'));
  assert.match(body, /topClinicId:WEB_PUBLISH\.topClinicId/);
  assert.match(body, /V\.renderPrint\(state,month,META,M,P,wv\)/);
  assert.match(body, /if\(r\.fatal\)/);
  assert.match(body, /guardSwitch\(\)/);
  assert.ok((body.match(/window\.confirm\(/g) || []).length >= 2, 'incomplete-month warning and the final confirmation');
  assert.match(s, /const WEB_PUBLISH=\{clinic:'jinan',label:'晉安',topClinicId:'jin'/);
});

test('publishing is disabled in the password-free preview and nothing is read at page start', () => {
  const s = read('calendar-editor.js');
  const wiring = s.slice(s.indexOf("if($('publish-web-jinan')){"));
  assert.match(wiring, /^if\(\$\('publish-web-jinan'\)\)\{if\(preview\)\{\$\('publish-web-jinan'\)\.disabled=true;\$\('rollback-web-jinan'\)\.disabled=true;\$\('status-web-jinan'\)\.disabled=true;/);
  const wiringBlock = wiring.slice(0, wiring.indexOf('\n'));
  assert.doesNotMatch(wiringBlock.replace(/addEventListener\('click',\(\)=>\{webStatus\('查詢中…'\);refreshWebStatus\(\)\}\)/, ''), /refreshWebStatus\(\)\}\}$/);
});

test('the download buttons are unchanged by publishing', () => {
  const s = read('calendar-editor.js');
  const download = s.slice(s.indexOf('async function downloadWebPng'), s.indexOf("$('download-png').addEventListener"));
  assert.match(download, /w=2480/);
  assert.doesNotMatch(download, /website-publish/);
});

test('no storage credential appears in browser code or the repository', () => {
  for (const f of ['calendar-editor.js', 'calendar-template.js', 'index.html', 'lib/website-timetable.js', 'api/website-publish.js']) {
    assert.doesNotMatch(read(f), /vercel_blob_rw_[A-Za-z0-9]/, f);
  }
  assert.doesNotMatch(read('calendar-editor.js'), /BLOB_READ_WRITE_TOKEN/);
});

test('the blob SDK is pinned to an exact version', () => {
  const pkg = JSON.parse(read('package.json'));
  assert.match(pkg.dependencies['@vercel/blob'], /^\d+\.\d+\.\d+$/);
  assert.match(read('.gitignore'), /node_modules/);
});
