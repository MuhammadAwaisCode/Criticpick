export const dynamic = 'force-dynamic';

function respond(location) {
  return Response.json(
    { location },
    {
      headers: {
        'Cache-Control': 'private, no-store, max-age=0'
      }
    }
  );
}

function coordinate(value, limit) {
  if (!value?.trim()) return null;

  const number = Number(value);

  return Number.isFinite(number) && Math.abs(number) <= limit
    ? number
    : null;
}

export function GET(request) {
  if (
    process.env.VERCEL !== '1' ||
    process.env.NODE_ENV === 'development'
  ) {
    return respond(null);
  }

  const headers = request.headers;
  const countryCode = headers.get('x-vercel-ip-country')?.toUpperCase();

  if (!countryCode || !/^[A-Z]{2}$/.test(countryCode) || countryCode === 'ZZ') {
    return respond(null);
  }

  const country = new Intl.DisplayNames(
    ['en'],
    { type: 'region', fallback: 'none' }
  ).of(countryCode);

  if (!country) return respond(null);

  let city = '';

  try {
    city = decodeURIComponent(
      headers.get('x-vercel-ip-city') || ''
    ).trim();
  } catch {
    // Invalid city header.
  }

  const lat = coordinate(headers.get('x-vercel-ip-latitude'), 90);
  const lng = coordinate(headers.get('x-vercel-ip-longitude'), 180);
  const validPair = lat !== null && lng !== null;

  return respond({
    countryCode,
    country,
    city,
    regionCode: headers.get('x-vercel-ip-country-region') || '',
    displayLabel: city ? city + ', ' + country : country,
    lat: validPair ? lat : null,
    lng: validPair ? lng : null,
    isPrecise: false
  });
}
