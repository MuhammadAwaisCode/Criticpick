const TRUSTED_ORIGIN = 'https://shop.criticpick.pk';

export function validateReferralCode(value) {
  return typeof value === 'string' &&
    /^[A-Za-z0-9_-]{1,128}$/.test(value)
    ? value
    : null;
}

export function readReferralCode(searchParams) {
  const values = searchParams.getAll('ref');

  return values.length === 1
    ? validateReferralCode(values[0])
    : null;
}

export function buildMasterReferralLink(code, siteUrl) {
  const validCode = validateReferralCode(code);

  if (!validCode || typeof siteUrl !== 'string') {
    return null;
  }

  try {
    const site = new URL(siteUrl);

    if (
      site.origin !== TRUSTED_ORIGIN ||
      site.username ||
      site.password ||
      site.pathname !== '/' ||
      site.search ||
      site.hash
    ) {
      return null;
    }

    const link = new URL('/signup/affiliater', site.origin);
    link.searchParams.set('ref', validCode);

    return link.href;
  } catch {
    return null;
  }
}
