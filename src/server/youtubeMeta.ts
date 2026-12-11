const VIDEO_ID_REGEX = /^[A-Za-z0-9_-]{11}$/;

export interface YouTubeOEmbedMeta {
  videoId: string;
  title: string;
  author: string;
  thumbnailUrl: string;
}

const metaCache = new Map<string, { expiresAt: number; data: YouTubeOEmbedMeta }>();
const MAX_META_CACHE_SIZE = 500;

export function pruneMetaCache(): void {
  const now = Date.now();
  for (const [key, entry] of metaCache.entries()) {
    if (entry.expiresAt <= now) {
      metaCache.delete(key);
    }
  }
  while (metaCache.size > MAX_META_CACHE_SIZE) {
    const oldestKey = metaCache.keys().next().value;
    if (oldestKey === undefined) break;
    metaCache.delete(oldestKey);
  }
}

/**
 * Fetches public video title and channel name via YouTube's official oEmbed endpoint.
 * Strictly validates video IDs and hardcodes the official origin to prevent SSRF.
 */
export async function fetchYouTubeOEmbed(videoId: string): Promise<YouTubeOEmbedMeta> {
  if (!VIDEO_ID_REGEX.test(videoId)) {
    throw new Error('Invalid YouTube video ID.');
  }

  const cached = metaCache.get(videoId);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.data;
  }

  const fallback: YouTubeOEmbedMeta = {
    videoId,
    title: `YouTube Video (${videoId})`,
    author: 'YouTube',
    thumbnailUrl: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
  };

  try {
    const oembedUrl = new URL('https://www.youtube.com/oembed');
    oembedUrl.searchParams.set('url', `https://www.youtube.com/watch?v=${videoId}`);
    oembedUrl.searchParams.set('format', 'json');

    const res = await fetch(oembedUrl.toString(), {
      signal: AbortSignal.timeout(4500),
      headers: { Accept: 'application/json' },
    });

    if (!res.ok) {
      return fallback;
    }

    const json = (await res.json()) as {
      title?: string;
      author_name?: string;
      thumbnail_url?: string;
    };

    const data: YouTubeOEmbedMeta = {
      videoId,
      title: typeof json.title === 'string' && json.title.trim() ? json.title.trim() : fallback.title,
      author:
        typeof json.author_name === 'string' && json.author_name.trim()
          ? json.author_name.trim()
          : fallback.author,
      thumbnailUrl: fallback.thumbnailUrl,
    };

    metaCache.set(videoId, { expiresAt: Date.now() + 30 * 60 * 1000, data });
    if (metaCache.size > MAX_META_CACHE_SIZE) {
      pruneMetaCache();
    }
    return data;
  } catch {
    return fallback;
  }
}
