import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { fetchLyrics } from '../services/roomService.ts';
import type { LyricsLine, LyricsPayload } from '../types/syncroom.ts';

interface UseLyricsParams {
  enabled: boolean;
  trackTitle: string | null;
  artistName: string | null;
  duration: number | null;
  currentTime: number;
  offsetMs: number;
  isPlaying?: boolean;
  playbackRate?: number;
}

/**
 * Binary search for the active lyric line at effectiveTime (seconds).
 * Handles repeated lines, rapid seeking forward/backward, and long songs in O(log n).
 */
function findActiveLineIndex(lines: LyricsLine[], effectiveTime: number): number {
  const n = lines.length;
  if (n === 0 || effectiveTime < lines[0].time) return -1;

  let lo = 0;
  let hi = n - 1;
  let result = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (lines[mid].time <= effectiveTime) {
      result = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return result;
}

export function useLyrics({
  enabled,
  trackTitle,
  artistName,
  duration,
  currentTime,
  offsetMs,
  isPlaying = false,
  playbackRate = 1,
}: UseLyricsParams) {
  const [lyrics, setLyrics] = useState<LyricsPayload | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [smoothTime, setSmoothTime] = useState<number>(currentTime);
  const requestSeqRef = useRef<number>(0);
  const anchorRef = useRef<{ time: number; atMs: number }>({
    time: currentTime,
    atMs: typeof performance !== 'undefined' ? performance.now() : Date.now(),
  });

  // Re-anchor smooth lyrics clock whenever player reports a new currentTime
  useEffect(() => {
    anchorRef.current = {
      time: currentTime,
      atMs: typeof performance !== 'undefined' ? performance.now() : Date.now(),
    };
    setSmoothTime(currentTime);
  }, [currentTime]);

  const hasSyncedLines = Boolean(lyrics?.found && lyrics.lines.length > 0);

  // Smooth ~75ms interpolation between player polls so fast word-by-word highlights never skip short words
  useEffect(() => {
    if (!enabled || !isPlaying || !hasSyncedLines) return;
    const rate = Number.isFinite(playbackRate) && playbackRate > 0 ? playbackRate : 1;
    const timer = window.setInterval(() => {
      const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
      const elapsedSec = Math.min(0.45, Math.max(0, (now - anchorRef.current.atMs) / 1000));
      setSmoothTime(anchorRef.current.time + elapsedSec * rate);
    }, 75);
    return () => window.clearInterval(timer);
  }, [enabled, isPlaying, hasSyncedLines, playbackRate]);

  const loadLyrics = useCallback(
    async (overrideTrack?: string, overrideArtist?: string) => {
      const targetTrack = (overrideTrack ?? trackTitle ?? '').trim();
      const targetArtist = (overrideArtist ?? artistName ?? '').trim();

      if (!enabled || !targetTrack) {
        requestSeqRef.current++;
        setLyrics(null);
        setError(null);
        setLoading(false);
        return;
      }

      const reqId = ++requestSeqRef.current;
      setLoading(true);
      setError(null);
      try {
        const result = await fetchLyrics({
          track: targetTrack,
          artist: targetArtist || undefined,
          duration,
        });
        if (requestSeqRef.current !== reqId) return;
        setLyrics(result);
      } catch (err) {
        if (requestSeqRef.current !== reqId) return;
        setError(err instanceof Error ? err.message : 'Unable to load lyrics.');
        setLyrics(null);
      } finally {
        if (requestSeqRef.current === reqId) {
          setLoading(false);
        }
      }
    },
    [enabled, trackTitle, artistName, duration],
  );

  useEffect(() => {
    if (!enabled || !trackTitle) {
      requestSeqRef.current++;
      setLyrics(null);
      setError(null);
      setLoading(false);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      if (!cancelled) {
        void loadLyrics();
      }
    }, 220);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [enabled, trackTitle, artistName, loadLyrics]);

  // Adjusted playback position in seconds applying user's sync offset (-2500ms to +2500ms)
  const effectiveTime = Math.max(0, smoothTime + offsetMs / 1000);

  const activeIndices = useMemo(() => {
    if (!lyrics || !lyrics.found || lyrics.lines.length === 0) {
      return { lineIndex: -1, wordIndex: -1 };
    }

    const lineIndex = findActiveLineIndex(lyrics.lines, effectiveTime);
    if (lineIndex === -1) {
      return { lineIndex: -1, wordIndex: -1 };
    }

    const activeLine = lyrics.lines[lineIndex];
    if (activeLine.words.length === 0) {
      return { lineIndex, wordIndex: -1 };
    }

    let wordIndex = -1;
    for (let w = 0; w < activeLine.words.length; w++) {
      if (effectiveTime >= activeLine.words[w].startTime) {
        wordIndex = w;
      } else {
        break;
      }
    }

    // Once past the final word's endTime (e.g. during an instrumental pause), mark all words spoken
    const lastWord = activeLine.words[activeLine.words.length - 1];
    if (lastWord && effectiveTime > lastWord.endTime + 0.12) {
      wordIndex = activeLine.words.length;
    }

    return { lineIndex, wordIndex };
  }, [lyrics, effectiveTime]);

  return {
    lyrics,
    loading,
    error,
    activeLineIndex: activeIndices.lineIndex,
    activeWordIndex: activeIndices.wordIndex,
    refetchLyrics: loadLyrics,
  };
}
