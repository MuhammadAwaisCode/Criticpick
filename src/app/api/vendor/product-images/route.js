import { getProductMediaWriter } from '@/lib/product-media-writer.mjs';
import { createHash } from 'node:crypto';
import { createClient } from '@/lib/supabase/server';
import { getAccount, getVendorStatus } from '@/lib/permissions.js';
import { isUuid } from '@/lib/vendor-catalogue-input';
import { MAX_IMAGE_BYTES, supportedImageType, readImageBody, normalizeProductImage } from '@/lib/product-image-processing';

export const runtime = 'nodejs';
const bucket = 'product-image-drafts';
const reply = (status, body) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const fail = (status, error) => reply(status, { success: false, error });

export async function POST(request) {
  try {
    const url = new URL(request.url);
    const appOrigin = process.env.PRODUCT_IMAGE_APP_ORIGIN || url.origin;
    if (request.headers.get('origin') !== appOrigin) return fail(403, 'Invalid request origin.');
    const type = request.headers.get('content-type');
    const productId = url.searchParams.get('productId');
    const imageId = url.searchParams.get('imageId');
    const order = url.searchParams.get('sortOrder');
    if (!supportedImageType(type) || !isUuid(productId) || !isUuid(imageId) || !/^[0-9]$/.test(order ?? '')) return fail(400, 'Invalid image request.');
    const db = await createClient();
    const account = await getAccount(db);
    if (await getVendorStatus(db, account) !== 'active') return fail(403, 'Approved vendor required.');
    const path = `${account.id.toLowerCase()}/${productId.toLowerCase()}/${imageId.toLowerCase()}.webp`;
    const permission = await db.rpc('cp_draft_image_path_allowed', { p_path: path });
    if (permission.error || permission.data !== true) return fail(403, 'Authorized unpublished product required.');
    const rows = await db.from('product_images').select('id,storage_path,sort_order,is_main').eq('product_id', productId).eq('storage_bucket', bucket).limit(11);
    if (rows.error || !Array.isArray(rows.data)) return fail(503, 'Image records could not be verified. Retry the same image.');
    const existing = rows.data.find(row => row.storage_path === path);
    if (!existing && rows.data.length >= 10) return fail(409, 'Maximum 10 registered images per product.');
    if (existing && existing.sort_order !== Number(order)) return fail(409, 'Existing image order differs.');
    let bytes;
    try { bytes = await normalizeProductImage(await readImageBody(request), type); }
    catch { return fail(400, 'Invalid image: use a valid still JPEG, PNG or WebP, up to 3 MiB and 4096 pixels per side (16 MP maximum).'); }
    const reservation = await db.rpc('cp_reserve_product_image', {
      p_product_id: productId.toLowerCase(),
      p_image_id: imageId.toLowerCase()
    });

    if (reservation.error || reservation.data !== path) {
      return fail(
        reservation.error?.code === '42501' ? 403 : 409,
        'Upload reservation unavailable. Check image limits or reservation expiry.'
      );
    }

    const trusted = await getProductMediaWriter();
    const storage = trusted.storage.from(bucket);
    if (!existing) {
      const upload = await storage.upload(path, bytes, { contentType: 'image/webp', upsert: false, cacheControl: '3600' });
      if (!upload.error && upload.data?.path !== path) return fail(503, 'Upload not confirmed. Retry the same image.');
    }
    // Verify the persisted bytes even after an uncertain upload response. Never overwrite or delete.
    const identity = await trusted.rpc('cp_media_writer_object_identity', { p_path: path });
    if (identity.error || !identity.data) return fail(503, 'Stored image identity not confirmed. Retry the same image.');
    const stored = await storage.download(path);
    if (stored.error || !stored.data || stored.data.size > MAX_IMAGE_BYTES) return fail(503, 'Private image not confirmed. Retry the same image.');
    if (!Buffer.from(await stored.data.arrayBuffer()).equals(bytes)) return fail(409, 'Stored image differs. Contact support; no overwrite performed.');
    const receipt = await trusted.rpc('cp_media_writer_record_validation', { p_path: path, p_identity: identity.data, p_sha256: createHash('sha256').update(bytes).digest('hex') });
    if (receipt.error || receipt.data !== true) return fail(503, 'Image validation not confirmed. Retry the same image.');
    const result = await db.rpc('register_product_image', { p_product_id: productId.toLowerCase(), p_storage_path: path, p_alt_text: null, p_sort_order: Number(order) });
    const data = result.data;
    if (result.error || !isUuid(data?.image_id) || data.product_id !== productId.toLowerCase() || data.storage_bucket !== bucket || data.storage_path !== path || typeof data.is_main !== 'boolean' || typeof data.created !== 'boolean') return fail(503, 'Registration not confirmed. Retry the same image; do not select a replacement.');
    return reply(200, { success: true, imageId: data.image_id, isMain: data.is_main });
  } catch { return fail(503, 'Image operation not confirmed. Retry the same image.'); }
}
