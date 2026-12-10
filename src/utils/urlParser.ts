import type { MediaSource } from '../types/syncroom.ts';

export interface ParsedMediaUrl {
  valid: boolean;
  source: MediaSource;
  videoId: string | null;
  playlistId: string | null;
  error?: string;
}

const VIDEO_ID_REGEX = /^[A-Za-z0-9_-]{11}$/;
const PLAYLIST_ID_REGEX = /^[A-Za-z0-9_-]{10,80}$/;

const YOUTUBE_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'youtu.be',
  'www.youtu.be',
  'youtube-nocookie.com',
  'www.youtube-nocookie.com',
]);

const YOUTUBE_MUSIC_HOSTS = new Set(['music.youtube.com']);

export function parseYouTubeUrl(rawInput: string, selectedSource: MediaSource): ParsedMediaUrl {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return {
      valid: false,
      source: selectedSource,
      videoId: null,
      playlistId: null,
      error: 'Please enter a YouTube or YouTube Music URL.',
    };
  }

  // Allow direct 11-character video ID if someone pastes just an ID
  if (VIDEO_ID_REGEX.test(trimmed)) {
    return {
      valid: true,
      source: selectedSource,
      videoId: trimmed,
      playlistId: null,
    };
  }

  let normalized = trimmed;
  if (!/^https?:\/\//i.test(normalized)) {
    normalized = `https://${normalized}`;
  }

  let url: URL;
  try {
    url = new URL(normalized);
  } catch {
    return {
      valid: false,
      source: selectedSource,
      videoId: null,
      playlistId: null,
      error: 'Invalid URL format. Paste a full YouTube or YouTube Music link.',
    };
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return {
      valid: false,
      source: selectedSource,
      videoId: null,
      playlistId: null,
      error: 'Only http and https YouTube URLs are supported.',
    };
  }

  const host = url.hostname.toLowerCase();
  const isMusicHost = YOUTUBE_MUSIC_HOSTS.has(host);
  const isStandardHost = YOUTUBE_HOSTS.has(host);

  if (!isMusicHost && !isStandardHost) {
    return {
      valid: false,
      source: selectedSource,
      videoId: null,
      playlistId: null,
      error:
        selectedSource === 'youtube_music'
          ? 'Unsupported link. Please paste a music.youtube.com song, album, or playlist link.'
          : 'Unsupported URL. Please paste a youtube.com or youtu.be video or playlist link.',
    };
  }

  const resolvedSource: MediaSource = isMusicHost ? 'youtube_music' : selectedSource;

  let videoId: string | null = null;
  let playlistId: string | null = null;

  const listParam = url.searchParams.get('list');
  if (listParam && PLAYLIST_ID_REGEX.test(listParam)) {
    playlistId = listParam;
  }

  if (host === 'youtu.be' || host === 'www.youtu.be') {
    const candidate = url.pathname.split('/').filter(Boolean)[0] ?? '';
    if (VIDEO_ID_REGEX.test(candidate)) {
      videoId = candidate;
    }
  } else {
    const vParam = url.searchParams.get('v');
    if (vParam && VIDEO_ID_REGEX.test(vParam)) {
      videoId = vParam;
    } else {
      const segments = url.pathname.split('/').filter(Boolean);
      if (
        (segments[0] === 'embed' ||
          segments[0] === 'shorts' ||
          segments[0] === 'live' ||
          segments[0] === 'v') &&
        segments[1] &&
        VIDEO_ID_REGEX.test(segments[1])
      ) {
        videoId = segments[1];
      } else if (
        !playlistId &&
        segments[0] === 'browse' &&
        segments[1] &&
        segments[1].startsWith('VL')
      ) {
        // YouTube Music browser URLs for playlists/albums use /browse/VL<playlistId>
        const stripped = segments[1].slice(2);
        if (PLAYLIST_ID_REGEX.test(stripped)) {
          playlistId = stripped;
        }
      }
    }
  }

  if (!videoId && !playlistId) {
    return {
      valid: false,
      source: resolvedSource,
      videoId: null,
      playlistId: null,
      error:
        resolvedSource === 'youtube_music'
          ? 'Could not find a valid track, album, or playlist ID in this YouTube Music link.'
          : 'Could not find a valid video or playlist ID in this YouTube link.',
    };
  }

  return {
    valid: true,
    source: resolvedSource,
    videoId,
    playlistId,
  };
}

export function formatTimestamp(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const total = Math.floor(seconds);
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${mins}:${String(secs).padStart(2, '0')}`;
}
