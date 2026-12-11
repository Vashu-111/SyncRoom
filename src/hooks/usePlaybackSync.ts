import { useCallback, useEffect, useRef, useState } from 'react';
import { YT_STATE, type YTPlayerInstance } from '../services/youtube.ts';
import { computeExpectedPosition } from '../utils/timeSync.ts';
import type { PlaybackState, PlaybackStatus } from '../types/syncroom.ts';

interface UsePlaybackSyncParams {
  playerRef: React.RefObject<YTPlayerInstance | null>;
  isPlayerReady: boolean;
  playback: PlaybackState | null;
  isHost: boolean;
  clockOffsetMs: number;
  autoSyncDrift: boolean;
  publishPlaybackUpdate: (patch: {
    videoId?: string | null;
    playlistId?: string | null;
    title?: string | null;
    author?: string | null;
    duration?: number | null;
    state?: PlaybackStatus;
    position?: number;
    playbackRate?: number;
    playlistIndex?: number;
  }) => boolean;
  onMediaAdvance?: () => void;
  onNativePlaylistLoaded?: (playlistId: string, videoIds: string[], currentIndex: number) => void;
}

const DRIFT_IGNORE_SEC = 0.15; // < 150 ms: do nothing
const DRIFT_GENTLE_MAX_SEC = 0.5; // 150 - 500 ms: gentle playback-rate nudge
const SEEK_COOLDOWN_MS = 1800; // hysteresis cooldown to avoid seek-fight loops
const HOST_HEARTBEAT_MS = 5000;

export function usePlaybackSync({
  playerRef,
  isPlayerReady,
  playback,
  isHost,
  clockOffsetMs,
  autoSyncDrift,
  publishPlaybackUpdate,
  onMediaAdvance,
  onNativePlaylistLoaded,
}: UsePlaybackSyncParams) {
  const [liveTime, setLiveTime] = useState<number>(0);
  const [duration, setDuration] = useState<number>(0);
  const [driftMs, setDriftMs] = useState<number>(0);
  const [needsManualPlay, setNeedsManualPlay] = useState<boolean>(false);
  const [localPreviewMode, setLocalPreviewMode] = useState<boolean>(false);

  const lastLoadedKeyRef = useRef<string>('');
  const lastLoadedPlaylistIndexRef = useRef<number>(-1);
  const syncedNativePlaylistIdRef = useRef<string>('');
  const lastAppliedRevisionRef = useRef<number>(-1);
  const lastSeekAtRef = useRef<number>(0);
  const lastEndedKeyRef = useRef<string>('');
  const suppressHostEventsUntilRef = useRef<number>(0);
  const lastHostKnownTimeRef = useRef<number>(0);
  const lastHostPollAtRef = useRef<number>(Date.now());
  const rateNudgedRef = useRef<boolean>(false);
  const autoplayCheckTimerRef = useRef<number | null>(null);
  const playlistProbeTimerRef = useRef<number | null>(null);

  const playbackRef = useRef(playback);
  playbackRef.current = playback;
  const isHostRef = useRef(isHost);
  isHostRef.current = isHost;
  const clockOffsetRef = useRef(clockOffsetMs);
  clockOffsetRef.current = clockOffsetMs;
  const localPreviewRef = useRef(localPreviewMode);
  localPreviewRef.current = localPreviewMode;
  const onMediaAdvanceRef = useRef(onMediaAdvance);
  onMediaAdvanceRef.current = onMediaAdvance;
  const onNativePlaylistLoadedRef = useRef(onNativePlaylistLoaded);
  onNativePlaylistLoadedRef.current = onNativePlaylistLoaded;

  const stopPlaylistProbe = useCallback(() => {
    if (playlistProbeTimerRef.current !== null) {
      window.clearInterval(playlistProbeTimerRef.current);
      playlistProbeTimerRef.current = null;
    }
  }, []);

  const tryExtractNativePlaylist = useCallback(
    (playlistId: string): boolean => {
      const player = playerRef.current;
      if (!player || !isHostRef.current) return false;
      if (syncedNativePlaylistIdRef.current === playlistId) return true;
      try {
        const ids = player.getPlaylist?.();
        if (Array.isArray(ids) && ids.length > 0) {
          const validIds = ids.filter((id) => typeof id === 'string' && /^[A-Za-z0-9_-]{11}$/.test(id));
          if (validIds.length > 0) {
            syncedNativePlaylistIdRef.current = playlistId;
            stopPlaylistProbe();
            const rawIdx = player.getPlaylistIndex?.();
            const safeIdx = typeof rawIdx === 'number' && rawIdx >= 0 ? rawIdx : 0;
            onNativePlaylistLoadedRef.current?.(playlistId, validIds, safeIdx);
            return true;
          }
        }
      } catch {
        // ignore until player finishes loading playlist metadata
      }
      return false;
    },
    [playerRef, stopPlaylistProbe],
  );

  useEffect(() => {
    return () => {
      stopPlaylistProbe();
      if (autoplayCheckTimerRef.current !== null) {
        window.clearTimeout(autoplayCheckTimerRef.current);
      }
    };
  }, [stopPlaylistProbe]);

  const getSafeCurrentTime = useCallback((): number => {
    const player = playerRef.current;
    if (!player || !isPlayerReady) return playbackRef.current?.position ?? 0;
    try {
      const t = player.getCurrentTime();
      return Number.isFinite(t) && t >= 0 ? t : 0;
    } catch {
      return 0;
    }
  }, [playerRef, isPlayerReady]);

  const applyAuthoritativeState = useCallback(
    (auth: PlaybackState, forceSeek = false) => {
      const player = playerRef.current;
      if (!player || !isPlayerReady) return;
      if (!auth.videoId && !auth.playlistId) {
        lastLoadedKeyRef.current = '';
        stopPlaylistProbe();
        try {
          player.stopVideo();
        } catch {
          // ignore
        }
        return;
      }

      // Key single/queue tracks strictly by videoId (NOT playlistIndex) so deleting other items in the queue never interrupts playback
      const mediaKey = auth.playlistId
        ? `playlist::${auth.playlistId}`
        : `video::${auth.videoId ?? ''}`;

      const expected = computeExpectedPosition(
        auth.position,
        auth.serverTimestamp,
        auth.state,
        auth.playbackRate,
        clockOffsetRef.current,
        auth.duration,
      );

      // Load new video or playlist when media source changes
      if (lastLoadedKeyRef.current !== mediaKey) {
        lastLoadedKeyRef.current = mediaKey;
        lastLoadedPlaylistIndexRef.current = auth.playlistId ? auth.playlistIndex : -1;
        lastEndedKeyRef.current = '';
        if (!auth.playlistId) {
          syncedNativePlaylistIdRef.current = '';
          stopPlaylistProbe();
        }
        suppressHostEventsUntilRef.current = Date.now() + 1800;
        lastSeekAtRef.current = Date.now();
        lastHostKnownTimeRef.current = expected;
        lastHostPollAtRef.current = Date.now();
        setLiveTime(expected);
        setLocalPreviewMode(false);
        setNeedsManualPlay(false);

        try {
          if (auth.playlistId) {
            if (auth.state === 'playing') {
              player.loadPlaylist({
                list: auth.playlistId,
                listType: 'playlist',
                index: Math.max(0, auth.playlistIndex),
                startSeconds: expected,
              });
            } else {
              player.cuePlaylist({
                list: auth.playlistId,
                listType: 'playlist',
                index: Math.max(0, auth.playlistIndex),
                startSeconds: expected,
              });
            }

            // Host actively probes player.getPlaylist() so tracks immediately import into SyncRoom's deterministic Queue
            if (isHostRef.current) {
              stopPlaylistProbe();
              let attempts = 0;
              const targetPlaylistId = auth.playlistId;
              playlistProbeTimerRef.current = window.setInterval(() => {
                attempts++;
                if (
                  playbackRef.current?.playlistId !== targetPlaylistId ||
                  tryExtractNativePlaylist(targetPlaylistId) ||
                  attempts >= 16
                ) {
                  stopPlaylistProbe();
                }
              }, 300);
            }
          } else if (auth.videoId) {
            if (auth.state === 'playing') {
              player.loadVideoById({ videoId: auth.videoId, startSeconds: expected });
            } else {
              player.cueVideoById({ videoId: auth.videoId, startSeconds: expected });
            }
          }
        } catch (err) {
          console.error('Failed to load YouTube media:', err);
        }
        return;
      }

      // If an active unextracted native playlist moved to a different track index, jump directly to it
      if (auth.playlistId && auth.playlistIndex !== lastLoadedPlaylistIndexRef.current) {
        lastLoadedPlaylistIndexRef.current = auth.playlistIndex;
        try {
          const currentYtIndex = player.getPlaylistIndex?.();
          if (currentYtIndex !== auth.playlistIndex && auth.playlistIndex >= 0) {
            suppressHostEventsUntilRef.current = Date.now() + 1400;
            lastSeekAtRef.current = Date.now();
            player.playVideoAt(auth.playlistIndex);
            return;
          }
        } catch {
          // ignore
        }
      }

      // Skip overwriting participant's local preview if they jumped locally to a comment
      if (!isHostRef.current && localPreviewRef.current && !forceSeek) {
        return;
      }

      // Reconcile playback rate
      try {
        const currentRate = player.getPlaybackRate();
        if (Math.abs(currentRate - auth.playbackRate) > 0.01 && !rateNudgedRef.current) {
          player.setPlaybackRate(auth.playbackRate);
        }
      } catch {
        // Ignore if rate is unsupported
      }

      // Reconcile play/pause state + position for participants (and forced resyncs)
      if (!isHostRef.current || forceSeek) {
        try {
          const ytState = player.getPlayerState();
          const currentPos = player.getCurrentTime();
          const drift = expected - currentPos;

          if (auth.state === 'playing') {
            if (forceSeek || Math.abs(drift) > DRIFT_GENTLE_MAX_SEC) {
              const now = Date.now();
              if (forceSeek || now - lastSeekAtRef.current > SEEK_COOLDOWN_MS) {
                lastSeekAtRef.current = now;
                player.seekTo(expected, true);
              }
            }
            if (ytState !== YT_STATE.PLAYING && ytState !== YT_STATE.BUFFERING) {
              player.playVideo();
              // Detect browser autoplay block if player fails to start
              if (autoplayCheckTimerRef.current) {
                window.clearTimeout(autoplayCheckTimerRef.current);
              }
              autoplayCheckTimerRef.current = window.setTimeout(() => {
                try {
                  const st = player.getPlayerState();
                  if (
                    playbackRef.current?.state === 'playing' &&
                    st !== YT_STATE.PLAYING &&
                    st !== YT_STATE.BUFFERING
                  ) {
                    setNeedsManualPlay(true);
                  }
                } catch {
                  // ignore
                }
              }, 1450);
            }
          } else if (auth.state === 'paused' || auth.state === 'ended') {
            setNeedsManualPlay(false);
            if (ytState === YT_STATE.PLAYING) {
              player.pauseVideo();
            }
            if (Math.abs(drift) > 0.35) {
              lastSeekAtRef.current = Date.now();
              player.seekTo(expected, true);
            }
          }
        } catch (err) {
          console.error('Playback reconciliation error:', err);
        }
      }
    },
    [playerRef, isPlayerReady, stopPlaylistProbe, tryExtractNativePlaylist],
  );

  // React to authoritative playback state changes AND instant optimistic track switches
  useEffect(() => {
    if (!playback || !isPlayerReady) return;
    const expectedKey = playback.playlistId
      ? `playlist::${playback.playlistId}`
      : playback.videoId
        ? `video::${playback.videoId}`
        : '';
    const mediaChanged = expectedKey !== lastLoadedKeyRef.current;
    if (!mediaChanged && playback.revision === lastAppliedRevisionRef.current) return;
    lastAppliedRevisionRef.current = playback.revision;
    applyAuthoritativeState(playback, false);
  }, [playback, isPlayerReady, applyAuthoritativeState]);

  // Native YouTube Player state-change handler
  const handlePlayerStateChange = useCallback(
    (stateCode: number) => {
      const player = playerRef.current;
      const auth = playbackRef.current;
      if (!player || !auth) return;

      const currentPos = getSafeCurrentTime();
      const dur = (() => {
        try {
          const d = player.getDuration();
          return Number.isFinite(d) && d > 0 ? d : null;
        } catch {
          return null;
        }
      })();
      if (dur) setDuration(dur);

      if (stateCode === YT_STATE.PLAYING) {
        setNeedsManualPlay(false);
      }

      // HOST: propagate real native player actions to authoritative server state
      if (isHostRef.current) {
        const videoData = player.getVideoData?.();

        // While extracting a YouTube / YouTube Music playlist, hand off the track list immediately
        if (auth.playlistId) {
          if (stateCode === YT_STATE.PLAYING || stateCode === YT_STATE.CUED) {
            if (tryExtractNativePlaylist(auth.playlistId)) {
              return;
            }
          }
          // Fallback only if YouTube refused to expose getPlaylist() (e.g. restricted dynamic mix)
          let ytPlaylistIdx: number | undefined;
          try {
            const idx = player.getPlaylistIndex?.();
            if (typeof idx === 'number' && idx >= 0) {
              ytPlaylistIdx = idx;
              lastLoadedPlaylistIndexRef.current = idx;
            }
          } catch {
            // ignore
          }
          const activeVideoId = videoData?.video_id || auth.videoId;
          const activeTitle = videoData?.title || auth.title;
          const activeAuthor = videoData?.author || auth.author;
          const isTrackChange =
            Boolean(activeVideoId) &&
            (activeVideoId !== auth.videoId ||
              (typeof ytPlaylistIdx === 'number' && ytPlaylistIdx !== auth.playlistIndex));
          if (Date.now() < suppressHostEventsUntilRef.current && !isTrackChange) {
            lastHostKnownTimeRef.current = currentPos;
            lastHostPollAtRef.current = Date.now();
            return;
          }
          if (stateCode === YT_STATE.PLAYING) {
            lastHostKnownTimeRef.current = currentPos;
            lastHostPollAtRef.current = Date.now();
            publishPlaybackUpdate({
              videoId: activeVideoId,
              title: activeTitle,
              author: activeAuthor,
              duration: dur ?? auth.duration,
              state: 'playing',
              position: currentPos,
              playbackRate: player.getPlaybackRate?.() || 1,
              ...(typeof ytPlaylistIdx === 'number' ? { playlistIndex: ytPlaylistIdx } : {}),
            });
          } else if (stateCode === YT_STATE.PAUSED) {
            lastHostKnownTimeRef.current = currentPos;
            lastHostPollAtRef.current = Date.now();
            publishPlaybackUpdate({
              state: 'paused',
              position: currentPos,
              duration: dur ?? auth.duration,
            });
          } else if (stateCode === YT_STATE.ENDED) {
            publishPlaybackUpdate({
              state: 'ended',
              position: dur ?? currentPos,
            });
            onMediaAdvanceRef.current?.();
          }
          return;
        }

        // Queue / Single-track mode (playlistId === null):
        // Strictly reject stale videoData from an outgoing track during loadVideoById transitions
        const playerVid = videoData?.video_id;
        if (playerVid && auth.videoId && playerVid !== auth.videoId) {
          return;
        }

        if (stateCode === YT_STATE.ENDED) {
          const endKey = `${auth.videoId ?? ''}::${auth.playlistIndex}`;
          if (lastEndedKeyRef.current === endKey) {
            return;
          }
          lastEndedKeyRef.current = endKey;
          publishPlaybackUpdate({
            state: 'ended',
            position: dur ?? currentPos,
          });
          onMediaAdvanceRef.current?.();
          return;
        }

        if (Date.now() < suppressHostEventsUntilRef.current) {
          lastHostKnownTimeRef.current = currentPos;
          lastHostPollAtRef.current = Date.now();
          return;
        }

        // Only update title/author when player confirms the exact matching videoId
        const confirmedMeta = Boolean(playerVid && playerVid === auth.videoId);
        const activeTitle = confirmedMeta && videoData?.title ? videoData.title : auth.title;
        const activeAuthor = confirmedMeta && videoData?.author ? videoData.author : auth.author;

        if (stateCode === YT_STATE.PLAYING) {
          lastEndedKeyRef.current = '';
          lastHostKnownTimeRef.current = currentPos;
          lastHostPollAtRef.current = Date.now();
          publishPlaybackUpdate({
            videoId: auth.videoId,
            title: activeTitle,
            author: activeAuthor,
            duration: dur ?? auth.duration,
            state: 'playing',
            position: currentPos,
            playbackRate: player.getPlaybackRate?.() || 1,
          });
        } else if (stateCode === YT_STATE.PAUSED) {
          lastHostKnownTimeRef.current = currentPos;
          lastHostPollAtRef.current = Date.now();
          publishPlaybackUpdate({
            state: 'paused',
            position: currentPos,
            duration: dur ?? auth.duration,
          });
        }
        return;
      }

      // PARTICIPANT: detect native control override & smoothly restore authoritative room state
      if (localPreviewRef.current) return;
      if (Date.now() - lastSeekAtRef.current < 1200) return;

      if (stateCode === YT_STATE.PAUSED && auth.state === 'playing') {
        applyAuthoritativeState(auth, true);
      } else if (stateCode === YT_STATE.PLAYING && auth.state === 'paused') {
        applyAuthoritativeState(auth, true);
      }
    },
    [playerRef, getSafeCurrentTime, publishPlaybackUpdate, applyAuthoritativeState, tryExtractNativePlaylist],
  );

  const handlePlaybackRateChange = useCallback(
    (newRate: number) => {
      if (!isHostRef.current) return;
      if (Date.now() < suppressHostEventsUntilRef.current) return;
      publishPlaybackUpdate({
        playbackRate: newRate,
        position: getSafeCurrentTime(),
      });
    },
    [publishPlaybackUpdate, getSafeCurrentTime],
  );

  // Continuous local clock readout + drift correction loop + host seek detection
  useEffect(() => {
    if (!isPlayerReady) return;

    const tick = window.setInterval(() => {
      const player = playerRef.current;
      const auth = playbackRef.current;
      if (!player) return;

      let pos = 0;
      let ytState: number = YT_STATE.UNSTARTED;
      try {
        pos = player.getCurrentTime();
        ytState = player.getPlayerState();
        const d = player.getDuration();
        if (Number.isFinite(d) && d > 0) setDuration(d);
      } catch {
        return;
      }

      if (Number.isFinite(pos) && pos >= 0) {
        setLiveTime(pos);
      }

      if (!auth || (!auth.videoId && !auth.playlistId)) return;

      // HOST: detect scrubbing/seeking on native YouTube seekbar
      if (isHostRef.current) {
        const now = Date.now();
        const elapsedSec = (now - lastHostPollAtRef.current) / 1000;
        const rate = player.getPlaybackRate?.() || 1;
        const projected =
          ytState === YT_STATE.PLAYING
            ? lastHostKnownTimeRef.current + elapsedSec * rate
            : lastHostKnownTimeRef.current;

        const jumpSec = Math.abs(pos - projected);
        lastHostKnownTimeRef.current = pos;
        lastHostPollAtRef.current = now;

        if (jumpSec > 1.35 && now > suppressHostEventsUntilRef.current) {
          publishPlaybackUpdate({
            position: pos,
            state: ytState === YT_STATE.PLAYING ? 'playing' : 'paused',
            playbackRate: rate,
          });
        }
        setDriftMs(0);
        return;
      }

      // PARTICIPANT: continuous drift evaluation & tiered correction
      if (localPreviewRef.current || !autoSyncDrift) return;

      const expected = computeExpectedPosition(
        auth.position,
        auth.serverTimestamp,
        auth.state,
        auth.playbackRate,
        clockOffsetRef.current,
        auth.duration,
      );
      const driftSec = expected - pos;
      setDriftMs(Math.round(driftSec * 1000));

      // Buffering awareness: wait until playback can resume, then converge
      if (ytState === YT_STATE.BUFFERING) return;

      if (auth.state === 'playing') {
        const absDrift = Math.abs(driftSec);

        if (absDrift < DRIFT_IGNORE_SEC) {
          // Under 150 ms: do nothing, restore nominal playbackRate if previously nudged
          if (rateNudgedRef.current) {
            rateNudgedRef.current = false;
            try {
              player.setPlaybackRate(auth.playbackRate);
            } catch {
              // ignore
            }
          }
        } else if (absDrift <= DRIFT_GENTLE_MAX_SEC) {
          // 150 - 500 ms: gently correct where playback-rate adjustment is supported
          try {
            const available = player.getAvailablePlaybackRates?.() ?? [];
            const desired = driftSec > 0 ? auth.playbackRate + 0.05 : auth.playbackRate - 0.05;
            // Pick an available gentle step if YouTube supports fine-grained rate, otherwise let it settle smoothly
            const gentleStep = available.find(
              (r) =>
                (driftSec > 0 && r > auth.playbackRate && r <= auth.playbackRate + 0.25) ||
                (driftSec < 0 && r < auth.playbackRate && r >= auth.playbackRate - 0.25),
            );
            if (gentleStep && Math.abs(gentleStep - desired) <= 0.22) {
              rateNudgedRef.current = true;
              player.setPlaybackRate(gentleStep);
            }
          } catch {
            // ignore unsupported rate adjustment
          }
        } else {
          // Above 500 ms: direct seek with hysteresis cooldown
          const now = Date.now();
          if (now - lastSeekAtRef.current > SEEK_COOLDOWN_MS) {
            lastSeekAtRef.current = now;
            if (rateNudgedRef.current) {
              rateNudgedRef.current = false;
              try {
                player.setPlaybackRate(auth.playbackRate);
              } catch {
                // ignore
              }
            }
            try {
              player.seekTo(expected, true);
              if (ytState !== YT_STATE.PLAYING) {
                player.playVideo();
              }
            } catch {
              // ignore
            }
          }
        }
      }
    }, 350);

    return () => window.clearInterval(tick);
  }, [isPlayerReady, playerRef, autoSyncDrift, publishPlaybackUpdate]);

  // Host periodic authoritative heartbeat while playing (keeps late joiners & drifting peers aligned)
  useEffect(() => {
    if (!isHost || !isPlayerReady) return;
    const interval = window.setInterval(() => {
      const player = playerRef.current;
      const auth = playbackRef.current;
      if (!player || !auth || auth.state !== 'playing') return;
      try {
        if (player.getPlayerState() !== YT_STATE.PLAYING) return;
        const pos = player.getCurrentTime();
        const dur = player.getDuration();
        if (Number.isFinite(pos)) {
          publishPlaybackUpdate({
            position: pos,
            state: 'playing',
            duration: Number.isFinite(dur) && dur > 0 ? dur : auth.duration,
            playbackRate: player.getPlaybackRate?.() || auth.playbackRate,
          });
        }
      } catch {
        // ignore
      }
    }, HOST_HEARTBEAT_MS);

    return () => window.clearInterval(interval);
  }, [isHost, isPlayerReady, playerRef, publishPlaybackUpdate]);

  const forceResyncToRoom = useCallback(() => {
    setLocalPreviewMode(false);
    setNeedsManualPlay(false);
    const auth = playbackRef.current;
    if (auth) {
      applyAuthoritativeState(auth, true);
    }
  }, [applyAuthoritativeState]);

  const jumpLocallyToTimestamp = useCallback(
    (seconds: number) => {
      const player = playerRef.current;
      if (!player || !isPlayerReady) return;
      if (isHostRef.current) {
        // Host seeking updates the entire room authoritatively
        lastSeekAtRef.current = Date.now();
        suppressHostEventsUntilRef.current = Date.now() + 900;
        player.seekTo(seconds, true);
        publishPlaybackUpdate({
          position: seconds,
          state: playbackRef.current?.state === 'playing' ? 'playing' : 'paused',
        });
      } else {
        // Participant jumps locally without disrupting everyone else
        setLocalPreviewMode(true);
        lastSeekAtRef.current = Date.now();
        player.seekTo(seconds, true);
      }
    },
    [playerRef, isPlayerReady, publishPlaybackUpdate],
  );

  const hostSeekEveryone = useCallback(
    (seconds: number) => {
      const player = playerRef.current;
      if (!isHostRef.current || !player || !isPlayerReady) return;
      suppressHostEventsUntilRef.current = Date.now() + 900;
      player.seekTo(seconds, true);
      publishPlaybackUpdate({
        position: seconds,
        state: 'playing',
      });
      try {
        player.playVideo();
      } catch {
        // ignore
      }
    },
    [playerRef, isPlayerReady, publishPlaybackUpdate],
  );

  const hostRestartPlayback = useCallback(() => {
    hostSeekEveryone(0);
  }, [hostSeekEveryone]);

  return {
    liveTime,
    duration,
    driftMs,
    needsManualPlay,
    localPreviewMode,
    getSafeCurrentTime,
    handlePlayerStateChange,
    handlePlaybackRateChange,
    forceResyncToRoom,
    jumpLocallyToTimestamp,
    hostSeekEveryone,
    hostRestartPlayback,
  };
}
