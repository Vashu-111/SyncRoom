import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  Check,
  Copy,
  Crown,
  Link2,
  ListMusic,
  LogOut,
  Maximize,
  MessageSquare,
  Minimize,
  Music2,
  Palette,
  PanelRightClose,
  PanelRightOpen,
  Play,
  Plus,
  RefreshCw,
  Repeat,
  RotateCcw,
  Search,
  Settings,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Sparkles,
  Users,
  Video,
  WifiOff,
  X,
} from 'lucide-react';
import { BrandMark } from '../components/common/BrandMark.tsx';
import { PWAInstallButton } from '../components/common/PWAInstallButton.tsx';
import { AmbientCrossfadeLayer } from '../components/player/AmbientCrossfadeLayer.tsx';
import { YouTubePlayer } from '../components/player/YouTubePlayer.tsx';
import { SubtitlesPopover } from '../components/player/SubtitlesPopover.tsx';
import { FloatingReactionsOverlay } from '../components/reactions/FloatingReactionsOverlay.tsx';
import { ReactionBar } from '../components/reactions/ReactionBar.tsx';
import { ChatPanel } from '../components/chat/ChatPanel.tsx';
import { ParticipantsPanel } from '../components/room/ParticipantsPanel.tsx';
import { LyricsPanel } from '../components/lyrics/LyricsPanel.tsx';
import { PlaylistQueuePanel } from '../components/playlist/PlaylistQueuePanel.tsx';
import { RoomSettingsModal } from '../components/room/RoomSettingsModal.tsx';
import { useDynamicVideoColors } from '../hooks/useDynamicVideoColors.ts';
import { useFullscreen } from '../hooks/useFullscreen.ts';
import { useRoomConnection } from '../hooks/useRoomConnection.ts';
import { usePlaybackSync } from '../hooks/usePlaybackSync.ts';
import { useLyrics } from '../hooks/useLyrics.ts';
import { useVideoCaptions } from '../hooks/useVideoCaptions.ts';
import { fetchVideoMetadata, searchYouTubeMedia } from '../services/roomService.ts';
import { YT_STATE, type YTPlayerInstance } from '../services/youtube.ts';
import { formatTimestamp, parseYouTubeUrl } from '../utils/urlParser.ts';
import type {
  HostRequestItem,
  MediaSource,
  PlaylistItem,
  RoomSnapshot,
  SearchResultItem,
  UserPreferences,
} from '../types/syncroom.ts';

interface WatchRoomPageProps {
  roomCode: string;
  sessionToken: string;
  initialRoom: RoomSnapshot | null;
  initialParticipantId: string;
  preferences: UserPreferences;
  onUpdatePreferences: (next: UserPreferences) => void;
  onOpenAppearance: () => void;
  onOpenUserSettings: () => void;
  onLeaveRoom: (reason?: string) => void;
}

type SideTab = 'chat' | 'queue' | 'people';
type MobileTab = 'lyrics' | 'chat' | 'queue' | 'people';

export function WatchRoomPage({
  roomCode,
  sessionToken,
  initialRoom,
  initialParticipantId,
  preferences,
  onUpdatePreferences,
  onOpenAppearance,
  onOpenUserSettings,
  onLeaveRoom,
}: WatchRoomPageProps) {
  const playerRef = useRef<YTPlayerInstance | null>(null);
  const mediaInputRef = useRef<HTMLInputElement | null>(null);
  const repeatTrackRef = useRef<boolean>(false);

  const [isPlayerReady, setIsPlayerReady] = useState(false);
  const [sideTab, setSideTab] = useState<SideTab>('chat');
  const [mobileTab, setMobileTab] = useState<MobileTab>(
    initialRoom?.playback.mediaSource === 'youtube_music' ? 'lyrics' : 'chat',
  );
  const [focusMode, setFocusMode] = useState(false);
  const [fullscreenLyrics, setFullscreenLyrics] = useState(false);
  const [sourceSelector, setSourceSelector] = useState<MediaSource>(
    initialRoom?.playback.mediaSource ?? preferences.defaultSource,
  );
  const [mediaUrlInput, setMediaUrlInput] = useState('');
  const [mediaInputMode, setMediaInputMode] = useState<'search' | 'link'>('search');
  const [searchResults, setSearchResults] = useState<SearchResultItem[]>([]);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [hasSearched, setHasSearched] = useState(false);
  const [mediaInputError, setMediaInputError] = useState<string | null>(null);
  const [loadingMedia, setLoadingMedia] = useState(false);
  const [showLyricsPanel, setShowLyricsPanel] = useState(
    initialRoom?.playback.mediaSource === 'youtube_music',
  );
  const [repeatTrack, setRepeatTrack] = useState(false);
  const [showRoomSettings, setShowRoomSettings] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [graceSecondsLeft, setGraceSecondsLeft] = useState<number | null>(null);
  const { isFullscreen, isSupported: fullscreenSupported, toggleFullscreen } = useFullscreen();

  repeatTrackRef.current = repeatTrack;

  const {
    room,
    selfParticipant,
    selfParticipantId,
    isHost,
    canEditQueue,
    connectionStatus,
    clockOffsetMs,
    floatingReactions,
    hostRequests,
    toast,
    showToast,
    optimisticUpdatePlayback,
    publishPlaybackUpdate,
    sendChatMessage,
    clearChat,
    addVideoComment,
    emitReaction,
    sendHostRequest,
    dismissHostRequest,
    transferHost,
    muteParticipant,
    kickParticipant,
    setParticipantQueueAccess,
    addQueueItem,
    removeQueueItem,
    selectQueueIndex,
    createPoll,
    votePoll,
    closePoll,
    updateRoomSettings,
    closeRoom,
  } = useRoomConnection({
    roomCode,
    sessionToken,
    initialRoom,
    initialParticipantId,
    onKickedOrClosed: (reason) => onLeaveRoom(reason),
  });

  const activeMediaSource = room?.playback.mediaSource ?? sourceSelector;

  useEffect(() => {
    if (room?.playback.mediaSource === 'youtube_music') {
      setShowLyricsPanel(true);
      setSourceSelector('youtube_music');
      setMobileTab((prev) => (prev === 'chat' ? 'lyrics' : prev));
    }
  }, [room?.playback.mediaSource]);

  useEffect(() => {
    if (!room?.hostGraceEndsAt) {
      setGraceSecondsLeft(null);
      return;
    }
    const update = () => {
      const rem = Math.max(0, Math.ceil((room.hostGraceEndsAt! - Date.now()) / 1000));
      setGraceSecondsLeft(rem);
    };
    update();
    const timer = window.setInterval(update, 1000);
    return () => window.clearInterval(timer);
  }, [room?.hostGraceEndsAt]);

  const pendingPlaylistStartVideoIdRef = useRef<string | null>(null);
  const playlistHydrationRunRef = useRef<number>(0);
  const latestPlaybackRef = useRef(room?.playback ?? null);
  latestPlaybackRef.current = room?.playback ?? null;

  const resolveCurrentQueueIndex = useCallback((): number => {
    const pb = latestPlaybackRef.current;
    if (!pb || pb.playlist.length === 0) return -1;
    if (
      pb.playlistIndex >= 0 &&
      pb.playlistIndex < pb.playlist.length &&
      (!pb.videoId || pb.playlist[pb.playlistIndex].videoId === pb.videoId)
    ) {
      return pb.playlistIndex;
    }
    if (pb.videoId) {
      const idx = pb.playlist.findIndex((item) => item.videoId === pb.videoId);
      if (idx >= 0) return idx;
    }
    return Math.max(0, Math.min(pb.playlist.length - 1, pb.playlistIndex));
  }, []);

  const handlePlayQueueIndex = useCallback(
    (index: number) => {
      const pb = latestPlaybackRef.current;
      if (!pb) return;
      const item = pb.playlist[index];
      if (!item) return;

      if (!isHost) {
        if (canEditQueue) {
          selectQueueIndex(index);
        }
        return;
      }

      // Single source of truth: always play the exact videoId directly (playlistId: null)
      const nextPatch = {
        mediaSource: item.source,
        videoId: item.videoId,
        playlistId: null,
        title: item.title,
        author: item.author,
        duration: item.duration ?? null,
        position: 0,
        state: 'playing' as const,
        playlistIndex: index,
      };
      optimisticUpdatePlayback(nextPatch);
      publishPlaybackUpdate(nextPatch);
    },
    [isHost, canEditQueue, selectQueueIndex, optimisticUpdatePlayback, publishPlaybackUpdate],
  );

  const handleNativePlaylistLoaded = useCallback(
    (playlistId: string, videoIds: string[], currentIndex: number) => {
      const pb = latestPlaybackRef.current;
      if (!pb || !isHost) return;
      const runId = ++playlistHydrationRunRef.current;

      // Deduplicate while preserving playlist order (capped at 50 tracks)
      const uniqueIds: string[] = [];
      const seen = new Set<string>();
      for (const vid of videoIds) {
        if (!seen.has(vid)) {
          seen.add(vid);
          uniqueIds.push(vid);
          if (uniqueIds.length >= 50) break;
        }
      }
      if (uniqueIds.length === 0) return;

      const source = pb.mediaSource;
      const authorFallback = source === 'youtube_music' ? 'YouTube Music' : 'YouTube';
      const addedBy = selfParticipant?.displayName ?? 'Host';

      // Start on the linked track if user pasted watch?v=XYZ&list=PL..., otherwise start at track 0
      let effectiveIndex = Math.max(0, Math.min(uniqueIds.length - 1, currentIndex));
      const targetVid = pendingPlaylistStartVideoIdRef.current;
      pendingPlaylistStartVideoIdRef.current = null;
      if (targetVid) {
        const foundIdx = uniqueIds.indexOf(targetVid);
        effectiveIndex = foundIdx >= 0 ? foundIdx : 0;
      }

      const activeVideoData = playerRef.current?.getVideoData?.();
      const initialItems: PlaylistItem[] = uniqueIds.map((vid, idx) => {
        const isCurrent = idx === effectiveIndex && activeVideoData?.video_id === vid;
        return {
          id: `${playlistId}-${idx}-${vid}`,
          videoId: vid,
          title: isCurrent && activeVideoData?.title ? activeVideoData.title : `Track ${idx + 1}`,
          author: isCurrent && activeVideoData?.author ? activeVideoData.author : authorFallback,
          source,
          addedBy,
        };
      });

      const startItem = initialItems[effectiveIndex];

      // Immediately transition out of YouTube's opaque internal playlist into deterministic Queue playback (playlistId: null)
      const switchPatch = {
        mediaSource: source,
        videoId: startItem.videoId,
        playlistId: null,
        title: startItem.title,
        author: startItem.author,
        duration: null,
        position: 0,
        state: 'playing' as const,
        playlist: initialItems,
        playlistIndex: effectiveIndex,
      };
      optimisticUpdatePlayback(switchPatch);
      publishPlaybackUpdate(switchPatch);

      // Hydrate real song titles & artists via official YouTube oEmbed (non-destructively merged against latest queue)
      void (async () => {
        const metaMap = new Map<string, { title: string; author: string }>();

        // 1. Resolve starting track immediately so title & synchronized lyrics match right away
        try {
          const startMeta = await fetchVideoMetadata(startItem.videoId);
          if (playlistHydrationRunRef.current !== runId) return;
          metaMap.set(startItem.id, { title: startMeta.title, author: startMeta.author });
          const curPb = latestPlaybackRef.current;
          if (curPb) {
            const merged = curPb.playlist.map((it) => {
              const m = metaMap.get(it.id);
              return m ? { ...it, title: m.title, author: m.author } : it;
            });
            const stillOnStart = curPb.videoId === startItem.videoId;
            const patch = {
              playlist: merged,
              ...(stillOnStart ? { title: startMeta.title, author: startMeta.author } : {}),
            };
            optimisticUpdatePlayback(patch);
            publishPlaybackUpdate(patch);
          }
        } catch {
          // ignore
        }

        // 2. Hydrate remaining tracks in gentle batches of 5 without ever resurrecting deleted items
        const remaining = initialItems.filter((it) => it.id !== startItem.id);
        const BATCH_SIZE = 5;
        for (let i = 0; i < remaining.length; i += BATCH_SIZE) {
          if (playlistHydrationRunRef.current !== runId) return;
          const slice = remaining.slice(i, i + BATCH_SIZE);
          await Promise.all(
            slice.map(async (item) => {
              try {
                const meta = await fetchVideoMetadata(item.videoId);
                metaMap.set(item.id, { title: meta.title, author: meta.author });
              } catch {
                // Keep fallback label if oEmbed fails
              }
            }),
          );
          if (playlistHydrationRunRef.current !== runId) return;
          const curPb = latestPlaybackRef.current;
          if (!curPb) return;
          // Push updates on first batch, every 10 items, and final batch — strictly merging into current queue
          if (i === 0 || i % 10 === 0 || i + BATCH_SIZE >= remaining.length) {
            const merged = curPb.playlist.map((it) => {
              const m = metaMap.get(it.id);
              return m ? { ...it, title: m.title, author: m.author } : it;
            });
            const activeItem = merged.find((it) => it.videoId === curPb.videoId);
            const shouldRefreshActiveTitle =
              activeItem && curPb.title && /^Track \d+$/.test(curPb.title);
            const patch = {
              playlist: merged,
              ...(shouldRefreshActiveTitle
                ? { title: activeItem.title, author: activeItem.author }
                : {}),
            };
            optimisticUpdatePlayback(patch);
            publishPlaybackUpdate(patch);
          }
        }
      })();
    },
    [isHost, selfParticipant?.displayName, optimisticUpdatePlayback, publishPlaybackUpdate],
  );

  const handleMediaAdvance = useCallback(() => {
    const pb = latestPlaybackRef.current;
    if (!pb || !isHost) return;
    if (repeatTrackRef.current && playerRef.current) {
      try {
        playerRef.current.seekTo(0, true);
        playerRef.current.playVideo();
      } catch {
        // ignore
      }
      publishPlaybackUpdate({
        position: 0,
        state: 'playing',
      });
      return;
    }
    // Fallback only if an unextracted native playlist is still active
    if (pb.playlistId && pb.playlist.length === 0) {
      return;
    }
    const curIdx = resolveCurrentQueueIndex();
    const nextIdx = curIdx + 1;
    if (nextIdx >= 0 && nextIdx < pb.playlist.length) {
      handlePlayQueueIndex(nextIdx);
    }
  }, [isHost, resolveCurrentQueueIndex, handlePlayQueueIndex, publishPlaybackUpdate]);

  const {
    liveTime,
    duration,
    driftMs,
    needsManualPlay,
    localPreviewMode,
    handlePlayerStateChange,
    handlePlaybackRateChange,
    forceResyncToRoom,
    jumpLocallyToTimestamp,
    hostSeekEveryone,
    hostRestartPlayback,
  } = usePlaybackSync({
    playerRef,
    isPlayerReady,
    playback: room?.playback ?? null,
    isHost,
    clockOffsetMs,
    autoSyncDrift: preferences.autoSyncDrift,
    publishPlaybackUpdate,
    onMediaAdvance: handleMediaAdvance,
    onNativePlaylistLoaded: handleNativePlaylistLoaded,
  });

  // Live video-reactive dynamic page colors & 4-corner ambient lighting
  const liveAmbientColors = useDynamicVideoColors({
    videoId: room?.playback.videoId ?? null,
    liveTime,
    duration: duration || room?.playback.duration || 0,
    isPlaying: room?.playback.state === 'playing',
    enabled: true,
  });

  const hasMediaNow = Boolean(room?.playback.videoId || room?.playback.playlistId);
  const showRoomWideAmbient = Boolean(
    preferences.ambientLighting && hasMediaNow && liveAmbientColors.active,
  );

  // Zero-blur wide-distance room wash: soft multi-stop alpha falloff reaches header, lyrics & sidebar at 60fps
  const roomAmbientGradient = useMemo(() => {
    if (!showRoomWideAmbient) return null;
    const { topLeft: tl, topRight: tr, bottomLeft: bl, secondary: far } = liveAmbientColors;
    return [
      `radial-gradient(54% 44% at 24% 18%, rgba(${tl.r}, ${tl.g}, ${tl.b}, 0.22) 0%, rgba(${tl.r}, ${tl.g}, ${tl.b}, 0.09) 42%, rgba(${tl.r}, ${tl.g}, ${tl.b}, 0) 100%)`,
      `radial-gradient(50% 42% at 76% 16%, rgba(${tr.r}, ${tr.g}, ${tr.b}, 0.18) 0%, rgba(${tr.r}, ${tr.g}, ${tr.b}, 0.07) 42%, rgba(${tr.r}, ${tr.g}, ${tr.b}, 0) 100%)`,
      `radial-gradient(52% 46% at 28% 78%, rgba(${bl.r}, ${bl.g}, ${bl.b}, 0.16) 0%, rgba(${bl.r}, ${bl.g}, ${bl.b}, 0.06) 44%, rgba(${bl.r}, ${bl.g}, ${bl.b}, 0) 100%)`,
      `radial-gradient(48% 44% at 84% 76%, rgba(${far.r}, ${far.g}, ${far.b}, 0.15) 0%, rgba(${far.r}, ${far.g}, ${far.b}, 0.05) 44%, rgba(${far.r}, ${far.g}, ${far.b}, 0) 100%)`,
    ].join(', ');
  }, [showRoomWideAmbient, liveAmbientColors]);

  // Independent Video Subtitles controller (strictly separate from Music Lyrics)
  const captions = useVideoCaptions({
    playerRef,
    isPlayerReady,
    videoId: room?.playback.videoId ?? null,
    hostDefaultCaptionLang: room?.settings.defaultCaptionLang ?? null,
  });

  const handleCombinedPlayerStateChange = useCallback(
    (stateCode: number) => {
      handlePlayerStateChange(stateCode);
      if (stateCode === YT_STATE.PLAYING || stateCode === YT_STATE.CUED) {
        captions.handlePlaybackStarted();
      }
    },
    [captions, handlePlayerStateChange],
  );

  const lyricsActive = Boolean(
    room?.settings.lyricsEnabled && (showLyricsPanel || mobileTab === 'lyrics' || fullscreenLyrics),
  );

  const {
    lyrics,
    loading: lyricsLoading,
    error: lyricsError,
    activeLineIndex,
    activeWordIndex,
    refetchLyrics,
  } = useLyrics({
    enabled: lyricsActive,
    trackTitle: room?.playback.title ?? null,
    artistName: room?.playback.author ?? null,
    duration: duration || room?.playback.duration || null,
    currentTime: liveTime,
    offsetMs: preferences.lyricsOffsetMs,
    isPlaying: room?.playback.state === 'playing',
    playbackRate: room?.playback.playbackRate ?? 1,
  });

  const loadOrQueueMedia = useCallback(
    async (rawUrl: string, mode: 'play' | 'queue', overrideSource?: MediaSource) => {
      if (!room) return;
      const chosenSource = overrideSource ?? sourceSelector;
      const parsed = parseYouTubeUrl(rawUrl, chosenSource);
      if (!parsed.valid) {
        setMediaInputError(parsed.error || 'Unsupported YouTube URL.');
        return;
      }

      const effectiveSource = parsed.source;
      if (effectiveSource !== sourceSelector) {
        setSourceSelector(effectiveSource);
      }

      setMediaInputError(null);
      setLoadingMedia(true);
      try {
        let title = parsed.playlistId
          ? effectiveSource === 'youtube_music'
            ? 'YouTube Music Playlist'
            : 'YouTube Playlist'
          : effectiveSource === 'youtube_music'
            ? `YouTube Music Track (${parsed.videoId})`
            : `YouTube Video (${parsed.videoId})`;
        let author = effectiveSource === 'youtube_music' ? 'YouTube Music' : 'YouTube';

        if (parsed.videoId) {
          try {
            const meta = await fetchVideoMetadata(parsed.videoId);
            title = meta.title;
            author = meta.author;
          } catch {
            // Keep clean fallback title if oEmbed fails
          }
        }

        const currentQueue = room.playback.playlist;

        if (mode === 'queue' && parsed.videoId) {
          const newItem: PlaylistItem = {
            id: crypto.randomUUID(),
            videoId: parsed.videoId,
            title,
            author,
            source: effectiveSource,
            addedBy: selfParticipant?.displayName ?? 'Host',
          };
          const nextQueue = [...currentQueue, newItem];
          const shouldStartImmediately = !room.playback.videoId && !room.playback.playlistId;

          publishPlaybackUpdate({
            playlist: nextQueue,
            ...(shouldStartImmediately
              ? {
                  mediaSource: effectiveSource,
                  videoId: newItem.videoId,
                  playlistId: null,
                  title: newItem.title,
                  author: newItem.author,
                  position: 0,
                  state: 'playing',
                  playlistIndex: nextQueue.length - 1,
                }
              : {}),
          });
          showToast('success', `Added "${title}" to queue.`);
        } else if (parsed.playlistId) {
          // Load full YouTube / YouTube Music playlist (tracks auto-populate into Queue once loaded)
          playlistHydrationRunRef.current++;
          pendingPlaylistStartVideoIdRef.current = parsed.videoId;

          publishPlaybackUpdate({
            mediaSource: effectiveSource,
            videoId: parsed.videoId,
            playlistId: parsed.playlistId,
            title,
            author,
            duration: null,
            position: 0,
            state: 'playing',
            playlist: [],
            playlistIndex: 0,
          });
          if (effectiveSource === 'youtube_music') {
            setShowLyricsPanel(true);
          }
          showToast(
            'success',
            effectiveSource === 'youtube_music'
              ? 'Loaded YouTube Music playlist — tracks will populate in Queue.'
              : 'Loaded YouTube playlist — items will populate in Queue.',
          );
        } else {
          playlistHydrationRunRef.current++;
          pendingPlaylistStartVideoIdRef.current = null;
          let nextQueue = currentQueue;
          let nextIndex = room.playback.playlistIndex;
          if (parsed.videoId) {
            const existingIdx = currentQueue.findIndex((q) => q.videoId === parsed.videoId);
            if (existingIdx >= 0) {
              nextIndex = existingIdx;
            } else {
              const newItem: PlaylistItem = {
                id: crypto.randomUUID(),
                videoId: parsed.videoId,
                title,
                author,
                source: effectiveSource,
                addedBy: selfParticipant?.displayName ?? 'Host',
              };
              nextQueue = [...currentQueue, newItem];
              nextIndex = nextQueue.length - 1;
            }
          }

          publishPlaybackUpdate({
            mediaSource: effectiveSource,
            videoId: parsed.videoId,
            playlistId: null,
            title,
            author,
            duration: null,
            position: 0,
            state: 'playing',
            playlist: nextQueue,
            playlistIndex: nextIndex,
          });
          if (effectiveSource === 'youtube_music') {
            setShowLyricsPanel(true);
          }
        }

        setMediaUrlInput('');
      } catch (err) {
        setMediaInputError(err instanceof Error ? err.message : 'Unable to load this link.');
      } finally {
        setLoadingMedia(false);
      }
    },
    [room, sourceSelector, selfParticipant?.displayName, publishPlaybackUpdate, showToast],
  );

  const runHostSearch = useCallback(
    async (rawQuery: string, sourceOverride?: MediaSource) => {
      if (!isHost) return;
      const query = rawQuery.trim();
      if (query.length < 2) {
        setSearchError('Type at least 2 characters to search.');
        return;
      }
      setSearchError(null);
      setMediaInputError(null);
      setSearchLoading(true);
      setHasSearched(true);
      try {
        const results = await searchYouTubeMedia({
          roomCode,
          sessionToken,
          query,
          source: sourceOverride ?? sourceSelector,
        });
        setSearchResults(results);
      } catch (err) {
        setSearchError(err instanceof Error ? err.message : 'Search unavailable right now.');
        setSearchResults([]);
      } finally {
        setSearchLoading(false);
      }
    },
    [isHost, roomCode, sessionToken, sourceSelector],
  );

  const handlePickSearchResult = useCallback(
    (item: SearchResultItem, mode: 'play' | 'queue') => {
      if (!room || !isHost) return;
      const currentQueue = room.playback.playlist;
      const effectiveSource = sourceSelector;

      if (mode === 'queue') {
        const newItem: PlaylistItem = {
          id: crypto.randomUUID(),
          videoId: item.videoId,
          title: item.title,
          author: item.author,
          source: effectiveSource,
          addedBy: selfParticipant?.displayName ?? 'Host',
          duration: null,
        };
        const nextQueue = [...currentQueue, newItem];
        const shouldStartImmediately = !room.playback.videoId && !room.playback.playlistId;

        publishPlaybackUpdate({
          playlist: nextQueue,
          ...(shouldStartImmediately
            ? {
                mediaSource: effectiveSource,
                videoId: newItem.videoId,
                playlistId: null,
                title: newItem.title,
                author: newItem.author,
                duration: null,
                position: 0,
                state: 'playing',
                playlistIndex: nextQueue.length - 1,
              }
            : {}),
        });
        showToast('success', `Added "${item.title}" to queue.`);
        return;
      }

      playlistHydrationRunRef.current++;
      pendingPlaylistStartVideoIdRef.current = null;
      let nextQueue = currentQueue;
      let nextIndex = room.playback.playlistIndex;
      const existingIdx = currentQueue.findIndex((q) => q.videoId === item.videoId);
      if (existingIdx >= 0) {
        nextIndex = existingIdx;
      } else {
        const newItem: PlaylistItem = {
          id: crypto.randomUUID(),
          videoId: item.videoId,
          title: item.title,
          author: item.author,
          source: effectiveSource,
          addedBy: selfParticipant?.displayName ?? 'Host',
          duration: null,
        };
        nextQueue = [...currentQueue, newItem];
        nextIndex = nextQueue.length - 1;
      }

      const nextPatch = {
        mediaSource: effectiveSource,
        videoId: item.videoId,
        playlistId: null,
        title: item.title,
        author: item.author,
        duration: null,
        position: 0,
        state: 'playing' as const,
        playlist: nextQueue,
        playlistIndex: nextIndex,
      };
      optimisticUpdatePlayback(nextPatch);
      publishPlaybackUpdate(nextPatch);
      if (effectiveSource === 'youtube_music') {
        setShowLyricsPanel(true);
      }
      setSearchResults([]);
      setHasSearched(false);
      setMediaUrlInput('');
    },
    [
      room,
      isHost,
      sourceSelector,
      selfParticipant?.displayName,
      optimisticUpdatePlayback,
      publishPlaybackUpdate,
      showToast,
    ],
  );

  const handleMediaFormSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = mediaUrlInput.trim();
    if (!trimmed) return;

    if (isHost) {
      if (mediaInputMode === 'search') {
        // Smart fallback: if the host pastes a YouTube URL while in Search mode, play it directly
        const maybeUrl = parseYouTubeUrl(trimmed, sourceSelector);
        if (maybeUrl.valid && /^https?:\/\//i.test(trimmed)) {
          void loadOrQueueMedia(trimmed, 'play');
          return;
        }
        void runHostSearch(trimmed);
      } else {
        void loadOrQueueMedia(trimmed, 'play');
      }
    } else if (canEditQueue) {
      const parsed = parseYouTubeUrl(trimmed, sourceSelector);
      if (!parsed.valid || !parsed.videoId) {
        setMediaInputError(parsed.error || 'Paste a valid YouTube video or song link to add to queue.');
        return;
      }
      setMediaInputError(null);
      addQueueItem({ url: trimmed, source: parsed.source });
      setMediaUrlInput('');
    } else if (room?.settings.allowParticipantRequests) {
      const parsed = parseYouTubeUrl(trimmed, sourceSelector);
      if (!parsed.valid) {
        setMediaInputError(parsed.error || 'Unsupported YouTube URL.');
        return;
      }
      setMediaInputError(null);
      sendHostRequest({ requestType: 'queue_add', url: trimmed });
      setMediaUrlInput('');
    }
  };

  const handleRemoveQueueItem = (itemId: string) => {
    const pb = latestPlaybackRef.current;
    if (!pb) return;
    if (!isHost) {
      if (canEditQueue) {
        removeQueueItem(itemId);
      }
      return;
    }

    const idx = pb.playlist.findIndex((i) => i.id === itemId);
    if (idx === -1) return;

    const currentIdx = resolveCurrentQueueIndex();
    const isRemovingCurrent = idx === currentIdx && pb.playlist[idx]?.videoId === pb.videoId;
    const nextQueue = pb.playlist.filter((i) => i.id !== itemId);

    if (nextQueue.length === 0) {
      const emptyPatch = {
        playlist: [],
        playlistIndex: 0,
        ...(isRemovingCurrent
          ? {
              videoId: null,
              playlistId: null,
              title: null,
              author: null,
              duration: null,
              position: 0,
              state: 'idle' as const,
            }
          : {}),
      };
      optimisticUpdatePlayback(emptyPatch);
      publishPlaybackUpdate(emptyPatch);
      return;
    }

    if (isRemovingCurrent) {
      const nextIdx = Math.min(idx, nextQueue.length - 1);
      const nextItem = nextQueue[nextIdx];
      const patch = {
        playlist: nextQueue,
        playlistIndex: nextIdx,
        mediaSource: nextItem.source,
        videoId: nextItem.videoId,
        playlistId: null,
        title: nextItem.title,
        author: nextItem.author,
        duration: nextItem.duration ?? null,
        position: 0,
        state: 'playing' as const,
      };
      optimisticUpdatePlayback(patch);
      publishPlaybackUpdate(patch);
      return;
    }

    const nextIndex = Math.max(
      0,
      Math.min(nextQueue.length - 1, idx < currentIdx ? currentIdx - 1 : currentIdx),
    );
    const patch = { playlist: nextQueue, playlistIndex: nextIndex };
    optimisticUpdatePlayback(patch);
    publishPlaybackUpdate(patch);
  };

  const handlePlayPrev = () => {
    const pb = latestPlaybackRef.current;
    if (!pb || (!isHost && !canEditQueue)) return;
    if (pb.playlist.length > 0) {
      const curIdx = resolveCurrentQueueIndex();
      if (curIdx > 0) {
        handlePlayQueueIndex(curIdx - 1);
      } else if (isHost) {
        hostRestartPlayback();
      }
      return;
    }
    if (isHost && pb.playlistId && playerRef.current) {
      try {
        playerRef.current.previousVideo();
      } catch {
        // ignore
      }
    }
  };

  const handlePlayNext = () => {
    const pb = latestPlaybackRef.current;
    if (!pb || (!isHost && !canEditQueue)) return;
    if (pb.playlist.length > 0) {
      const curIdx = resolveCurrentQueueIndex();
      if (curIdx >= 0 && curIdx + 1 < pb.playlist.length) {
        handlePlayQueueIndex(curIdx + 1);
      }
      return;
    }
    if (isHost && pb.playlistId && playerRef.current) {
      try {
        playerRef.current.nextVideo();
      } catch {
        // ignore
      }
    }
  };

  const handleApproveRequest = (req: HostRequestItem) => {
    dismissHostRequest(req.id);
    if (req.type === 'seek' && typeof req.timestamp === 'number') {
      hostSeekEveryone(req.timestamp);
    } else if (req.type === 'queue_add' && req.note) {
      void loadOrQueueMedia(req.note, 'queue');
    }
  };

  const handleCopyInvite = async () => {
    const url = `${window.location.origin}/room/${roomCode}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 2000);
    } catch {
      showToast('info', `Room URL: ${url}`);
    }
  };

  if (!room) {
    return (
      <div className="sr-page min-h-screen flex flex-col items-center justify-center p-6">
        <RefreshCw className="w-5 h-5 text-[var(--brand-accent)] animate-spin mb-3" />
        <p className="text-sm font-medium text-[var(--sr-text)]">
          Joining room {roomCode}...
        </p>
      </div>
    );
  }

  const onlineParticipants = room.participants.filter((p) => p.isOnline);
  const hostParticipant = room.participants.find((p) => p.isHost);
  const hasMedia = Boolean(room.playback.videoId || room.playback.playlistId);
  const totalDuration = duration || room.playback.duration || 0;

  const isSplitLyricsActive = Boolean(showLyricsPanel && room.settings.lyricsEnabled);

  // Clear human-readable playback & connection status (no noisy technical drift metrics)
  const playbackStatusLabel = (() => {
    if (connectionStatus === 'reconnecting') return { text: 'Reconnecting', tone: 'warning' as const };
    if (connectionStatus === 'disconnected') return { text: 'Disconnected', tone: 'danger' as const };
    if (connectionStatus === 'syncing') return { text: 'Synchronising', tone: 'warning' as const };
    if (!hasMedia) return { text: 'Waiting for media', tone: 'muted' as const };
    if (room.playback.state === 'buffering') return { text: 'Buffering', tone: 'warning' as const };
    if (room.playback.state === 'paused') return { text: 'Paused', tone: 'muted' as const };
    if (room.playback.state === 'ended') return { text: 'Ended', tone: 'muted' as const };
    if (!isHost && Math.abs(driftMs) > 600) return { text: 'Synchronising', tone: 'warning' as const };
    return { text: 'Playing', tone: 'active' as const };
  })();

  const statusColor =
    playbackStatusLabel.tone === 'active'
      ? 'var(--brand-accent)'
      : playbackStatusLabel.tone === 'warning'
        ? 'var(--sr-warning)'
        : playbackStatusLabel.tone === 'danger'
          ? 'var(--sr-danger)'
          : 'var(--sr-text-muted)';

  const activeMediaIdForChat = room.playback.videoId || room.playback.playlistId;
  const roomPolls = room.polls ?? [];
  const totalChatItemsCount = room.messages.length + room.comments.length + roomPolls.length;

  return (
    <div className="sr-page relative min-h-screen flex flex-col overflow-x-clip pb-[env(safe-area-inset-bottom)]">
      {/* Room-Wide Far-Distance Ambient Light Spill (non-fixed, zero-blur GPU opacity cross-fade — zero flicker) */}
      {showRoomWideAmbient && roomAmbientGradient && (
        <AmbientCrossfadeLayer
          gradient={roomAmbientGradient}
          opacity={room.playback.state === 'playing' ? 1 : 0.48}
          className="absolute inset-0 z-0 overflow-hidden"
        />
      )}

      {/* Compact 52px Single-Row Room Header */}
      <header className="sr-header sticky top-0 z-30">
        <div className="max-w-[1680px] mx-auto px-3 sm:px-5 h-[52px] flex items-center justify-between gap-3">
          {/* Left: Brand + Room Name + Copyable Code */}
          <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => onLeaveRoom()}
              title="Leave room"
              className="inline-flex items-center gap-2 text-[var(--sr-text)] font-display font-bold text-sm sm:text-base shrink-0"
            >
              <BrandMark size={22} />
              <span className="hidden sm:inline">SyncRoom</span>
            </button>
            <span className="text-[var(--sr-text-muted)] hidden sm:inline" aria-hidden="true">
              /
            </span>
            <h1 className="text-sm font-display font-bold text-[var(--sr-text)] truncate max-w-[115px] sm:max-w-[200px]">
              {room.roomName}
            </h1>
            <button
              type="button"
              onClick={handleCopyInvite}
              title="Copy room invitation link"
              aria-label={`Copy room code ${room.roomCode}`}
              className="sr-btn-ghost h-7 px-2 font-mono text-xs font-bold inline-flex items-center gap-1 shrink-0"
              style={{ color: 'var(--brand-accent)' }}
            >
              <span>{room.roomCode}</span>
              {copiedCode ? (
                <Check className="w-3 h-3 text-[var(--sr-success)]" />
              ) : (
                <Copy className="w-3 h-3 text-[var(--sr-text-muted)]" />
              )}
            </button>
          </div>

          {/* Center: Quiet Inline Room Info */}
          <div className="hidden md:flex items-center gap-2.5 text-xs text-[var(--sr-text-secondary)] shrink-0">
            <span className="inline-flex items-center gap-1 tabular-nums">
              <Users className="w-3.5 h-3.5 text-[var(--sr-text-muted)]" />
              {onlineParticipants.length}
            </span>
            <span aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1 truncate max-w-[140px]">
              <Crown className="w-3.5 h-3.5 text-[var(--brand-accent)] shrink-0" />
              <span className="truncate">{hostParticipant?.displayName ?? 'Host'}</span>
            </span>
            {connectionStatus !== 'connected' && (
              <>
                <span aria-hidden="true">·</span>
                <span
                  className="inline-flex items-center gap-1 font-medium"
                  style={{ color: statusColor }}
                >
                  {connectionStatus === 'disconnected' ? (
                    <WifiOff className="w-3.5 h-3.5" />
                  ) : (
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  )}
                  {playbackStatusLabel.text}
                </span>
              </>
            )}
          </div>

          {/* Right: Compact Utility Controls */}
          <div className="flex items-center gap-1 shrink-0">
            <PWAInstallButton compact />

            {/* Full-Screen Browser Toggle (Hides Chrome tabs & URL bar) */}
            {fullscreenSupported && (
              <button
                type="button"
                onClick={() => void toggleFullscreen()}
                title={isFullscreen ? 'Exit full screen' : 'Full screen app'}
                aria-label={isFullscreen ? 'Exit full screen' : 'Enter full screen'}
                aria-pressed={isFullscreen}
                className="sr-btn-ghost h-8 w-8 flex items-center justify-center"
                style={
                  isFullscreen
                    ? { color: 'var(--brand-accent)', backgroundColor: 'var(--brand-accent-soft)' }
                    : undefined
                }
              >
                {isFullscreen ? (
                  <Minimize className="w-4 h-4" />
                ) : (
                  <Maximize className="w-4 h-4" />
                )}
              </button>
            )}

            {/* Focus Mode Sidebar Collapse Toggle (Desktop) */}
            <button
              type="button"
              onClick={() => setFocusMode((v) => !v)}
              title={focusMode ? 'Show room sidebar' : 'Focus Mode (hide sidebar)'}
              aria-label={focusMode ? 'Show room sidebar' : 'Focus Mode'}
              aria-pressed={focusMode}
              className="sr-btn-ghost hidden lg:inline-flex h-8 px-2.5 text-xs font-medium items-center gap-1.5 whitespace-nowrap"
              style={
                focusMode
                  ? { color: 'var(--brand-accent)', backgroundColor: 'var(--brand-accent-soft)' }
                  : undefined
              }
            >
              {focusMode ? (
                <>
                  <PanelRightOpen className="w-4 h-4" />
                  <span>Sidebar</span>
                </>
              ) : (
                <>
                  <PanelRightClose className="w-4 h-4" />
                  <span>Focus</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={onOpenAppearance}
              title="Appearance & Themes"
              aria-label="Appearance and Themes"
              className="sr-btn-ghost h-8 w-8 flex items-center justify-center"
            >
              <Palette className="w-4 h-4 text-[var(--brand-accent)]" />
            </button>

            <button
              type="button"
              onClick={() => setShowRoomSettings(true)}
              title="Room Settings"
              aria-label="Room Settings"
              className="sr-btn-ghost h-8 w-8 flex items-center justify-center"
            >
              <Settings className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={onOpenUserSettings}
              title="User Settings"
              aria-label="User Settings"
              className="sr-btn-ghost h-8 w-8 hidden sm:flex items-center justify-center"
            >
              <SlidersHorizontal className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => onLeaveRoom()}
              title="Exit room"
              aria-label="Exit room"
              className="sr-btn-ghost h-8 w-8 flex items-center justify-center hover:!text-[var(--sr-danger)]"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      {/* Transient Toast Notification */}
      {toast && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-50 max-w-md w-[calc(100%-2rem)]">
          <div
            className="sr-dialog px-4 py-2.5 text-xs font-medium flex items-center gap-2 text-[var(--sr-text)]"
            style={{
              borderColor:
                toast.tone === 'error'
                  ? 'var(--sr-danger)'
                  : toast.tone === 'success'
                    ? 'var(--sr-success)'
                    : 'var(--sr-border-strong)',
            }}
          >
            <AlertCircle
              className="w-4 h-4 shrink-0"
              style={{
                color:
                  toast.tone === 'error'
                    ? 'var(--sr-danger)'
                    : toast.tone === 'success'
                      ? 'var(--sr-success)'
                      : 'var(--brand-accent)',
              }}
            />
            <span>{toast.text}</span>
          </div>
        </div>
      )}

      {/* Main Responsive Workspace */}
      <div className="relative z-10 flex-1 w-full max-w-[1680px] mx-auto flex flex-col lg:flex-row min-h-0">
        {/* PRIMARY MEDIA + SPLIT-STAGE LYRICS WORKSPACE */}
        <main className="flex-1 min-w-0 p-3 sm:p-5 space-y-3.5 overflow-y-auto overflow-x-clip">
          {/* Genuine Issue Banners (Only shown when action is actually needed) */}
          {graceSecondsLeft !== null && (
            <div
              className="px-4 py-2.5 text-xs font-medium text-[var(--sr-text)]"
              style={{
                borderRadius: 'var(--sr-radius-control)',
                backgroundColor: 'var(--sr-warning-soft)',
                border: '1px solid var(--sr-warning)',
              }}
            >
              The host temporarily disconnected. Transferring host role automatically in{' '}
              <span className="font-mono font-bold tabular-nums">{graceSecondsLeft}s</span>.
            </div>
          )}

          {needsManualPlay && (
            <div
              className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-3"
              style={{
                borderRadius: 'var(--sr-radius-control)',
                backgroundColor: 'var(--brand-accent-soft)',
                border: '1px solid var(--brand-accent-border)',
              }}
            >
              <span className="text-xs font-medium text-[var(--sr-text)]">
                Browser autoplay paused. Tap to join synchronized playback.
              </span>
              <button
                type="button"
                onClick={forceResyncToRoom}
                className="sr-btn-primary h-8 px-3.5 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <Play className="w-3.5 h-3.5 fill-white" />
                Sync &amp; Play
              </button>
            </div>
          )}

          {localPreviewMode && !isHost && (
            <div
              className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-3"
              style={{
                borderRadius: 'var(--sr-radius-control)',
                backgroundColor: 'var(--sr-success-soft)',
                border: '1px solid var(--sr-success)',
              }}
            >
              <span className="text-xs font-medium text-[var(--sr-text)]">
                Previewing a moment locally. Room playback continues uninterrupted.
              </span>
              <button
                type="button"
                onClick={forceResyncToRoom}
                className="sr-btn-primary h-8 px-3.5 text-xs font-semibold whitespace-nowrap"
              >
                Return to live sync
              </button>
            </div>
          )}

          {/* Split-Stage Desktop Layout when Lyrics/Music Mode is open; Full-Width Theater otherwise */}
          <div
            className={
              isSplitLyricsActive
                ? 'grid grid-cols-1 lg:grid-cols-12 gap-4 lg:gap-5 items-start'
                : 'space-y-3.5 max-w-[1160px] mx-auto'
            }
          >
            {/* LEFT (or FULL) COLUMN: Official Player + Single Clean Media Bar + Mobile Immediate Lyrics */}
            <div
              className={`${
                isSplitLyricsActive
                  ? focusMode
                    ? 'lg:col-span-7'
                    : 'lg:col-span-7 xl:col-span-7'
                  : 'w-full'
              } space-y-3 min-w-0`}
            >
              {/* Official YouTube Player Stage with Ambient Mode Lighting */}
              <div className="relative">
                <YouTubePlayer
                  playerRef={playerRef}
                  hasMedia={hasMedia}
                  videoId={room.playback.videoId}
                  isPlaying={room.playback.state === 'playing'}
                  ambientLighting={preferences.ambientLighting}
                  liveAmbientColors={liveAmbientColors}
                  mediaSource={activeMediaSource}
                  isHost={isHost}
                  initialCaptionLoadPolicy={captions.prefs.enabled ? 1 : 0}
                  initialCaptionLangPref={
                    captions.prefs.preferredLang ||
                    (captions.prefs.followHostDefault ? room.settings.defaultCaptionLang : null)
                  }
                  onReady={() => setIsPlayerReady(true)}
                  onStateChange={handleCombinedPlayerStateChange}
                  onPlaybackRateChange={handlePlaybackRateChange}
                  onApiChange={captions.handleApiChange}
                  onQuickLoadSample={(url, src) => {
                    setSourceSelector(src);
                    void loadOrQueueMedia(url, 'play', src);
                  }}
                />
                <FloatingReactionsOverlay
                  reactions={floatingReactions}
                  enabled={room.settings.allowReactions && preferences.showFloatingReactions}
                />
              </div>

              {/* Single Authoritative Media Title + Compact Controls (No duplicate titles or duplicate progress bars) */}
              <div className="space-y-2 pt-0.5">
                <h2 className="text-base sm:text-lg font-display font-bold text-[var(--sr-text)] leading-snug line-clamp-1">
                  {room.playback.title || 'No media loaded yet'}
                </h2>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[var(--sr-text-secondary)] min-w-0">
                    <span className="truncate max-w-[180px] sm:max-w-[240px]">
                      {room.playback.author || 'Official YouTube Player'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-semibold" style={{ color: statusColor }}>
                      {playbackStatusLabel.text}
                    </span>
                    {hasMedia && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums text-[var(--sr-text)]">
                          {formatTimestamp(liveTime)}
                          {totalDuration > 0 ? ` / ${formatTimestamp(totalDuration)}` : ''}
                        </span>
                      </>
                    )}
                    {!isHost && hasMedia && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-[var(--sr-text-muted)]">Host-controlled</span>
                      </>
                    )}
                  </div>

                  {/* Primary Media Actions: Subtitles + Ambient + Lyrics (Desktop) + Queue/Repeat/Resync */}
                  <div className="flex items-center gap-1.5 flex-wrap shrink-0">
                    <SubtitlesPopover
                      hasMedia={hasMedia}
                      status={captions.status}
                      tracks={captions.tracks}
                      activeTrack={captions.activeTrack}
                      prefs={captions.prefs}
                      supportsFontSize={captions.supportsFontSize}
                      languageUnavailableNote={captions.languageUnavailableNote}
                      isHost={isHost}
                      hostDefaultCaptionLang={room.settings.defaultCaptionLang}
                      onToggleCaptions={captions.toggleCaptions}
                      onSelectTrack={captions.selectTrack}
                      onChangeFontSize={captions.changeFontSize}
                      onSetFollowHostDefault={captions.setFollowHostDefault}
                      onUpdateHostDefaultLang={(langCode) =>
                        updateRoomSettings({ defaultCaptionLang: langCode })
                      }
                      onRefresh={captions.refreshCaptions}
                    />

                    {hasMedia && (
                      <button
                        type="button"
                        onClick={() =>
                          onUpdatePreferences({
                            ...preferences,
                            ambientLighting: !preferences.ambientLighting,
                          })
                        }
                        title={
                          preferences.ambientLighting
                            ? 'Ambient lighting on (click to turn off)'
                            : 'Turn on ambient lighting'
                        }
                        aria-label="Toggle video ambient lighting"
                        aria-pressed={preferences.ambientLighting}
                        className="sr-btn-secondary h-8 px-2.5 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                        style={
                          preferences.ambientLighting
                            ? {
                                backgroundColor: 'var(--brand-accent-soft)',
                                borderColor: 'var(--brand-accent)',
                                color: 'var(--brand-accent)',
                              }
                            : undefined
                        }
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        <span className="hidden sm:inline">Ambient</span>
                      </button>
                    )}

                    {room.settings.lyricsEnabled && (
                      <button
                        type="button"
                        onClick={() => setShowLyricsPanel((v) => !v)}
                        className="sr-btn-secondary hidden lg:inline-flex h-8 px-2.5 text-xs font-semibold items-center gap-1.5 whitespace-nowrap"
                        style={
                          showLyricsPanel
                            ? {
                                backgroundColor: 'var(--brand-accent-soft)',
                                borderColor: 'var(--brand-accent)',
                                color: 'var(--brand-accent)',
                              }
                            : undefined
                        }
                      >
                        <Music2 className="w-3.5 h-3.5" />
                        Lyrics
                      </button>
                    )}

                    {isHost && hasMedia && (
                      <>
                        {(room.playback.playlist.length > 1 || room.playback.playlistId) && (
                          <>
                            <button
                              type="button"
                              onClick={handlePlayPrev}
                              disabled={!room.playback.playlistId && room.playback.playlistIndex <= 0}
                              title="Previous track"
                              aria-label="Previous track"
                              className="sr-btn-icon h-8 w-8 flex items-center justify-center disabled:opacity-35"
                            >
                              <SkipBack className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={handlePlayNext}
                              disabled={
                                !room.playback.playlistId &&
                                room.playback.playlistIndex >= room.playback.playlist.length - 1
                              }
                              title="Next track"
                              aria-label="Next track"
                              className="sr-btn-icon h-8 w-8 flex items-center justify-center disabled:opacity-35"
                            >
                              <SkipForward className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => setRepeatTrack((r) => !r)}
                          title={repeatTrack ? 'Repeat track enabled' : 'Repeat current track'}
                          aria-pressed={repeatTrack}
                          className="sr-btn-secondary h-8 px-2.5 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                          style={
                            repeatTrack
                              ? {
                                  backgroundColor: 'var(--brand-accent-soft)',
                                  borderColor: 'var(--brand-accent)',
                                  color: 'var(--brand-accent)',
                                }
                              : undefined
                          }
                        >
                          <Repeat className="w-3.5 h-3.5" />
                          <span className="hidden sm:inline">Repeat</span>
                        </button>
                        <button
                          type="button"
                          onClick={hostRestartPlayback}
                          title="Restart for everyone"
                          aria-label="Restart playback"
                          className="sr-btn-icon h-8 w-8 flex items-center justify-center"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                        </button>
                      </>
                    )}

                    {!isHost && hasMedia && (
                      <button
                        type="button"
                        onClick={forceResyncToRoom}
                        title="Re-sync playback to host"
                        className="sr-btn-secondary h-8 px-2.5 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        Re-sync
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* MOBILE & TABLET LYRICS / WORKSPACE IMMEDIATELY UNDER VIDEO WHEN MEDIA IS LOADED (< lg) */}
              {hasMedia && (
                <div className="lg:hidden sr-panel overflow-hidden flex flex-col h-[360px] sm:h-[430px]">
                  <div
                    className="flex items-center border-b sr-divider overflow-x-auto shrink-0"
                    style={{ backgroundColor: 'var(--sr-surface-2)' }}
                  >
                    {(
                      [
                        { id: 'lyrics', label: 'Lyrics', icon: Music2, count: 0 },
                        {
                          id: 'chat',
                          label: 'Chat',
                          icon: MessageSquare,
                          count: totalChatItemsCount,
                        },
                        { id: 'queue', label: 'Queue', icon: ListMusic, count: room.playback.playlist.length },
                        { id: 'people', label: 'People', icon: Users, count: onlineParticipants.length },
                      ] as const
                    ).map((tab) => {
                      const TabIcon = tab.icon;
                      const active = mobileTab === tab.id;
                      return (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => setMobileTab(tab.id)}
                          className="flex-1 min-w-[78px] h-11 px-2 text-xs font-semibold inline-flex items-center justify-center gap-1.5 border-b-2 transition-colors whitespace-nowrap"
                          style={{
                            borderColor: active ? 'var(--brand-accent)' : 'transparent',
                            color: active ? 'var(--sr-text)' : 'var(--sr-text-secondary)',
                            backgroundColor: active ? 'var(--sr-surface)' : 'transparent',
                          }}
                        >
                          <TabIcon
                            className="w-3.5 h-3.5 shrink-0"
                            style={{ color: active ? 'var(--brand-accent)' : undefined }}
                          />
                          <span>{tab.label}</span>
                          {tab.count > 0 && (
                            <span className="font-mono text-[10px] text-[var(--sr-text-muted)] tabular-nums">
                              {tab.count}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>

                  <div className="flex-1 min-h-0 overflow-hidden">
                    {mobileTab === 'lyrics' && (
                      <LyricsPanel
                        lyrics={lyrics}
                        loading={lyricsLoading}
                        error={lyricsError}
                        activeLineIndex={activeLineIndex}
                        activeWordIndex={activeWordIndex}
                        offsetMs={preferences.lyricsOffsetMs}
                        fontSize={preferences.lyricsFontSize}
                        autoScroll={preferences.lyricsAutoScroll}
                        videoId={room.playback.videoId}
                        trackTitle={room.playback.title}
                        artistName={room.playback.author}
                        liveTime={liveTime}
                        duration={totalDuration}
                        isHost={isHost}
                        lyricsEnabledInRoom={room.settings.lyricsEnabled}
                        variant="embedded"
                        onChangeOffset={(nextOffset) =>
                          onUpdatePreferences({ ...preferences, lyricsOffsetMs: nextOffset })
                        }
                        onChangeFontSize={(lyricsFontSize) =>
                          onUpdatePreferences({ ...preferences, lyricsFontSize })
                        }
                        onToggleAutoScroll={(lyricsAutoScroll) =>
                          onUpdatePreferences({ ...preferences, lyricsAutoScroll })
                        }
                        onManualSearch={(track, artist) => void refetchLyrics(track, artist)}
                        onSeekToLine={isHost ? hostSeekEveryone : undefined}
                        onToggleFullscreen={() => setFullscreenLyrics(true)}
                      />
                    )}
                    {mobileTab === 'chat' && (
                      <ChatPanel
                        messages={room.messages}
                        comments={room.comments}
                        polls={roomPolls}
                        mediaSource={activeMediaSource}
                        currentMediaId={activeMediaIdForChat}
                        liveTime={liveTime}
                        selfParticipantId={selfParticipantId}
                        hostParticipantId={room.hostParticipantId}
                        isHost={isHost}
                        isMuted={Boolean(selfParticipant?.isMuted)}
                        allowChat={room.settings.allowChat}
                        allowParticipantRequests={room.settings.allowParticipantRequests}
                        onSendMessage={sendChatMessage}
                        onAddComment={addVideoComment}
                        onCreatePoll={createPoll}
                        onVotePoll={votePoll}
                        onClosePoll={closePoll}
                        onJumpLocal={jumpLocallyToTimestamp}
                        onHostSeekEveryone={hostSeekEveryone}
                        onRequestHostSeek={(ts, note) =>
                          sendHostRequest({ requestType: 'seek', timestamp: ts, note })
                        }
                        onClearChat={clearChat}
                      />
                    )}
                    {mobileTab === 'queue' && (
                      <PlaylistQueuePanel
                        playlist={room.playback.playlist}
                        playlistIndex={room.playback.playlistIndex}
                        currentVideoId={room.playback.videoId}
                        currentPlaylistId={room.playback.playlistId}
                        isHost={isHost}
                        canEditQueue={canEditQueue}
                        mediaSource={activeMediaSource}
                        onSelectIndex={handlePlayQueueIndex}
                        onRemoveItem={handleRemoveQueueItem}
                        onPlayPrev={handlePlayPrev}
                        onPlayNext={handlePlayNext}
                        onFocusAddUrl={() => mediaInputRef.current?.focus()}
                      />
                    )}
                    {mobileTab === 'people' && (
                      <ParticipantsPanel
                        participants={room.participants}
                        selfParticipantId={selfParticipantId}
                        isHost={isHost}
                        hostRequests={hostRequests}
                        onTransferHost={transferHost}
                        onToggleQueueAccess={setParticipantQueueAccess}
                        onToggleMute={muteParticipant}
                        onKick={kickParticipant}
                        onApproveSeekRequest={handleApproveRequest}
                        onDismissRequest={dismissHostRequest}
                      />
                    )}
                  </div>
                </div>
              )}

              {/* Subtle Inline Emoji Reactions */}
              {room.settings.allowReactions && (
                <div className="pt-0.5 flex items-center justify-between gap-3">
                  <ReactionBar disabled={false} onReact={(emoji) => emitReaction(emoji)} />
                </div>
              )}

              {/* Streamlined Inline Media Loader: Host Search + Link | Queue DJ Direct Add | Participant Suggest */}
              {(isHost || canEditQueue || room.settings.allowParticipantRequests) && (
                <div className="pt-3 border-t sr-divider space-y-2.5">
                  <form onSubmit={handleMediaFormSubmit} className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {/* Video / Music Source Switcher */}
                        <div
                          className="inline-flex items-center p-0.5 shrink-0"
                          style={{
                            backgroundColor: 'var(--sr-surface-2)',
                            border: '1px solid var(--sr-border)',
                            borderRadius: 'var(--sr-radius-control)',
                          }}
                        >
                          <button
                            type="button"
                            onClick={() => setSourceSelector('youtube')}
                            className="h-7 px-2.5 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                            style={{
                              borderRadius: 'calc(var(--sr-radius-control) - 3px)',
                              backgroundColor:
                                sourceSelector === 'youtube' ? 'var(--sr-surface)' : 'transparent',
                              color:
                                sourceSelector === 'youtube'
                                  ? 'var(--sr-text)'
                                  : 'var(--sr-text-secondary)',
                            }}
                          >
                            <Video className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                            Video
                          </button>
                          <button
                            type="button"
                            onClick={() => setSourceSelector('youtube_music')}
                            className="h-7 px-2.5 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                            style={{
                              borderRadius: 'calc(var(--sr-radius-control) - 3px)',
                              backgroundColor:
                                sourceSelector === 'youtube_music'
                                  ? 'var(--brand-accent-soft)'
                                  : 'transparent',
                              color:
                                sourceSelector === 'youtube_music'
                                  ? 'var(--brand-accent)'
                                  : 'var(--sr-text-secondary)',
                            }}
                          >
                            <Music2 className="w-3.5 h-3.5" />
                            Music
                          </button>
                        </div>

                        {/* Host-only Search | Link Mode Switcher */}
                        {isHost && (
                          <div
                            className="inline-flex items-center p-0.5 shrink-0"
                            style={{
                              backgroundColor: 'var(--sr-surface-2)',
                              border: '1px solid var(--sr-border)',
                              borderRadius: 'var(--sr-radius-control)',
                            }}
                          >
                            <button
                              type="button"
                              onClick={() => {
                                setMediaInputMode('search');
                                setMediaInputError(null);
                              }}
                              className="h-7 px-2.5 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                              style={{
                                borderRadius: 'calc(var(--sr-radius-control) - 3px)',
                                backgroundColor:
                                  mediaInputMode === 'search' ? 'var(--sr-surface)' : 'transparent',
                                color:
                                  mediaInputMode === 'search'
                                    ? 'var(--sr-text)'
                                    : 'var(--sr-text-secondary)',
                              }}
                            >
                              <Search className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                              Search
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setMediaInputMode('link');
                                setSearchError(null);
                              }}
                              className="h-7 px-2.5 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                              style={{
                                borderRadius: 'calc(var(--sr-radius-control) - 3px)',
                                backgroundColor:
                                  mediaInputMode === 'link' ? 'var(--sr-surface)' : 'transparent',
                                color:
                                  mediaInputMode === 'link'
                                    ? 'var(--sr-text)'
                                    : 'var(--sr-text-secondary)',
                              }}
                            >
                              <Link2 className="w-3.5 h-3.5" />
                              Link
                            </button>
                          </div>
                        )}
                      </div>

                      {!isHost && canEditQueue && (
                        <span
                          className="inline-flex items-center gap-1 text-xs font-semibold"
                          style={{ color: 'var(--brand-accent)' }}
                        >
                          <ListMusic className="w-3.5 h-3.5" />
                          Queue DJ access enabled
                        </span>
                      )}
                    </div>

                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                      <input
                        ref={mediaInputRef}
                        type="text"
                        value={mediaUrlInput}
                        onChange={(e) => {
                          setMediaUrlInput(e.target.value);
                          setMediaInputError(null);
                          setSearchError(null);
                        }}
                        placeholder={
                          isHost && mediaInputMode === 'search'
                            ? sourceSelector === 'youtube_music'
                              ? 'Search YouTube Music songs, artists, or albums...'
                              : 'Search YouTube videos directly without leaving SyncRoom...'
                            : !isHost && canEditQueue
                              ? 'Paste any YouTube or YouTube Music link to add directly to queue...'
                              : sourceSelector === 'youtube_music'
                                ? 'Paste YouTube Music song, album, or playlist link...'
                                : 'Paste YouTube video or playlist link...'
                        }
                        className="sr-input flex-1 min-w-0 h-9 px-3 text-sm"
                      />

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="submit"
                          disabled={loadingMedia || searchLoading || !mediaUrlInput.trim()}
                          className="sr-btn-primary flex-1 sm:flex-initial h-9 px-4 text-xs font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-40 whitespace-nowrap"
                        >
                          {loadingMedia || searchLoading ? (
                            <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                          ) : isHost && mediaInputMode === 'search' ? (
                            <Search className="w-3.5 h-3.5" />
                          ) : !isHost && canEditQueue ? (
                            <Plus className="w-3.5 h-3.5" />
                          ) : (
                            <Play className="w-3.5 h-3.5 fill-white" />
                          )}
                          {isHost
                            ? mediaInputMode === 'search'
                              ? 'Search'
                              : 'Play'
                            : canEditQueue
                              ? 'Add to Queue'
                              : 'Suggest'}
                        </button>

                        {isHost && mediaInputMode === 'link' && (
                          <button
                            type="button"
                            disabled={loadingMedia || !mediaUrlInput.trim()}
                            onClick={() => void loadOrQueueMedia(mediaUrlInput, 'queue')}
                            className="sr-btn-secondary flex-1 sm:flex-initial h-9 px-3 text-xs font-semibold inline-flex items-center justify-center gap-1 disabled:opacity-40 whitespace-nowrap"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            Queue
                          </button>
                        )}
                      </div>
                    </div>

                    {(mediaInputError || searchError) && (
                      <p className="text-xs font-medium text-[var(--sr-danger)]">
                        {mediaInputError || searchError}
                      </p>
                    )}
                  </form>

                  {/* Host-Only Inline Search Results Tray */}
                  {isHost && mediaInputMode === 'search' && (hasSearched || searchResults.length > 0) && (
                    <div
                      className="sr-panel overflow-hidden"
                      style={{ borderColor: 'var(--sr-border-strong)' }}
                    >
                      <div
                        className="px-3.5 py-2 border-b sr-divider flex items-center justify-between gap-2 text-xs"
                        style={{ backgroundColor: 'var(--sr-surface-2)' }}
                      >
                        <span className="font-semibold text-[var(--sr-text)]">
                          {searchLoading
                            ? 'Searching YouTube...'
                            : `${searchResults.length} results`}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setSearchResults([]);
                            setHasSearched(false);
                            setSearchError(null);
                          }}
                          className="text-[var(--sr-text-muted)] hover:text-[var(--sr-text)] inline-flex items-center gap-1 text-[11px]"
                        >
                          <X className="w-3.5 h-3.5" />
                          Close
                        </button>
                      </div>

                      {searchLoading ? (
                        <div className="px-4 py-8 flex items-center justify-center gap-2 text-xs text-[var(--sr-text-secondary)]">
                          <RefreshCw className="w-4 h-4 animate-spin text-[var(--brand-accent)]" />
                          Finding matching {sourceSelector === 'youtube_music' ? 'songs' : 'videos'}...
                        </div>
                      ) : searchResults.length === 0 ? (
                        <div className="px-4 py-6 text-center text-xs text-[var(--sr-text-muted)]">
                          No results found. Try different keywords or switch to Link mode.
                        </div>
                      ) : (
                        <ul className="max-h-72 overflow-y-auto divide-y sr-divider">
                          {searchResults.map((item) => (
                            <li
                              key={item.videoId}
                              className="px-3 py-2.5 flex items-center justify-between gap-3 hover:bg-[var(--sr-surface-2)]/60 transition-colors"
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <div
                                  className="relative w-16 aspect-video overflow-hidden shrink-0"
                                  style={{
                                    borderRadius: 'calc(var(--sr-radius-control) - 5px)',
                                    backgroundColor: 'var(--sr-surface-2)',
                                    border: '1px solid var(--sr-border)',
                                  }}
                                >
                                  <img
                                    src={item.thumbnailUrl}
                                    alt=""
                                    referrerPolicy="no-referrer"
                                    className="w-full h-full object-cover"
                                  />
                                  {item.durationText && (
                                    <span className="absolute bottom-0.5 right-0.5 px-1 py-0.2 rounded bg-black/80 text-[10px] font-mono text-white leading-tight">
                                      {item.durationText}
                                    </span>
                                  )}
                                </div>
                                <div className="min-w-0">
                                  <p className="text-xs font-semibold text-[var(--sr-text)] line-clamp-1">
                                    {item.title}
                                  </p>
                                  <p className="text-[11px] text-[var(--sr-text-muted)] truncate mt-0.5">
                                    {item.author}
                                    {item.viewsText ? ` · ${item.viewsText}` : ''}
                                  </p>
                                </div>
                              </div>

                              <div className="flex items-center gap-1.5 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => handlePickSearchResult(item, 'play')}
                                  className="sr-btn-primary h-7 px-2.5 text-[11px] font-semibold inline-flex items-center gap-1 whitespace-nowrap"
                                >
                                  <Play className="w-3 h-3 fill-white" />
                                  Play
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handlePickSearchResult(item, 'queue')}
                                  className="sr-btn-secondary h-7 px-2.5 text-[11px] font-semibold inline-flex items-center gap-1 whitespace-nowrap"
                                >
                                  <Plus className="w-3 h-3" />
                                  Queue
                                </button>
                              </div>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* RIGHT SPLIT COLUMN (DESKTOP): Dedicated Tall Music Lyrics Canvas */}
            {isSplitLyricsActive && (
              <div
                className={`hidden lg:block min-w-0 ${
                  focusMode ? 'lg:col-span-5' : 'lg:col-span-5 xl:col-span-5'
                }`}
              >
                <LyricsPanel
                  lyrics={lyrics}
                  loading={lyricsLoading}
                  error={lyricsError}
                  activeLineIndex={activeLineIndex}
                  activeWordIndex={activeWordIndex}
                  offsetMs={preferences.lyricsOffsetMs}
                  fontSize={preferences.lyricsFontSize}
                  autoScroll={preferences.lyricsAutoScroll}
                  videoId={room.playback.videoId}
                  trackTitle={room.playback.title}
                  artistName={room.playback.author}
                  liveTime={liveTime}
                  duration={totalDuration}
                  isHost={isHost}
                  lyricsEnabledInRoom={room.settings.lyricsEnabled}
                  variant="stage"
                  onChangeOffset={(nextOffset) =>
                    onUpdatePreferences({ ...preferences, lyricsOffsetMs: nextOffset })
                  }
                  onChangeFontSize={(lyricsFontSize) =>
                    onUpdatePreferences({ ...preferences, lyricsFontSize })
                  }
                  onToggleAutoScroll={(lyricsAutoScroll) =>
                    onUpdatePreferences({ ...preferences, lyricsAutoScroll })
                  }
                  onManualSearch={(track, artist) => void refetchLyrics(track, artist)}
                  onSeekToLine={isHost ? hostSeekEveryone : undefined}
                  onHide={() => setShowLyricsPanel(false)}
                />
              </div>
            )}
          </div>

          {/* MOBILE & TABLET COMPACT TABBED WORKSPACE WHEN ROOM IS EMPTY (< lg) */}
          {!hasMedia && (
            <div className="lg:hidden sr-panel overflow-hidden flex flex-col h-[380px]">
              <div
                className="flex items-center border-b sr-divider overflow-x-auto shrink-0"
                style={{ backgroundColor: 'var(--sr-surface-2)' }}
              >
                {(
                  [
                    { id: 'lyrics', label: 'Lyrics', icon: Music2, count: 0 },
                    {
                      id: 'chat',
                      label: 'Chat',
                      icon: MessageSquare,
                      count: totalChatItemsCount,
                    },
                    { id: 'queue', label: 'Queue', icon: ListMusic, count: room.playback.playlist.length },
                    { id: 'people', label: 'People', icon: Users, count: onlineParticipants.length },
                  ] as const
                ).map((tab) => {
                  const TabIcon = tab.icon;
                  const active = mobileTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setMobileTab(tab.id)}
                      className="flex-1 min-w-[78px] h-11 px-2 text-xs font-semibold inline-flex items-center justify-center gap-1.5 border-b-2 transition-colors whitespace-nowrap"
                      style={{
                        borderColor: active ? 'var(--brand-accent)' : 'transparent',
                        color: active ? 'var(--sr-text)' : 'var(--sr-text-secondary)',
                        backgroundColor: active ? 'var(--sr-surface)' : 'transparent',
                      }}
                    >
                      <TabIcon
                        className="w-3.5 h-3.5 shrink-0"
                        style={{ color: active ? 'var(--brand-accent)' : undefined }}
                      />
                      <span>{tab.label}</span>
                      {tab.count > 0 && (
                        <span className="font-mono text-[10px] text-[var(--sr-text-muted)] tabular-nums">
                          {tab.count}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              <div className="flex-1 min-h-0 overflow-hidden">
                {mobileTab === 'lyrics' && (
                  <LyricsPanel
                    lyrics={lyrics}
                    loading={lyricsLoading}
                    error={lyricsError}
                    activeLineIndex={activeLineIndex}
                    activeWordIndex={activeWordIndex}
                    offsetMs={preferences.lyricsOffsetMs}
                    fontSize={preferences.lyricsFontSize}
                    autoScroll={preferences.lyricsAutoScroll}
                    videoId={room.playback.videoId}
                    trackTitle={room.playback.title}
                    artistName={room.playback.author}
                    liveTime={liveTime}
                    duration={totalDuration}
                    isHost={isHost}
                    lyricsEnabledInRoom={room.settings.lyricsEnabled}
                    variant="embedded"
                    onChangeOffset={(nextOffset) =>
                      onUpdatePreferences({ ...preferences, lyricsOffsetMs: nextOffset })
                    }
                    onChangeFontSize={(lyricsFontSize) =>
                      onUpdatePreferences({ ...preferences, lyricsFontSize })
                    }
                    onToggleAutoScroll={(lyricsAutoScroll) =>
                      onUpdatePreferences({ ...preferences, lyricsAutoScroll })
                    }
                    onManualSearch={(track, artist) => void refetchLyrics(track, artist)}
                    onSeekToLine={isHost ? hostSeekEveryone : undefined}
                    onToggleFullscreen={() => setFullscreenLyrics(true)}
                  />
                )}
                {mobileTab === 'chat' && (
                  <ChatPanel
                    messages={room.messages}
                    comments={room.comments}
                    polls={roomPolls}
                    mediaSource={activeMediaSource}
                    currentMediaId={activeMediaIdForChat}
                    liveTime={liveTime}
                    selfParticipantId={selfParticipantId}
                    hostParticipantId={room.hostParticipantId}
                    isHost={isHost}
                    isMuted={Boolean(selfParticipant?.isMuted)}
                    allowChat={room.settings.allowChat}
                    allowParticipantRequests={room.settings.allowParticipantRequests}
                    onSendMessage={sendChatMessage}
                    onAddComment={addVideoComment}
                    onCreatePoll={createPoll}
                    onVotePoll={votePoll}
                    onClosePoll={closePoll}
                    onJumpLocal={jumpLocallyToTimestamp}
                    onHostSeekEveryone={hostSeekEveryone}
                    onRequestHostSeek={(ts, note) =>
                      sendHostRequest({ requestType: 'seek', timestamp: ts, note })
                    }
                    onClearChat={clearChat}
                  />
                )}
                {mobileTab === 'queue' && (
                  <PlaylistQueuePanel
                    playlist={room.playback.playlist}
                    playlistIndex={room.playback.playlistIndex}
                    currentVideoId={room.playback.videoId}
                    currentPlaylistId={room.playback.playlistId}
                    isHost={isHost}
                    canEditQueue={canEditQueue}
                    mediaSource={activeMediaSource}
                    onSelectIndex={handlePlayQueueIndex}
                    onRemoveItem={handleRemoveQueueItem}
                    onPlayPrev={handlePlayPrev}
                    onPlayNext={handlePlayNext}
                    onFocusAddUrl={() => mediaInputRef.current?.focus()}
                  />
                )}
                {mobileTab === 'people' && (
                  <ParticipantsPanel
                    participants={room.participants}
                    selfParticipantId={selfParticipantId}
                    isHost={isHost}
                    hostRequests={hostRequests}
                    onTransferHost={transferHost}
                    onToggleQueueAccess={setParticipantQueueAccess}
                    onToggleMute={muteParticipant}
                    onKick={kickParticipant}
                    onApproveSeekRequest={handleApproveRequest}
                    onDismissRequest={dismissHostRequest}
                  />
                )}
              </div>
            </div>
          )}
        </main>

        {/* COLLAPSIBLE UNIFIED RIGHT SIDEBAR (Desktop: Chat + Timestamps / Queue / People) */}
        {!focusMode && (
          <aside
            className="hidden lg:flex flex-col w-[348px] xl:w-[376px] shrink-0 border-l sr-divider h-[calc(100vh-52px)] sticky top-[52px]"
            style={{
              backgroundColor: 'var(--sr-surface)',
              backdropFilter: 'var(--sr-backdrop)',
              WebkitBackdropFilter: 'var(--sr-backdrop)',
            }}
          >
            <div
              className="grid grid-cols-3 border-b sr-divider shrink-0"
              style={{ backgroundColor: 'var(--sr-surface-2)' }}
            >
              {(
                [
                  {
                    id: 'chat',
                    label: 'Chat',
                    icon: MessageSquare,
                    count: totalChatItemsCount > 0 ? totalChatItemsCount : null,
                  },
                  {
                    id: 'queue',
                    label: 'Queue',
                    icon: ListMusic,
                    count: room.playback.playlist.length > 0 ? room.playback.playlist.length : null,
                  },
                  {
                    id: 'people',
                    label: 'People',
                    icon: Users,
                    count: onlineParticipants.length,
                    alert: isHost && hostRequests.length > 0,
                  },
                ] as const
              ).map((tab) => {
                const Icon = tab.icon;
                const active = sideTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setSideTab(tab.id)}
                    className="h-11 px-2 text-xs font-semibold inline-flex items-center justify-center gap-1.5 border-b-2 transition-colors whitespace-nowrap"
                    style={{
                      borderColor: active ? 'var(--brand-accent)' : 'transparent',
                      color: active ? 'var(--sr-text)' : 'var(--sr-text-secondary)',
                      backgroundColor: active ? 'var(--sr-surface)' : 'transparent',
                    }}
                  >
                    <Icon
                      className="w-3.5 h-3.5 shrink-0"
                      style={{ color: active ? 'var(--brand-accent)' : undefined }}
                    />
                    <span>{tab.label}</span>
                    {tab.count !== null && (
                      <span className="font-mono text-[10px] text-[var(--sr-text-muted)] tabular-nums">
                        {tab.count}
                      </span>
                    )}
                    {'alert' in tab && tab.alert && (
                      <span
                        className="w-1.5 h-1.5 rounded-full shrink-0"
                        style={{ backgroundColor: 'var(--brand-accent)' }}
                        aria-label={`${hostRequests.length} pending requests`}
                      />
                    )}
                  </button>
                );
              })}
            </div>

            <div className="flex-1 min-h-0 overflow-hidden">
              {sideTab === 'chat' && (
                <ChatPanel
                  messages={room.messages}
                  comments={room.comments}
                  polls={roomPolls}
                  mediaSource={activeMediaSource}
                  currentMediaId={activeMediaIdForChat}
                  liveTime={liveTime}
                  selfParticipantId={selfParticipantId}
                  hostParticipantId={room.hostParticipantId}
                  isHost={isHost}
                  isMuted={Boolean(selfParticipant?.isMuted)}
                  allowChat={room.settings.allowChat}
                  allowParticipantRequests={room.settings.allowParticipantRequests}
                  onSendMessage={sendChatMessage}
                  onAddComment={addVideoComment}
                  onCreatePoll={createPoll}
                  onVotePoll={votePoll}
                  onClosePoll={closePoll}
                  onJumpLocal={jumpLocallyToTimestamp}
                  onHostSeekEveryone={hostSeekEveryone}
                  onRequestHostSeek={(ts, note) =>
                    sendHostRequest({ requestType: 'seek', timestamp: ts, note })
                  }
                  onClearChat={clearChat}
                />
              )}

              {sideTab === 'queue' && (
                <PlaylistQueuePanel
                  playlist={room.playback.playlist}
                  playlistIndex={room.playback.playlistIndex}
                  currentVideoId={room.playback.videoId}
                  currentPlaylistId={room.playback.playlistId}
                  isHost={isHost}
                  canEditQueue={canEditQueue}
                  mediaSource={activeMediaSource}
                  onSelectIndex={handlePlayQueueIndex}
                  onRemoveItem={handleRemoveQueueItem}
                  onPlayPrev={handlePlayPrev}
                  onPlayNext={handlePlayNext}
                  onFocusAddUrl={() => mediaInputRef.current?.focus()}
                />
              )}

              {sideTab === 'people' && (
                <ParticipantsPanel
                  participants={room.participants}
                  selfParticipantId={selfParticipantId}
                  isHost={isHost}
                  hostRequests={hostRequests}
                  onTransferHost={transferHost}
                  onToggleQueueAccess={setParticipantQueueAccess}
                  onToggleMute={muteParticipant}
                  onKick={kickParticipant}
                  onApproveSeekRequest={handleApproveRequest}
                  onDismissRequest={dismissHostRequest}
                />
              )}
            </div>
          </aside>
        )}
      </div>

      {/* Full-Screen Lyrics Sheet (Mobile & Tablet) */}
      {fullscreenLyrics && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Full screen lyrics"
          className="fixed inset-0 z-50 flex flex-col sr-page pb-[env(safe-area-inset-bottom)]"
        >
          <LyricsPanel
            lyrics={lyrics}
            loading={lyricsLoading}
            error={lyricsError}
            activeLineIndex={activeLineIndex}
            activeWordIndex={activeWordIndex}
            offsetMs={preferences.lyricsOffsetMs}
            fontSize={preferences.lyricsFontSize}
            autoScroll={preferences.lyricsAutoScroll}
            videoId={room.playback.videoId}
            trackTitle={room.playback.title}
            artistName={room.playback.author}
            liveTime={liveTime}
            duration={totalDuration}
            isHost={isHost}
            lyricsEnabledInRoom={room.settings.lyricsEnabled}
            variant="fullscreen"
            onChangeOffset={(nextOffset) =>
              onUpdatePreferences({ ...preferences, lyricsOffsetMs: nextOffset })
            }
            onChangeFontSize={(lyricsFontSize) =>
              onUpdatePreferences({ ...preferences, lyricsFontSize })
            }
            onToggleAutoScroll={(lyricsAutoScroll) =>
              onUpdatePreferences({ ...preferences, lyricsAutoScroll })
            }
            onManualSearch={(track, artist) => void refetchLyrics(track, artist)}
            onSeekToLine={isHost ? hostSeekEveryone : undefined}
            onToggleFullscreen={() => setFullscreenLyrics(false)}
            onHide={() => setFullscreenLyrics(false)}
          />
        </div>
      )}

      {/* Room Settings Modal */}
      <RoomSettingsModal
        open={showRoomSettings}
        roomName={room.roomName}
        roomCode={room.roomCode}
        settings={room.settings}
        isHost={isHost}
        onClose={() => setShowRoomSettings(false)}
        onSave={updateRoomSettings}
        onCloseRoom={() => {
          setShowRoomSettings(false);
          closeRoom();
        }}
      />
    </div>
  );
}
