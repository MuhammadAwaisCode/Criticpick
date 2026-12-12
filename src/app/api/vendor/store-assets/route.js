import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { getStoreAssetWriter } from '@/lib/store-asset-writer.mjs';
import { createClient } from '@/lib/supabase/server';
import { getAccount, getVendorStatus } from '@/lib/permissions';
import { normalizeProductImage, readImageBody, supportedImageType } from '@/lib/product-image-processing';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const bucket = 'vendor-store-assets';
const headers = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' };
const dimensions = { logo: [500, 500], banner: [1200, 300], favicon: [32, 32] };
const limit = 3145728;
const fail = (status, error) => Response.json({ error }, { status, headers });
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const validKind = kind => Object.hasOwn(dimensions, kind);
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
function version(path, id, kind) {
  if (typeof path !== 'string' || !uuid.test(id)) return null;
  const parts = path.split('/');
  const v = parts[2]?.replace(/\.webp$/, '');
  return parts.length === 3 && parts[0] === id && parts[1] === kind && uuid.test(v || '') && parts[2] === `${v}.webp` ? v : null;
}
function assetUrl(kind, v) { return `/api/vendor/store-assets?kind=${kind}&v=${v}`; }
async function owner() {
  const db = await createClient();
  const account = await getAccount(db);
  return account && await getVendorStatus(db, account) === 'active' ? { db, id: account.id } : null;
}
export async function POST(request) {
  try {
    if (request.headers.get('origin') !== new URL(request.url).origin) return fail(403, 'Invalid origin.');
    const kind = new URL(request.url).searchParams.get('kind');
    if (!validKind(kind)) return fail(400, 'Invalid asset type.');
    const s = await owner();
    if (!s) return fail(403, 'Approved Vendor required.');
    const type = request.headers.get('content-type');
    if (!supportedImageType(type)) return fail(415, 'Use a still JPEG, PNG or WebP image.');
    let bytes;
    try {
      const normalized = await normalizeProductImage(await readImageBody(request), type);
      const [width, height] = dimensions[kind];
      bytes = await sharp(normalized).resize(width, height, { fit: kind === 'banner' ? 'cover' : 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } }).webp({ quality: 85 }).toBuffer();
      if (!bytes.length || bytes.length > limit) throw Error('Invalid output size');
    } catch { return fail(400, 'Invalid image size, dimensions or contents.'); }
    const writer = await getStoreAssetWriter();
    const reserved = await s.db.rpc('cp_store_asset_begin', { p_kind: kind });
    const v = version(reserved.data, s.id, kind);
    if (reserved.error || !v) return fail(409, 'Upload could not be reserved. Please retry later.');
    const upload = await writer.storage.from(bucket).upload(reserved.data, bytes, { contentType: 'image/webp', upsert: false });
    if (upload.error || upload.data?.path !== reserved.data) return fail(503, 'Image upload could not be confirmed.');
    const confirmed = await writer.rpc('cp_store_asset_confirm', { p_path: reserved.data, p_sha256: digest(bytes), p_size: bytes.length });
    if (confirmed.error || confirmed.data !== reserved.data) return fail(409, 'Image replacement was not confirmed. Refresh before retrying.');
    return Response.json({ kind, url: assetUrl(kind, v) }, { headers });
  } catch { return fail(503, 'Store image operation was not confirmed.'); }
}
export async function GET(request) {
  try {
    const s = await owner();
    if (!s) return fail(403, 'Approved Vendor required.');
    const result = await s.db.rpc('cp_store_assets_read');
    const data = result.data;
    if (result.error || !data || typeof data !== 'object' || Array.isArray(data)) return fail(503, 'Store images could not be loaded.');
    const urls = {};
    for (const [kind, record] of Object.entries(data)) {
      if (!validKind(kind) || !record || !/^[0-9a-f]{64}$/.test(record.sha256) || !Number.isInteger(record.size) || record.size < 1 || record.size > limit) return fail(503, 'Invalid store image record.');
      const v = version(record.path, s.id, kind);
      if (!v) return fail(503, 'Invalid store image reference.');
      urls[kind] = assetUrl(kind, v);
    }
    const params = new URL(request.url).searchParams;
    if (!params.has('kind') && !params.has('v')) return Response.json({ assets: urls }, { headers });
    const kind = params.get('kind');
    if (!validKind(kind) || !urls[kind] || params.get('v') !== version(data[kind].path, s.id, kind)) return fail(404, 'Image unavailable.');
    const object = await s.db.storage.from(bucket).download(data[kind].path);
    if (object.error || object.data?.size !== data[kind].size) return fail(404, 'Image unavailable.');
    const bytes = Buffer.from(await object.data.arrayBuffer());
    if (digest(bytes) !== data[kind].sha256) return fail(503, 'Image integrity check failed.');
    return new Response(bytes, { headers: { ...headers, 'Content-Type': 'image/webp' } });
  } catch { return fail(503, 'Store images unavailable.'); }
}
