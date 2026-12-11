import type { LyricsLine, LyricsPayload, LyricsWordToken } from '../types/syncroom.ts';

interface LrcLibRecord {
  id?: number;
  trackName?: string;
  artistName?: string;
  albumName?: string;
  duration?: number;
  instrumental?: boolean;
  plainLyrics?: string | null;
  syncedLyrics?: string | null;
  hasWordSync?: boolean;
}

const lyricsCache = new Map<string, { expiresAt: number; payload: LyricsPayload }>();
const CACHE_TTL_MS = 10 * 60 * 1000;
const MAX_LYRICS_CACHE_SIZE = 300;

export function pruneLyricsCache(): void {
  const now = Date.now();
  for (const [key, entry] of lyricsCache.entries()) {
    if (entry.expiresAt <= now) {
      lyricsCache.delete(key);
    }
  }
  while (lyricsCache.size > MAX_LYRICS_CACHE_SIZE) {
    const oldestKey = lyricsCache.keys().next().value;
    if (oldestKey === undefined) break;
    lyricsCache.delete(oldestKey);
  }
}

/**
 * Clean YouTube Music / YouTube video titles into cleaner track/artist search queries.
 * Removes common suffixes like "(Official Video)", "[Official Audio]", "ft.", etc.
 */
export function cleanTrackMetadata(rawTitle: string, rawArtist?: string): {
  track: string;
  artist: string;
} {
  let title = rawTitle
    .replace(/\s*[\(\[](?:official\s*(?:music\s*)?(?:video|audio|lyric\s*video|visualizer|hd|4k|mv)|lyrics?|audio|live|remastered(?:\s*\d{4})?|explicit|clean)[\)\]]/gi, '')
    .replace(/\s*\|.*$/, '')
    .replace(/\s+/g, ' ')
    .trim();

  let artist = (rawArtist || '')
    .replace(/\s*-\s*Topic$/i, '')
    .replace(/\s*VEVO$/i, '')
    .replace(/\s*Official$/i, '')
    .trim();

  // If title is in "Artist - Track" format, split it cleanly
  const dashSplit = title.split(/\s+[-–—]\s+/);
  if (dashSplit.length >= 2) {
    if (!artist || artist.toLowerCase().includes('youtube') || artist.toLowerCase() === 'various artists') {
      artist = dashSplit[0].trim();
    } else if (dashSplit[0].toLowerCase().includes(artist.toLowerCase().slice(0, 4))) {
      artist = dashSplit[0].trim();
    }
    title = dashSplit.slice(1).join(' - ').trim();
  }

  return { track: title, artist };
}

function parseTimestampToken(minStr: string, secStr: string): number {
  const mins = Number.parseInt(minStr, 10) || 0;
  const secs = Number.parseFloat(secStr) || 0;
  return Math.max(0, mins * 60 + secs);
}

/**
 * Builds approximate average word-by-word timings across a line-synced LRC line.
 * Weights each word gently by character length + punctuation breath pauses, and
 * caps vocal duration across long instrumental breaks so words stay naturally paced.
 */
function buildEstimatedWords(
  text: string,
  lineStart: number,
  lineEnd: number,
): LyricsWordToken[] {
  const rawTokens = text.split(/\s+/).filter(Boolean);
  if (rawTokens.length === 0) return [];

  const rawSpan = Math.max(0.35, lineEnd - lineStart);
  // Prevent a lyric line before a long instrumental gap from stretching unnaturally slowly
  const maxNaturalVocalSpan = Math.max(1.4, rawTokens.length * 0.55 + 0.65);
  const vocalSpan = Math.min(rawSpan * 0.94, maxNaturalVocalSpan);

  const weights = rawTokens.map((token) => {
    const cleanLen = token.replace(/[^a-zA-Z0-9\u00C0-\u024F\u0400-\u04FF\u0900-\u097F\u3040-\u30FF\u4E00-\u9FFF]/g, '').length;
    const baseWeight = Math.max(1.5, cleanLen) + 1.4;
    const pauseBonus = /[,;:—–-]$/.test(token) ? 1.2 : /[.!?…]$/.test(token) ? 1.8 : 0;
    return baseWeight + pauseBonus;
  });

  const totalWeight = weights.reduce((acc, w) => acc + w, 0) || 1;
  const words: LyricsWordToken[] = [];
  let cursor = lineStart;

  for (let i = 0; i < rawTokens.length; i++) {
    const slice = (weights[i] / totalWeight) * vocalSpan;
    const startTime = cursor;
    const endTime = i === rawTokens.length - 1 ? lineStart + vocalSpan : cursor + slice;
    words.push({
      text: rawTokens[i],
      startTime,
      endTime: Math.max(startTime + 0.06, endTime),
    });
    cursor = endTime;
  }

  return words;
}

/**
 * Parses standard LRC ([mm:ss.xx] text) and Enhanced LRC word tags (<mm:ss.xx>word).
 * Uses authentic word timestamps when present, and falls back to approximate average
 * word timings for standard line-synced tracks.
 */
export function parseSyncedLrc(rawLrc: string, trackDuration?: number): {
  lines: LyricsLine[];
  hasTrueWordSync: boolean;
} {
  const rawLines = rawLrc.split(/\r?\n/);
  const parsed: Array<{ time: number; rawText: string }> = [];

  for (const line of rawLines) {
    const matches = [...line.matchAll(/\[(\d{1,2}):(\d{2}(?:\.\d{1,3})?)\]/g)];
    if (matches.length === 0) continue;
    const textPart = line.replace(/\[(\d{1,2}):(\d{2}(?:\.\d{1,3})?)\]/g, '').trim();
    for (const m of matches) {
      const time = parseTimestampToken(m[1], m[2]);
      parsed.push({ time, rawText: textPart });
    }
  }

  parsed.sort((a, b) => a.time - b.time);

  let trueWordSyncDetected = false;
  const lines: LyricsLine[] = [];

  for (let i = 0; i < parsed.length; i++) {
    const current = parsed[i];
    const next = parsed[i + 1];
    const fallbackEnd =
      trackDuration && trackDuration > current.time
        ? Math.min(trackDuration, current.time + 5)
        : current.time + 4;
    const endTime = next ? Math.max(current.time + 0.3, next.time) : fallbackEnd;

    // Check for Enhanced LRC word timestamps: <mm:ss.xx> word
    const wordTagRegex = /<(\d{1,2}):(\d{2}(?:\.\d{1,3})?)>([^<]*)/g;
    const wordMatches = [...current.rawText.matchAll(wordTagRegex)];

    if (wordMatches.length > 0) {
      trueWordSyncDetected = true;
      const words: LyricsWordToken[] = [];
      const plainPieces: string[] = [];

      for (let w = 0; w < wordMatches.length; w++) {
        const wm = wordMatches[w];
        const nextWm = wordMatches[w + 1];
        const wText = wm[3].trim();
        if (!wText) continue;
        const wStart = parseTimestampToken(wm[1], wm[2]);
        const wEnd = nextWm ? parseTimestampToken(nextWm[1], nextWm[2]) : endTime;
        plainPieces.push(wText);
        words.push({
          text: wText,
          startTime: wStart,
          endTime: Math.max(wStart + 0.08, wEnd),
        });
      }

      const cleanText = plainPieces.join(' ').trim();
      if (cleanText) {
        lines.push({
          time: current.time,
          endTime,
          text: cleanText,
          words,
          isWordSynced: true,
        });
      }
    } else {
      const cleanText = current.rawText.trim();
      if (!cleanText) continue;
      lines.push({
        time: current.time,
        endTime,
        text: cleanText,
        words: buildEstimatedWords(cleanText, current.time, endTime),
        isWordSynced: false,
      });
    }
  }

  return { lines, hasTrueWordSync: trueWordSyncDetected };
}

function formatRecordToPayload(record: LrcLibRecord): LyricsPayload {
  if (record.instrumental) {
    return {
      found: true,
      syncType: 'none',
      instrumental: true,
      trackName: record.trackName,
      artistName: record.artistName,
      albumName: record.albumName,
      duration: record.duration,
      lines: [],
      source: 'LRCLib',
      message: 'This track is marked as instrumental.',
    };
  }

  if (record.syncedLyrics && record.syncedLyrics.trim().length > 0) {
    const { lines, hasTrueWordSync } = parseSyncedLrc(record.syncedLyrics, record.duration);
    if (lines.length > 0) {
      const actuallyWordSynced = hasTrueWordSync && lines.some((l) => l.isWordSynced && l.words.length > 0);
      return {
        found: true,
        syncType: actuallyWordSynced ? 'word' : 'line',
        trackName: record.trackName,
        artistName: record.artistName,
        albumName: record.albumName,
        duration: record.duration,
        lines,
        plainLyrics: record.plainLyrics ?? undefined,
        source: 'LRCLib',
      };
    }
  }

  if (record.plainLyrics && record.plainLyrics.trim().length > 0) {
    return {
      found: true,
      syncType: 'plain',
      trackName: record.trackName,
      artistName: record.artistName,
      albumName: record.albumName,
      duration: record.duration,
      lines: [],
      plainLyrics: record.plainLyrics,
      source: 'LRCLib',
    };
  }

  return {
    found: false,
    syncType: 'none',
    lines: [],
    source: 'LRCLib',
    message: 'No synchronized or plain lyrics found for this track.',
  };
}

export async function lookupLyricsFromLrcLib(params: {
  track: string;
  artist?: string;
  duration?: number;
}): Promise<LyricsPayload> {
  if (process.env['ENABLE_LYRICS_INTEGRATION'] === 'false') {
    return {
      found: false,
      disabled: true,
      syncType: 'none',
      lines: [],
      source: 'Disabled',
      message: 'Lyrics integration is disabled in server configuration.',
    };
  }

  const cleaned = cleanTrackMetadata(params.track, params.artist);
  if (!cleaned.track) {
    return {
      found: false,
      syncType: 'none',
      lines: [],
      source: 'LRCLib',
      message: 'Provide a song title to look up lyrics.',
    };
  }

  const cacheKey = `${cleaned.track.toLowerCase()}::${cleaned.artist.toLowerCase()}::${Math.round(params.duration ?? 0)}`;
  const cached = lyricsCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.payload;
  }

  const headers = {
    'User-Agent': 'SyncRoom/1.0 (Collaborative YouTube Watch Party)',
    Accept: 'application/json',
  };

  try {
    // 1. Try exact match via /api/get when artist is available
    if (cleaned.artist) {
      const getUrl = new URL('https://lrclib.net/api/get');
      getUrl.searchParams.set('track_name', cleaned.track);
      getUrl.searchParams.set('artist_name', cleaned.artist);
      if (params.duration && Number.isFinite(params.duration) && params.duration > 10) {
        getUrl.searchParams.set('duration', String(Math.round(params.duration)));
      }

      const getRes = await fetch(getUrl.toString(), {
        headers,
        signal: AbortSignal.timeout(5500),
      });

      if (getRes.ok) {
        const record = (await getRes.json()) as LrcLibRecord;
        const payload = formatRecordToPayload(record);
        if (payload.found) {
          lyricsCache.set(cacheKey, { expiresAt: Date.now() + CACHE_TTL_MS, payload });
          return payload;
        }
      }
    }

    // 2. Fallback to /api/search and prioritize synced lyrics + duration proximity
    const searchUrl = new URL('https://lrclib.net/api/search');
    const query = cleaned.artist ? `${cleaned.track} ${cleaned.artist}` : cleaned.track;
    searchUrl.searchParams.set('q', query.slice(0, 120));

    const searchRes = await fetch(searchUrl.toString(), {
      headers,
      signal: AbortSignal.timeout(5500),
    });

    if (searchRes.ok) {
      const results = (await searchRes.json()) as LrcLibRecord[];
      if (Array.isArray(results) && results.length > 0) {
        const sorted = [...results].sort((a, b) => {
          const aScore =
            (a.hasWordSync ? 30 : 0) +
            (a.syncedLyrics ? 20 : 0) +
            (a.plainLyrics ? 5 : 0) -
            (params.duration && a.duration ? Math.min(20, Math.abs(a.duration - params.duration) / 3) : 0);
          const bScore =
            (b.hasWordSync ? 30 : 0) +
            (b.syncedLyrics ? 20 : 0) +
            (b.plainLyrics ? 5 : 0) -
            (params.duration && b.duration ? Math.min(20, Math.abs(b.duration - params.duration) / 3) : 0);
          return bScore - aScore;
        });

        const payload = formatRecordToPayload(sorted[0]);
        lyricsCache.set(cacheKey, { expiresAt: Date.now() + CACHE_TTL_MS, payload });
        return payload;
      }
    }

    const notFound: LyricsPayload = {
      found: false,
      syncType: 'none',
      lines: [],
      source: 'LRCLib',
      message: `No lyrics matched "${cleaned.track}"${cleaned.artist ? ` by ${cleaned.artist}` : ''}. Try refining the song title.`,
    };
    lyricsCache.set(cacheKey, { expiresAt: Date.now() + 120_000, payload: notFound });
    return notFound;
  } catch (error) {
    console.error('LRCLib lookup failed:', error);
    return {
      found: false,
      syncType: 'none',
      lines: [],
      source: 'LRCLib',
      message: 'Lyrics service is temporarily unreachable. You can retry shortly.',
    };
  }
}
