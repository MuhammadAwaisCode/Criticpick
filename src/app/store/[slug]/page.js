import CritipickImage from 'next/image';

import Link from 'next/link';
import { vendorSection } from '@/services/vendor/account-settings';
import { notFound } from 'next/navigation';
import { publicCatalogueClient } from '@/lib/public-catalogue-client';
import {
  normalizePublicProduct,
  isPublicUuid
} from '@/lib/public-catalogue-data';

export const dynamic = 'force-dynamic';

const validSlug = slug =>
  typeof slug === 'string' &&
  slug.length <= 100 &&
  /^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug);

async function brandingAsset(db, slug, kind) {
  const { data, error } = await db.rpc(
    'cp_public_store_asset',
    { p_slug: slug, p_kind: kind }
  );

  if (error) throw Error('Store branding unavailable.');
  if (!data) return null;

  if (!/^[0-9a-f]{64}$/.test(data.sha256 || ''))
    throw Error('Invalid branding reference.');

  return `/api/catalogue/store-image?slug=${slug}&kind=${kind}&v=${data.sha256}`;
}


const SITE_ORIGIN = 'https://shop.criticpick.pk';

const SEO_DEFAULTS = {
  metaTitle: '',
  metaDescription: '',
  metaKeywords: '',
  facebookUrl: '',
  instagramUrl: '',
  tiktokUrl: '',
  youtubeUrl: '',
  twitterUrl: ''
};

const SOCIAL_LABELS = {
  instagramUrl: 'Instagram',
  facebookUrl: 'Facebook',
  tiktokUrl: 'TikTok',
  youtubeUrl: 'YouTube',
  twitterUrl: 'X / Twitter'
};

async function readPublicSeo(db, slug) {
  const { data, error } = await db.rpc(
    'cp_public_store_seo_v1',
    { p_slug: slug }
  );

  if (error) {
    console.warn('PUBLIC_STORE_SEO_UNAVAILABLE');
    return null;
  }

  if (!data || typeof data !== 'object' || Array.isArray(data))
    return null;

  const fields = { ...SEO_DEFAULTS };

  for (const key of Object.keys(fields)) {
    if (!Object.hasOwn(data, key)) continue;

    try {
      fields[key] = vendorSection('seo', {
        ...SEO_DEFAULTS,
        [key]: data[key]
      })[key];
    } catch {
      // Invalid legacy fields are never published.
    }
  }

  return fields;
}

export async function generateMetadata({ params: routePromise, searchParams: queryPromise }) {
  const params = await routePromise;
  const searchParams = await queryPromise;
  const slug = params.slug;
  const after = searchParams?.after ?? null;

  if (!validSlug(slug) || (after !== null && !isPublicUuid(after)))
    return { robots: { index: false, follow: false } };

  const db = publicCatalogueClient();
  const seo = await readPublicSeo(db, slug);

  if (!seo)
    return { robots: { index: false, follow: true } };

  const [appearance, favicon, banner, logo] = await Promise.all([
    db.rpc('cp_store_appearance_v1', { p_slug: slug }),
    brandingAsset(db, slug, 'favicon'),
    brandingAsset(db, slug, 'banner'),
    brandingAsset(db, slug, 'logo')
  ]);

  if (appearance.error)
    throw Error('Store metadata unavailable.');

  const profile = appearance.data || {};
  const name = profile.display_name || slug;

  const title = seo.metaTitle || name + ' | Criticpick';

  const description = seo.metaDescription ||
    String(profile.description || profile.tagline ||
      'Visit ' + name + ' on Criticpick.').slice(0, 160);

  const canonical = new URL(
    '/store/' + slug,
    SITE_ORIGIN
  );

  if (after) canonical.searchParams.set('after', after);

  const image = banner || logo;
  const imageUrl = image
    ? new URL(image, SITE_ORIGIN).href
    : null;

  return {
    title: { absolute: title },
    description,
    keywords: seo.metaKeywords
      .split(',')
      .map(value => value.trim())
      .filter(Boolean),

    alternates: {
      canonical: canonical.href
    },

    openGraph: {
      type: 'website',
      title,
      description,
      url: canonical.href,
      siteName: 'Criticpick',
      images: imageUrl ? [{
        url: imageUrl,
        alt: name
      }] : []
    },

    twitter: {
      card: imageUrl ? 'summary_large_image' : 'summary',
      title,
      description,
      images: imageUrl ? [imageUrl] : []
    },

    ...(favicon ? {
      icons: {
        icon: [{
          url: favicon,
          type: 'image/webp'
        }]
      }
    } : {})
  };
}

export default async function VendorStore({
  params: routePromise,
  searchParams: queryPromise
}) {
  const params = await routePromise;
  const searchParams = await queryPromise;
  const slug = params.slug;
  const after = searchParams.after ?? null;

  if (
    !validSlug(slug) ||
    (after !== null && !isPublicUuid(after))
  ) notFound();

  const db = publicCatalogueClient();

  const { data, error } = await db.rpc(
    'cp_public_vendor_store_v2',
    { p_slug: slug, p_after: after }
  );

  if (error) throw Error('The store could not be loaded.');
  if (!data) notFound();

  if (
    data.slug !== slug ||
    typeof data.name !== 'string' ||
    !data.name.trim() ||
    !Array.isArray(data.products) ||
    data.products.length > 25 ||
    data.products.some(row =>
      !row ||
      !Object.hasOwn(row, 'family_key') ||
      (row.family_key !== null && row.family_key !== row.id)
    )
  ) throw Error('Invalid store response.');

  const [appearance, logo, banner, seo] = await Promise.all([
    db.rpc('cp_store_appearance_v1', { p_slug: slug }),
    brandingAsset(db, slug, 'logo'),
    brandingAsset(db, slug, 'banner'),
    readPublicSeo(db, slug)
  ]);

  if (appearance.error)
    throw Error('Store appearance unavailable.');

  const profile = appearance.data || {};
  const name = profile.display_name || data.name;

  let approvedPolicies = null;

  const policyResult = await db.rpc(
    'cp_public_store_policies_v1',
    { p_slug: slug }
  );

  if (!policyResult.error && policyResult.data) {
    try {
      approvedPolicies = vendorSection('policies', policyResult.data);
    } catch {
      console.warn('PUBLIC_STORE_POLICIES_INVALID');
    }
  }

  const socialLinks = Object.entries(SOCIAL_LABELS)
    .filter(([key]) => seo?.[key])
    .map(([key, label]) => ({
      label,
      url: seo[key]
    }));

  const color = value =>
    /^#[0-9a-f]{6}$/i.test(value)
      ? value
      : undefined;

  const theme =
    profile.storeTheme === 'Dark'
      ? 'bg-slate-950 text-white'
      : profile.storeTheme === 'System'
      ? 'bg-white text-slate-900 dark:bg-slate-950 dark:text-white'
      : 'bg-white text-slate-900';

  const styles = {
    Compact: 'p-2 border',
    Minimal: 'py-2',
    Bordered: 'border-2 rounded-xl p-4',
    Standard: 'rounded-xl border p-4'
  };

  const card = Object.hasOwn(styles, profile.cardStyle)
    ? styles[profile.cardStyle]
    : styles.Standard;

  const rows = data.products.map(normalizePublicProduct);

  if (
    rows.some((row, i) =>
      !row ||
      (i > 0 && row.id <= rows[i - 1].id) ||
      (after && row.id <= after)
    )
  ) throw Error('Store catalogue unavailable.');

  const support = Object.values(profile.support || {})
    .filter(value =>
      typeof value === 'string' && value.trim()
    );

  return (
    <section
      className={`${theme} max-w-7xl mx-auto w-full min-h-[60vh]`}
    >
      <header
        className="border-t-4"
        style={{ borderColor: color(profile.primaryColor) }}
      >
        {banner && (
          <CritipickImage width={1280} height={320} unoptimized loading="eager"
            src={banner}
            alt={`${name} store banner`}
            className="w-full h-auto aspect-[4/1] object-cover"
          />
        )}

        <div className="flex flex-wrap items-center gap-5 px-6 py-6">
          {logo && (
            <CritipickImage width={112} height={112} unoptimized loading="eager"
              src={logo}
              alt={`${name} logo`}
              className="w-24 h-24 sm:w-28 sm:h-28 rounded-xl border bg-white object-contain"
            />
          )}

          <div className="flex-1">
            <h1 className="text-3xl font-bold">
              {name}
            </h1>

            {profile.tagline && (
              <p className="mt-2 opacity-80">
                {profile.tagline}
              </p>
            )}
          </div>
        </div>
      </header>

      <div className="px-6 pb-10 space-y-8">

        {(profile.biography || profile.description) && (
          <section className="rounded-xl border p-5 space-y-3">
            <h2 className="text-xl font-semibold">
              About our store
            </h2>

            <p className="whitespace-pre-line">
              {profile.biography}
            </p>

            <p className="whitespace-pre-line">
              {profile.description}
            </p>
          </section>
        )}

        {support.length > 0 && (
          <section className="rounded-xl border p-5">
            <h2 className="text-xl font-semibold mb-3">
              Customer support
            </h2>

            <address className="not-italic whitespace-pre-line">
              {support.join('\n')}
            </address>
          </section>
        )}

        {socialLinks.length > 0 && (
          <section className="rounded-xl border p-5 space-y-3">
            <h2 className="text-xl font-semibold">
              Follow Our Store
            </h2>

            <div className="flex flex-wrap gap-3">
              {socialLinks.map(link => (
                <a
                  key={link.label}
                  href={link.url}
                  target="_blank"
                  rel="noopener noreferrer nofollow ugc"
                  className="rounded-lg border px-4 py-2 text-sm font-medium hover:underline"
                >
                  {link.label}
                </a>
              ))}
            </div>
          </section>
        )}

        <section className="rounded-xl border p-5 space-y-4">
    <h2 className="text-xl font-semibold">Store Policies</h2>

    <p className="text-sm">
      Eligible product returns follow Criticpick&apos;s mandatory seven-day
      return policy. Marketplace policies and applicable customer rights
      take precedence over supplemental vendor terms.
    </p>

    <Link href="/return-policy" className="underline text-sm">
      Marketplace Return & Refund Policy
    </Link>

    {approvedPolicies && [
      ['Additional Return Terms', 'returnPolicyDetails'],
      ['Warranty & Product Support', 'warrantyDetails'],
      ['Store Terms & Conditions', 'termsAndConditions']
    ].map(([label, key]) => approvedPolicies[key] ? (
      <div key={key} className="border-t pt-3">
        <h3 className="font-semibold">{label}</h3>
        <p className="text-sm whitespace-pre-wrap break-words">
          {approvedPolicies[key]}
        </p>
      </div>
    ) : null)}
  </section>

  <section className="space-y-5">
          <h2
            className="text-2xl font-bold border-b-2 pb-3"
            style={{
              borderColor: color(profile.primaryColor)
            }}
          >
            Our Products
          </h2>

          {rows.length === 0 ? (
            <div className="rounded-xl border py-16 text-center">
              <h3 className="text-lg font-semibold">
                {after
                  ? 'No further products'
                  : 'No products available yet'}
              </h3>

              {!after && (
                <p className="mt-2 opacity-70">
                  Please check back later.
                </p>
              )}

              {after && (
                <Link
                  className="inline-block mt-4 underline"
                  href={`/store/${slug}`}
                >
                  Back to store
                </Link>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
              {rows.slice(0, 24).map(product => (
                <Link
                  key={product.id}
                  href={`/products/${product.id}`}
                  className={card}
                  style={{
                    borderColor: color(profile.accentColor)
                  }}
                >
                  <CritipickImage width={400} height={400} unoptimized
                    className="w-full h-48 object-contain"
                    src={product.image}
                    alt={product.name}
                    loading="lazy"
                  />

                  <h3 className="mt-3 font-semibold">
                    {product.familyKey
                      ? product.name.split(' / ')[0]
                      : product.name}
                  </h3>

                  <p className="mt-2 font-medium">
                    {new Intl.NumberFormat('en-PK', {
                      style: 'currency',
                      currency: 'PKR'
                    }).format(product.price)}
                  </p>

                  <p className="text-sm opacity-70">
                    {product.inStock
                      ? 'In stock'
                      : 'Out of stock'}
                  </p>
                </Link>
              ))}
            </div>
          )}

          {rows.length === 25 && (
            <Link
              className="underline"
              href={`/store/${slug}?after=${rows[23].id}`}
            >
              Next page
            </Link>
          )}
        </section>
      </div>
    </section>
  );
}
