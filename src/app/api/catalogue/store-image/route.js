
import { createHash } from 'node:crypto';
import { publicCatalogueClient } from '@/lib/public-catalogue-client';
import { isPublicUuid } from '@/lib/public-catalogue-data';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const headers = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'Cross-Origin-Resource-Policy': 'same-origin'
};

const denied = () =>
  new Response(null, { status: 404, headers });

export async function GET(request) {
  try {
    const params = new URL(request.url).searchParams;
    const slug = params.get('slug');
    const kind = params.get('kind');
    const version = params.get('v');

    if (
      !slug ||
      slug.length > 100 ||
      !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug) ||
      !['logo', 'banner', 'favicon'].includes(kind)
    ) return denied();

    const db = publicCatalogueClient();

    const { data, error } = await db.rpc(
      'cp_public_store_asset',
      { p_slug: slug, p_kind: kind }
    );

    if (
      error ||
      !data ||
      typeof data.path !== 'string' ||
      typeof data.sha256 !== 'string' ||
      !/^[0-9a-f]{64}$/.test(data.sha256) ||
      !Number.isInteger(data.size) ||
      data.size < 1 ||
      data.size > 3145728 ||
      (version !== null && version !== data.sha256)
    ) return denied();

    const parts = data.path.split('/');

    if (
      parts.length !== 3 ||
      !isPublicUuid(parts[0]) ||
      parts[1] !== kind ||
      !parts[2].endsWith('.webp') ||
      !isPublicUuid(parts[2].slice(0, -5))
    ) return denied();

    const object = await db.storage
      .from('vendor-store-assets')
      .download(data.path);

    if (
      object.error ||
      !object.data ||
      object.data.size !== data.size
    ) return denied();

    const bytes = Buffer.from(
      await object.data.arrayBuffer()
    );

    if (
      createHash('sha256').update(bytes).digest('hex') !== data.sha256 ||
      bytes.toString('ascii', 0, 4) !== 'RIFF' ||
      bytes.toString('ascii', 8, 12) !== 'WEBP'
    ) return denied();

    return new Response(bytes, {
      status: 200,
      headers: {
        ...headers,
        'Content-Type': 'image/webp'
      }
    });

  } catch {
    return denied();
  }
}
