import type { MediaSource, SearchResultItem } from '../types/syncroom.ts';

const VIDEO_ID_REGEX = /^[A-Za-z0-9_-]{11}$/;
const MAX_CACHE_ENTRIES = 100;
const CACHE_TTL_MS = 5 * 60 * 1000;

const searchCache = new Map<string, { expiresAt: number; results: SearchResultItem[] }>();

export function pruneSearchCache(): void {
  const now = Date.now();
  for (const [key, entry] of searchCache.entries()) {
    if (entry.expiresAt <= now) {
      searchCache.delete(key);
    }
  }
  while (searchCache.size > MAX_CACHE_ENTRIES) {
    const oldest = searchCache.keys().next().value;
    if (oldest === undefined) break;
    searchCache.delete(oldest);
  }
}

interface TextRun {
  text?: string;
}

interface VideoRendererNode {
  videoId?: string;
  title?: { runs?: TextRun[]; simpleText?: string };
  ownerText?: { runs?: TextRun[] };
  longBylineText?: { runs?: TextRun[] };
  lengthText?: { simpleText?: string };
  shortViewCountText?: { simpleText?: string };
}

function readRuns(node?: { runs?: TextRun[]; simpleText?: string }): string {
  if (!node) return '';
  if (typeof node.simpleText === 'string') return node.simpleText.trim();
  if (Array.isArray(node.runs)) {
    return node.runs
      .map((r) => (typeof r?.text === 'string' ? r.text : ''))
      .join('')
      .trim();
  }
  return '';
}

function extractInitialDataJson(html: string): Record<string, unknown> | null {
  const markers = ['var ytInitialData = ', 'window["ytInitialData"] = '];
  for (const marker of markers) {
    const startIdx = html.indexOf(marker);
    if (startIdx === -1) continue;
    const jsonStart = startIdx + marker.length;
    const endIdx = html.indexOf(';</script>', jsonStart);
    if (endIdx === -1) continue;
    try {
      return JSON.parse(html.slice(jsonStart, endIdx)) as Record<string, unknown>;
    } catch {
      // try next marker
    }
  }
  return null;
}

/**
 * Searches public YouTube results using a hardcoded official origin (SSRF-safe, no API key required).
 * Strictly validates every extracted videoId and sanitizes plain-text metadata.
 */
export async function searchYouTubeVideos(
  rawQuery: string,
  source: MediaSource,
): Promise<SearchResultItem[]> {
  const cleaned = rawQuery.replace(/\s+/g, ' ').trim().slice(0, 120);
  if (cleaned.length < 2) {
    return [];
  }

  const cacheKey = `${source}:${cleaned.toLowerCase()}`;
  const now = Date.now();
  const cached = searchCache.get(cacheKey);
  if (cached && cached.expiresAt > now) {
    return cached.results;
  }

  // Bias query cleanly toward songs/audio in Music mode unless user already typed audio/lyrics/song
  const effectiveQuery =
    source === 'youtube_music' && !/\b(song|audio|music|lyrics|official|album)\b/i.test(cleaned)
      ? `${cleaned} song`
      : cleaned;

  const url = new URL('https://www.youtube.com/results');
  url.searchParams.set('search_query', effectiveQuery);
  url.searchParams.set('hl', 'en');

  const response = await fetch(url.toString(), {
    signal: AbortSignal.timeout(6500),
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      'Accept-Language': 'en-US,en;q=0.9',
    },
  });

  if (!response.ok) {
    throw new Error(`YouTube search returned HTTP ${response.status}.`);
  }

  const html = await response.text();
  const initialData = extractInitialDataJson(html);
  if (!initialData) {
    return [];
  }

  const results: SearchResultItem[] = [];
  const seen = new Set<string>();

  const contents = (
    initialData as {
      contents?: {
        twoColumnSearchResultsRenderer?: {
          primaryContents?: {
            sectionListRenderer?: {
              contents?: Array<{
                itemSectionRenderer?: {
                  contents?: Array<{ videoRenderer?: VideoRendererNode }>;
                };
              }>;
            };
          };
        };
      };
    }
  )?.contents?.twoColumnSearchResultsRenderer?.primaryContents?.sectionListRenderer?.contents;

  if (Array.isArray(contents)) {
    for (const section of contents) {
      const items = section?.itemSectionRenderer?.contents;
      if (!Array.isArray(items)) continue;
      for (const item of items) {
        const vr = item?.videoRenderer;
        const vid = typeof vr?.videoId === 'string' ? vr.videoId.trim() : '';
        if (!VIDEO_ID_REGEX.test(vid) || seen.has(vid)) continue;

        const title = readRuns(vr?.title).slice(0, 160);
        if (!title) continue;

        const author =
          (readRuns(vr?.ownerText) || readRuns(vr?.longBylineText) || 'YouTube').slice(0, 100);
        const durationText = (vr?.lengthText?.simpleText || '').trim().slice(0, 20) || null;
        const viewsText = (vr?.shortViewCountText?.simpleText || '').trim().slice(0, 32) || null;

        seen.add(vid);
        results.push({
          videoId: vid,
          title,
          author,
          durationText,
          viewsText,
          thumbnailUrl: `https://i.ytimg.com/vi/${vid}/mqdefault.jpg`,
          source,
        });

        if (results.length >= 12) break;
      }
      if (results.length >= 12) break;
    }
  }

  searchCache.set(cacheKey, { expiresAt: now + CACHE_TTL_MS, results });
  if (searchCache.size > MAX_CACHE_ENTRIES) {
    pruneSearchCache();
  }

  return results;
}
