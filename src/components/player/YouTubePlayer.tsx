import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Music2, PlayCircle, RefreshCw } from 'lucide-react';
import {
  describeYouTubeError,
  loadYouTubeIframeAPI,
  type YTPlayerInstance,
} from '../../services/youtube.ts';
import type { MediaSource } from '../../types/syncroom.ts';
import type { LiveAmbientColors } from '../../hooks/useDynamicVideoColors.ts';

interface YouTubePlayerProps {
  playerRef: React.MutableRefObject<YTPlayerInstance | null>;
  hasMedia: boolean;
  videoId?: string | null;
  isPlaying?: boolean;
  ambientLighting?: boolean;
  liveAmbientColors?: LiveAmbientColors | null;
  mediaSource: MediaSource;
  isHost: boolean;
  initialCaptionLoadPolicy?: 0 | 1;
  initialCaptionLangPref?: string | null;
  onReady: () => void;
  onStateChange: (stateCode: number) => void;
  onPlaybackRateChange: (rate: number) => void;
  onApiChange?: () => void;
  onQuickLoadSample?: (url: string, source: MediaSource) => void;
}

export function YouTubePlayer({
  playerRef,
  hasMedia,
  videoId = null,
  isPlaying = false,
  ambientLighting = true,
  liveAmbientColors = null,
  mediaSource,
  isHost,
  initialCaptionLoadPolicy = 0,
  initialCaptionLangPref = null,
  onReady,
  onStateChange,
  onPlaybackRateChange,
  onApiChange,
  onQuickLoadSample,
}: YouTubePlayerProps) {
  const hostElementRef = useRef<HTMLDivElement | null>(null);
  const [apiLoading, setApiLoading] = useState(true);
  const [apiError, setApiError] = useState<string | null>(null);
  const [playerError, setPlayerError] = useState<{ code: number; title: string; detail: string } | null>(null);

  const onReadyRef = useRef(onReady);
  onReadyRef.current = onReady;
  const onStateChangeRef = useRef(onStateChange);
  onStateChangeRef.current = onStateChange;
  const onPlaybackRateChangeRef = useRef(onPlaybackRateChange);
  onPlaybackRateChangeRef.current = onPlaybackRateChange;
  const onApiChangeRef = useRef(onApiChange);
  onApiChangeRef.current = onApiChange;
  const initialCaptionPolicyRef = useRef(initialCaptionLoadPolicy);
  const initialCaptionLangRef = useRef(initialCaptionLangPref);

  useEffect(() => {
    let mounted = true;
    let instance: YTPlayerInstance | null = null;

    const init = async () => {
      try {
        setApiLoading(true);
        setApiError(null);
        const YT = await loadYouTubeIframeAPI();
        if (!mounted || !hostElementRef.current) return;

        hostElementRef.current.innerHTML = '';
        const mountNode = document.createElement('div');
        mountNode.style.width = '100%';
        mountNode.style.height = '100%';
        hostElementRef.current.appendChild(mountNode);

        const playerVars: Record<string, string | number> = {
          controls: 1,
          enablejsapi: 1,
          modestbranding: 1,
          playsinline: 1,
          rel: 0,
          origin: window.location.origin,
        };
        if (initialCaptionPolicyRef.current === 1) {
          playerVars.cc_load_policy = 1;
        }
        if (initialCaptionLangRef.current) {
          playerVars.cc_lang_pref = initialCaptionLangRef.current;
        }

        instance = new YT.Player(mountNode, {
          width: '100%',
          height: '100%',
          playerVars,
          events: {
            onReady: (ev) => {
              if (!mounted) return;
              playerRef.current = ev.target;
              setApiLoading(false);
              onReadyRef.current();
            },
            onStateChange: (ev) => {
              if (!mounted) return;
              if (ev.data === 1 || ev.data === 2 || ev.data === 3) {
                setPlayerError(null);
              }
              onStateChangeRef.current(ev.data);
            },
            onPlaybackRateChange: (ev) => {
              if (!mounted) return;
              onPlaybackRateChangeRef.current(ev.data);
            },
            onApiChange: () => {
              if (!mounted) return;
              onApiChangeRef.current?.();
            },
            onError: (ev) => {
              if (!mounted) return;
              const info = describeYouTubeError(ev.data);
              setPlayerError({ code: ev.data, ...info });
            },
          },
        });
      } catch (err) {
        if (!mounted) return;
        setApiLoading(false);
        setApiError(err instanceof Error ? err.message : 'Unable to initialize YouTube Player.');
      }
    };

    void init();

    return () => {
      mounted = false;
      if (instance) {
        try {
          instance.destroy();
        } catch {
          // ignore cleanup errors
        }
      }
      playerRef.current = null;
    };
  }, [playerRef]);

  const showAmbient = Boolean(ambientLighting && hasMedia && videoId && !apiError);
  const hasLiveZones = Boolean(liveAmbientColors?.active);

  const nearGradient = [
    'radial-gradient(60% 56% at 14% 16%, var(--sr-amb-tl) 0%, transparent 72%)',
    'radial-gradient(60% 56% at 86% 18%, var(--sr-amb-tr) 0%, transparent 72%)',
    'radial-gradient(62% 58% at 18% 86%, var(--sr-amb-bl) 0%, transparent 74%)',
    'radial-gradient(62% 58% at 84% 84%, var(--sr-amb-br) 0%, transparent 74%)',
    'radial-gradient(72% 72% at 50% 50%, var(--sr-amb-core) 0%, transparent 76%)',
  ].join(', ');

  const farDistanceGradient = [
    'radial-gradient(56% 52% at 20% 24%, var(--sr-amb-tl) 0%, transparent 74%)',
    'radial-gradient(56% 52% at 80% 26%, var(--sr-amb-tr) 0%, transparent 74%)',
    'radial-gradient(60% 54% at 26% 78%, var(--sr-amb-bl) 0%, transparent 76%)',
    'radial-gradient(60% 54% at 76% 76%, var(--sr-amb-br) 0%, transparent 76%)',
    'radial-gradient(70% 66% at 50% 52%, var(--sr-amb-far) 0%, transparent 78%)',
  ].join(', ');

  return (
    <div className="relative isolate w-full">
      {/* Wide-Distance Video-Reactive Ambient Lighting (soft far throw onto surrounding UI, GPU-interpolated live scenes) */}
      {showAmbient && hasLiveZones && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 -z-10 select-none overflow-visible"
        >
          {/* Far-reach optical glow: softly reaches distant controls, lyrics, header & sidebar without harsh brightness */}
          <div
            className={`sr-ambient-layer absolute -inset-x-20 -inset-y-24 sm:-inset-x-36 sm:-inset-y-36 lg:-inset-x-48 lg:-inset-y-44 ${
              isPlaying ? 'sr-ambient-halo' : ''
            }`}
            style={{
              backgroundImage: farDistanceGradient,
              filter: 'blur(110px) saturate(1.12)',
              opacity: isPlaying ? 0.56 : 0.30,
              borderRadius: '44px',
            }}
          />

          {/* Near directional edge halo: smooth 4-corner light spill right around the video frame */}
          <div
            className="sr-ambient-layer absolute -inset-8 sm:-inset-14 lg:-inset-18"
            style={{
              backgroundImage: nearGradient,
              filter: 'blur(58px) saturate(1.18)',
              opacity: isPlaying ? 0.66 : 0.36,
              borderRadius: 'calc(var(--sr-radius-player) + 24px)',
            }}
          />
        </div>
      )}

      <div
        className="relative z-10 w-full aspect-video overflow-hidden bg-[#050608]"
        style={{
          borderRadius: 'var(--sr-radius-player)',
          border: 'var(--sr-border-width) var(--sr-border-style) var(--sr-border)',
          boxShadow: 'var(--sr-shadow-card)',
        }}
      >
        {/* Official YouTube IFrame container — always unobstructed when media is loaded */}
        <div
          ref={hostElementRef}
          className={`w-full h-full ${hasMedia && !apiError ? 'opacity-100' : 'opacity-0 pointer-events-none'}`}
        />

        {/* Empty Room Stage */}
        {!hasMedia && !apiError && (
        <div
          className="sr-dot-accent absolute inset-0 flex flex-col items-center justify-center p-6 text-center"
          style={{ backgroundColor: 'var(--sr-surface)' }}
        >
          <div
            className="w-12 h-12 flex items-center justify-center mb-4"
            style={{
              borderRadius: 'var(--sr-radius-control)',
              backgroundColor: 'var(--brand-accent-soft)',
              border: '1px solid var(--brand-accent-border)',
            }}
          >
            {mediaSource === 'youtube_music' ? (
              <Music2 className="w-5 h-5 text-[var(--brand-accent)]" />
            ) : (
              <PlayCircle className="w-5 h-5 text-[var(--brand-accent)]" />
            )}
          </div>
          <h3 className="text-base sm:text-lg font-display font-bold text-[var(--sr-text)]">
            {isHost ? 'Load a YouTube video or playlist to begin' : 'Waiting for the host to load media'}
          </h3>
          <p className="text-sm text-[var(--sr-text-secondary)] max-w-md mt-1.5 leading-relaxed">
            {isHost
              ? 'Paste any official YouTube or YouTube Music link in the media bar below. Everyone in this room synchronizes automatically.'
              : 'Once the host loads a video or track, the official YouTube player will synchronize here automatically.'}
          </p>
          {isHost && onQuickLoadSample && (
            <div className="flex flex-wrap items-center justify-center gap-2 mt-5">
              <button
                type="button"
                onClick={() =>
                  onQuickLoadSample('https://www.youtube.com/watch?v=jfKfPfyJRdk', 'youtube_music')
                }
                className="sr-btn-secondary px-4 py-2 text-xs font-semibold whitespace-nowrap shrink-0"
              >
                Try Lofi Radio (Music Mode)
              </button>
              <button
                type="button"
                onClick={() =>
                  onQuickLoadSample('https://www.youtube.com/watch?v=aqz-KE-bpKQ', 'youtube')
                }
                className="sr-btn-secondary px-4 py-2 text-xs font-semibold whitespace-nowrap shrink-0"
              >
                Try Big Buck Bunny 4K
              </button>
            </div>
          )}
        </div>
      )}

      {/* API Loading State */}
      {apiLoading && hasMedia && !apiError && (
        <div
          className="absolute inset-0 flex flex-col items-center justify-center"
          style={{ backgroundColor: 'var(--sr-surface)' }}
        >
          <RefreshCw className="w-5 h-5 text-[var(--brand-accent)] animate-spin mb-2" />
          <span className="text-xs text-[var(--sr-text-secondary)]">
            Connecting official YouTube player...
          </span>
        </div>
      )}

      {/* Player API Initialization Failure */}
      {apiError && (
        <div
          className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center"
          style={{ backgroundColor: 'var(--sr-surface)' }}
        >
          <AlertTriangle className="w-7 h-7 text-[var(--sr-warning)] mb-3" />
          <h4 className="text-sm font-semibold text-[var(--sr-text)]">
            YouTube Player API Unavailable
          </h4>
          <p className="text-xs text-[var(--sr-text-secondary)] max-w-md mt-1">{apiError}</p>
        </div>
      )}

      {/* Non-blocking error notice bar when YouTube reports code 100/101/150/etc. */}
      {playerError && hasMedia && (
        <div
          className="sr-dialog absolute top-3 inset-x-3 z-20 px-4 py-3 flex items-start justify-between gap-3"
          style={{ borderColor: 'var(--sr-warning)' }}
        >
          <div className="flex items-start gap-2.5 min-w-0">
            <AlertTriangle className="w-4 h-4 text-[var(--sr-warning)] shrink-0 mt-0.5" />
            <div className="min-w-0">
              <p className="text-xs font-semibold text-[var(--sr-text)]">{playerError.title}</p>
              <p className="text-xs text-[var(--sr-text-secondary)] mt-0.5 leading-relaxed">
                {playerError.detail}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setPlayerError(null)}
            className="text-xs font-semibold text-[var(--sr-text-secondary)] hover:text-[var(--sr-text)] shrink-0 px-2 py-1"
          >
            Dismiss
          </button>
        </div>
      )}
      </div>
    </div>
  );
}
