import sharp from 'sharp';

export const MAX_IMAGE_BYTES = 3 * 1024 * 1024;
const formats = { 'image/jpeg': 'jpeg', 'image/png': 'png', 'image/webp': 'webp' };
export function supportedImageType(type) { return Object.hasOwn(formats, type); }

export async function readImageBody(request) {
  const length = request.headers.get('content-length');
  if (length !== null && (!/^\d+$/.test(length) || Number(length) > MAX_IMAGE_BYTES)) throw new Error('Image too large.');
  const reader = request.body?.getReader();
  if (!reader) throw new Error('Missing image.');
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_IMAGE_BYTES) { await reader.cancel(); throw new Error('Image too large.'); }
      chunks.push(Buffer.from(value));
    }
  } finally { reader.releaseLock(); }
  if (!size) throw new Error('Missing image.');
  return Buffer.concat(chunks, size);
}

export async function normalizeProductImage(bytes, type) {
  if (!supportedImageType(type) || !Buffer.isBuffer(bytes) || !bytes.length || bytes.length > MAX_IMAGE_BYTES) throw new Error('Invalid image.');
  const signature = type === 'image/jpeg' ? bytes.subarray(0, 3).equals(Buffer.from([255,216,255])) : type === 'image/png' ? bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])) : bytes.toString('ascii',0,4) === 'RIFF' && bytes.toString('ascii',8,12) === 'WEBP';
  if (!signature) throw new Error('Image type mismatch.');
  const image = sharp(bytes, { limitInputPixels: 16_000_000, failOn: 'warning' });
  const meta = await image.metadata();
  if (meta.format !== formats[type] || !meta.width || !meta.height || meta.width > 4096 || meta.height > 4096 || meta.width * meta.height > 16_000_000 || (meta.pages ?? 1) !== 1) throw new Error('Unsupported image dimensions or format.');
  const output = await image.rotate().resize(2048, 2048, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 85 }).toBuffer();
  if (!output.length || output.length > MAX_IMAGE_BYTES) throw new Error('Processed image too large.');
  return output;
}
