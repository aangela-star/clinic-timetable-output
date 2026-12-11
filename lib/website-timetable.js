// Website timetable image: one fixed address per clinic that always serves the image last
// published from the generator, plus the one before it for a quick rollback.
//
// Storage is a PRIVATE Vercel Blob store connected to this project. Nothing in it is reachable
// directly; the only public read is api/website-timetable/[clinic].js, which streams the current
// image. Publishing and rollback go through api/website-publish.js behind the signed session.
//
// Layout per clinic (pathnames inside the store):
//   website/<clinic>/current        the image the clinic website shows
//   website/<clinic>/current.json   { month, name, contentType, bytes, publishedAt }
//   website/<clinic>/previous       the image before the last publish (rollback target)
//   website/<clinic>/previous.json
//
// The store is injected so tests never touch the network.

const CLINICS = Object.freeze({
  // topClinicId is the generator's clinic id that must be on the upper half of the sheet.
  jinan: Object.freeze({ label: '晉安', topClinicId: 'jin' }),
});

const MAX_IMAGE_BYTES = 3 * 1024 * 1024;
const MIN_IMAGE_BYTES = 1024;
// How long the blob store's own CDN may keep an overwritten blob. 60 s is the minimum allowed.
const BLOB_CACHE_SECONDS = 60;

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function fail(code, message, status = 400) {
  const error = new Error(message || code);
  error.code = code;
  error.status = status;
  return error;
}

function clinicConfig(clinic) {
  const key = String(clinic || '').replace(/\.(png|jpe?g)$/i, '');
  if (!Object.prototype.hasOwnProperty.call(CLINICS, key)) throw fail('UNKNOWN_CLINIC', '不支援的院所。', 404);
  return { key, ...CLINICS[key] };
}

function paths(clinicKey) {
  const base = `website/${clinicKey}/`;
  return {
    current: `${base}current`,
    currentMeta: `${base}current.json`,
    previous: `${base}previous`,
    previousMeta: `${base}previous.json`,
  };
}

// Content type comes from the bytes themselves, never from the request.
function detectImageType(bytes) {
  if (!Buffer.isBuffer(bytes)) return null;
  if (bytes.length >= 8 && bytes.subarray(0, 8).equals(PNG_SIGNATURE)) return 'image/png';
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  return null;
}

function validMonth(month) {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(String(month || ''));
}

function validName(name) {
  const text = String(name || '');
  return text.length > 0 && text.length <= 40 && !/[\\/<>"'\u0000-\u001f]/.test(text);
}

function validateUpload({ bytes, month, name }) {
  if (!validMonth(month)) throw fail('INVALID_MONTH', '月份格式不正確。');
  if (!validName(name)) throw fail('INVALID_NAME', '檔名不正確。');
  if (!Buffer.isBuffer(bytes) || bytes.length < MIN_IMAGE_BYTES) throw fail('INVALID_IMAGE', '圖片內容是空的或不完整。');
  if (bytes.length > MAX_IMAGE_BYTES) throw fail('IMAGE_TOO_LARGE', '圖片超過 3MB，請重新產生。', 413);
  const contentType = detectImageType(bytes);
  if (!contentType) throw fail('INVALID_IMAGE', '只接受 PNG 或 JPEG 圖片。');
  return contentType;
}

async function readMeta(store, pathname) {
  const text = await store.readText(pathname);
  if (text == null) return null;
  try {
    const meta = JSON.parse(text);
    return meta && typeof meta === 'object' ? meta : null;
  } catch (_) {
    return null;
  }
}

async function getStatus(store, clinic) {
  const config = clinicConfig(clinic);
  const p = paths(config.key);
  const [current, previous] = await Promise.all([readMeta(store, p.currentMeta), readMeta(store, p.previousMeta)]);
  return { clinic: config.key, label: config.label, current, previous };
}

// Order matters: the current image is copied to "previous" BEFORE it is overwritten, so a failure
// part way leaves either the old image in place or a rollback target that holds it.
async function publish(store, { clinic, bytes, month, name, now = new Date() }) {
  const config = clinicConfig(clinic);
  const contentType = validateUpload({ bytes, month, name });
  const p = paths(config.key);

  const currentMeta = await readMeta(store, p.currentMeta);
  if (currentMeta && (await store.exists(p.current))) {
    await store.copy(p.current, p.previous, { contentType: currentMeta.contentType || 'image/png' });
    await store.putText(p.previousMeta, JSON.stringify(currentMeta));
  }

  const meta = { month, name, contentType, bytes: bytes.length, publishedAt: now.toISOString() };
  await store.putBytes(p.current, bytes, { contentType });
  await store.putText(p.currentMeta, JSON.stringify(meta));
  return { clinic: config.key, label: config.label, current: meta, previous: currentMeta || null };
}

// Puts the previous image back. The image being replaced becomes the new "previous", so a
// rollback can itself be undone by rolling back again.
async function rollback(store, { clinic, now = new Date() }) {
  const config = clinicConfig(clinic);
  const p = paths(config.key);
  const previousMeta = await readMeta(store, p.previousMeta);
  if (!previousMeta || !(await store.exists(p.previous))) throw fail('NO_PREVIOUS', '還沒有上一張可以換回。', 409);
  const currentMeta = await readMeta(store, p.currentMeta);

  const swap = `website/${config.key}/swap`;
  await store.copy(p.previous, swap, { contentType: previousMeta.contentType || 'image/png' });
  if (currentMeta && (await store.exists(p.current))) {
    await store.copy(p.current, p.previous, { contentType: currentMeta.contentType || 'image/png' });
    await store.putText(p.previousMeta, JSON.stringify(currentMeta));
  }
  await store.copy(swap, p.current, { contentType: previousMeta.contentType || 'image/png' });
  const restored = { ...previousMeta, restoredAt: now.toISOString() };
  await store.putText(p.currentMeta, JSON.stringify(restored));
  await store.remove(swap);
  return { clinic: config.key, label: config.label, current: restored, previous: currentMeta || null };
}

// ---- Vercel Blob adapter (private store) ----

function blobConfigured(env = process.env) {
  return Boolean(env.BLOB_READ_WRITE_TOKEN || env.BLOB_STORE_ID);
}

function createBlobStore(sdk = require('@vercel/blob')) {
  const access = 'private';
  const write = { access, allowOverwrite: true, addRandomSuffix: false, cacheControlMaxAge: BLOB_CACHE_SECONDS };

  async function streamToBuffer(stream) {
    const chunks = [];
    for await (const chunk of stream) chunks.push(Buffer.from(chunk));
    return Buffer.concat(chunks);
  }

  return {
    async exists(pathname) {
      try {
        await sdk.head(pathname);
        return true;
      } catch (error) {
        if (error instanceof sdk.BlobNotFoundError) return false;
        throw error;
      }
    },
    async readText(pathname) {
      // Metadata must reflect the latest write, so it skips the CDN cache.
      const result = await sdk.get(pathname, { access, useCache: false });
      if (!result || result.statusCode !== 200) return null;
      return (await streamToBuffer(result.stream)).toString('utf8');
    },
    async putText(pathname, text) {
      await sdk.put(pathname, text, { ...write, contentType: 'application/json; charset=utf-8' });
    },
    async putBytes(pathname, bytes, { contentType }) {
      await sdk.put(pathname, bytes, { ...write, contentType });
    },
    async copy(from, to, { contentType }) {
      await sdk.copy(from, to, { ...write, contentType });
    },
    async remove(pathname) {
      await sdk.del(pathname);
    },
    // For the public image route: CDN-cached read, with an ETag for 304 answers.
    async getImage(pathname, ifNoneMatch) {
      return sdk.get(pathname, { access, ifNoneMatch: ifNoneMatch || undefined });
    },
  };
}

module.exports = {
  BLOB_CACHE_SECONDS,
  CLINICS,
  MAX_IMAGE_BYTES,
  blobConfigured,
  clinicConfig,
  createBlobStore,
  detectImageType,
  getStatus,
  paths,
  publish,
  rollback,
  validateUpload,
};
