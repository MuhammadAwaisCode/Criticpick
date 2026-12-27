export function isYoutubeVideoId(value) {
  return typeof value === 'string'
    && value.length === 11
    && /^[A-Za-z0-9_-]{11}$/.test(value);
}

export function parseYoutubeVideoId(value) {
  if (typeof value !== 'string' || value.length > 500)
    return null;

  try {
    const url = new URL(value.trim());

    if (url.protocol !== 'https:' ||
        url.username || url.password || url.port)
      return null;

    const host = url.hostname;
    let id = null;

    if (host === 'youtu.be') {
      id = /^\/([A-Za-z0-9_-]{11})\/?$/
        .exec(url.pathname)?.[1];

    } else if ([
      'youtube.com',
      'www.youtube.com',
      'm.youtube.com'
    ].includes(host)) {

      if (url.pathname === '/watch') {
        const ids = url.searchParams.getAll('v');
        if (ids.length === 1) id = ids[0];
      } else {
        id = /^\/(?:shorts|embed)\/([A-Za-z0-9_-]{11})\/?$/
          .exec(url.pathname)?.[1];
      }
    }

    return isYoutubeVideoId(id) ? id : null;
  } catch {
    return null;
  }
}

export function youtubeEmbedUrl(id) {
  return isYoutubeVideoId(id)
    ? 'https://www.youtube-nocookie.com/embed/' + id
    : null;
}
