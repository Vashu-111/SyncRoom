import {
  memo,
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import {
  ArrowDown,
  EyeOff,
  Lock,
  Maximize2,
  Minimize2,
  Minus,
  Music2,
  Plus,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Unlock,
  X,
} from 'lucide-react';
import { formatTimestamp } from '../../utils/urlParser.ts';
import type { LyricsFontSize, LyricsLine, LyricsPayload } from '../../types/syncroom.ts';

interface LyricsPanelProps {
  lyrics: LyricsPayload | null;
  loading: boolean;
  error: string | null;
  activeLineIndex: number;
  activeWordIndex: number;
  offsetMs: number;
  fontSize: LyricsFontSize;
  autoScroll: boolean;
  videoId: string | null;
  trackTitle: string | null;
  artistName: string | null;
  liveTime: number;
  duration: number;
  isHost: boolean;
  lyricsEnabledInRoom: boolean;
  variant?: 'stage' | 'embedded' | 'fullscreen';
  onChangeOffset: (nextOffsetMs: number) => void;
  onChangeFontSize: (size: LyricsFontSize) => void;
  onToggleAutoScroll: (enabled: boolean) => void;
  onManualSearch: (track: string, artist: string) => void;
  onSeekToLine?: (timestampSec: number) => void;
  onToggleFullscreen?: () => void;
  onHide?: () => void;
}

const SECTION_HEADING_REGEX = /^\[(?:verse|chorus|bridge|intro|outro|pre-chorus|post-chorus|hook|refrain|interlude|instrumental|solo)[^\]]*\]$/i;

const FONT_SIZE_STYLES: Record<
  LyricsFontSize,
  { active: string; nearby: string; distant: string }
> = {
  sm: {
    active: 'text-base sm:text-lg',
    nearby: 'text-sm',
    distant: 'text-sm',
  },
  md: {
    active: 'text-lg sm:text-[1.35rem]',
    nearby: 'text-[15px] sm:text-base',
    distant: 'text-sm sm:text-[15px]',
  },
  lg: {
    active: 'text-xl sm:text-2xl',
    nearby: 'text-base sm:text-lg',
    distant: 'text-[15px] sm:text-base',
  },
};

interface LyricLineRowProps {
  line: LyricsLine;
  lineIndex: number;
  isActive: boolean;
  isPast: boolean;
  isNext: boolean;
  activeWordIndex: number;
  fontSize: LyricsFontSize;
  canSeek: boolean;
  onSeek?: (timestampSec: number) => void;
  setRowRef: (index: number, el: HTMLDivElement | null) => void;
}

/**
 * Memoized lyric row: inactive rows never re-render when playback time ticks or words advance.
 */
const LyricLineRow = memo(function LyricLineRow({
  line,
  lineIndex,
  isActive,
  isPast,
  isNext,
  activeWordIndex,
  fontSize,
  canSeek,
  onSeek,
  setRowRef,
}: LyricLineRowProps) {
  const isSectionHeading = SECTION_HEADING_REGEX.test(line.text.trim());
  const scale = FONT_SIZE_STYLES[fontSize];

  const handleRef = useCallback(
    (node: HTMLDivElement | null) => {
      setRowRef(lineIndex, node);
    },
    [lineIndex, setRowRef],
  );

  if (isSectionHeading) {
    return (
      <div
        ref={handleRef}
        className="pt-3 pb-0.5 text-xs font-mono font-semibold tracking-wide text-[var(--sr-text-muted)] select-none"
      >
        {line.text.replace(/^\[|\]$/g, '')}
      </div>
    );
  }

  const showWordHighlight = isActive && line.words.length > 0;

  return (
    <div
      ref={handleRef}
      onClick={canSeek && onSeek ? () => onSeek(line.time) : undefined}
      role={canSeek && onSeek ? 'button' : undefined}
      tabIndex={canSeek && onSeek ? 0 : undefined}
      onKeyDown={
        canSeek && onSeek
          ? (e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onSeek(line.time);
              }
            }
          : undefined
      }
      className={`rounded-lg px-2 py-1 -mx-2 transition-[opacity,transform,color] duration-200 ease-out leading-[1.45] ${
        isActive
          ? `${scale.active} font-display font-bold`
          : isNext
            ? `${scale.nearby} font-medium`
            : `${scale.distant} font-normal`
      } ${canSeek && onSeek ? 'cursor-pointer hover:bg-[var(--sr-surface-2)]' : ''}`}
      style={{
        color: isActive
          ? 'var(--sr-text)'
          : isNext
            ? 'var(--sr-text-secondary)'
            : 'var(--sr-text-secondary)',
        opacity: isActive ? 1 : isNext ? 0.78 : isPast ? 0.52 : 0.62,
        transform: isActive ? 'translateX(2px)' : 'translateX(0)',
      }}
    >
      {showWordHighlight ? (
        <span className="inline-flex flex-wrap gap-x-[0.3em] gap-y-0.5">
          {line.words.map((word, wIdx) => {
            const isCurrentWord = wIdx === activeWordIndex;
            const isSpoken = wIdx < activeWordIndex;
            return (
              <span
                key={`${wIdx}-${word.startTime}`}
                className="transition-colors duration-100"
                style={{
                  color: isCurrentWord
                    ? 'var(--brand-accent)'
                    : isSpoken
                      ? 'var(--sr-text)'
                      : 'var(--sr-text-muted)',
                }}
              >
                {word.text}
              </span>
            );
          })}
        </span>
      ) : (
        <span className="inline-flex items-baseline gap-2">
          {isActive && (
            <span
              aria-hidden="true"
              className="inline-block w-1.5 h-1.5 rounded-full shrink-0 -translate-y-[2px]"
              style={{ backgroundColor: 'var(--brand-accent)' }}
            />
          )}
          <span>{line.text}</span>
        </span>
      )}
    </div>
  );
});

export function LyricsPanel({
  lyrics,
  loading,
  error,
  activeLineIndex,
  activeWordIndex,
  offsetMs,
  fontSize,
  autoScroll,
  videoId,
  trackTitle,
  artistName,
  liveTime,
  duration,
  isHost,
  lyricsEnabledInRoom,
  variant = 'stage',
  onChangeOffset,
  onChangeFontSize,
  onToggleAutoScroll,
  onManualSearch,
  onSeekToLine,
  onToggleFullscreen,
  onHide,
}: LyricsPanelProps) {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [showSearch, setShowSearch] = useState(false);
  const [queryTrack, setQueryTrack] = useState(trackTitle ?? '');
  const [queryArtist, setQueryArtist] = useState(artistName ?? '');
  const [thumbFallback, setThumbFallback] = useState(false);
  const [vinylFailed, setVinylFailed] = useState(false);
  const [userScrolledAway, setUserScrolledAway] = useState(false);

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const rowRefsMap = useRef<Map<number, HTMLDivElement>>(new Map());
  const programmaticScrollTimerRef = useRef<number | null>(null);
  const isProgrammaticScrollRef = useRef<boolean>(false);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const lastScrolledLineRef = useRef<number>(-1);

  const setRowRef = useCallback((index: number, el: HTMLDivElement | null) => {
    if (el) {
      rowRefsMap.current.set(index, el);
    } else {
      rowRefsMap.current.delete(index);
    }
  }, []);

  useEffect(() => {
    setQueryTrack(trackTitle ?? '');
    setQueryArtist(artistName ?? '');
    setUserScrolledAway(false);
    lastScrolledLineRef.current = -1;
  }, [trackTitle, artistName, videoId]);

  useEffect(() => {
    setThumbFallback(false);
  }, [videoId]);

  // Close settings popover on outside click or Escape
  useEffect(() => {
    if (!settingsOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        setSettingsOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSettingsOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [settingsOpen]);

  const scrollToLine = useCallback((lineIdx: number, instant = false) => {
    const container = scrollContainerRef.current;
    const rowEl = rowRefsMap.current.get(lineIdx);
    if (!container || !rowEl) return;

    const containerRect = container.getBoundingClientRect();
    const rowRect = rowEl.getBoundingClientRect();
    const currentScrollTop = container.scrollTop;
    const rowOffsetInContainer = rowRect.top - containerRect.top + currentScrollTop;

    // Place active line slightly above center (~38% down) so upcoming lines stay comfortably visible
    const targetTop = Math.max(
      0,
      rowOffsetInContainer - container.clientHeight * 0.38 + rowEl.clientHeight * 0.5,
    );

    // Avoid tiny unnecessary micro-scrolls (< 6px delta)
    if (!instant && Math.abs(targetTop - currentScrollTop) < 6) {
      return;
    }

    isProgrammaticScrollRef.current = true;
    if (programmaticScrollTimerRef.current !== null) {
      window.clearTimeout(programmaticScrollTimerRef.current);
    }

    const prefersReduced =
      document.documentElement.getAttribute('data-reduced-motion') === 'true' ||
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    container.scrollTo({
      top: targetTop,
      behavior: instant || prefersReduced ? 'auto' : 'smooth',
    });

    programmaticScrollTimerRef.current = window.setTimeout(() => {
      isProgrammaticScrollRef.current = false;
    }, 450);
  }, []);

  // Container-scoped intelligent auto-scroll: only triggers when activeLineIndex genuinely changes
  useEffect(() => {
    if (!autoScroll || userScrolledAway || activeLineIndex < 0) return;
    if (lastScrolledLineRef.current === activeLineIndex) return;
    lastScrolledLineRef.current = activeLineIndex;
    scrollToLine(activeLineIndex);
  }, [activeLineIndex, autoScroll, userScrolledAway, scrollToLine]);

  useEffect(() => {
    return () => {
      if (programmaticScrollTimerRef.current !== null) {
        window.clearTimeout(programmaticScrollTimerRef.current);
      }
    };
  }, []);

  const handleManualScrollIntent = () => {
    if (!autoScroll || activeLineIndex < 0) return;
    if (!isProgrammaticScrollRef.current) {
      setUserScrolledAway(true);
    }
  };

  const handleReturnToCurrent = () => {
    setUserScrolledAway(false);
    if (!autoScroll) {
      onToggleAutoScroll(true);
    }
    if (activeLineIndex >= 0) {
      lastScrolledLineRef.current = activeLineIndex;
      scrollToLine(activeLineIndex);
    }
  };

  const handleRefineSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!queryTrack.trim()) return;
    onManualSearch(queryTrack.trim(), queryArtist.trim());
    setShowSearch(false);
    setSettingsOpen(false);
  };

  const adjustOffset = (delta: number) => {
    const clamped = Math.max(-2500, Math.min(2500, offsetMs + delta));
    onChangeOffset(clamped);
  };

  const progressPct =
    duration > 0 ? Math.min(100, Math.max(0, (liveTime / duration) * 100)) : 0;

  const artworkSrc =
    videoId && !thumbFallback
      ? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`
      : '/src/assets/images/music_mode_vinyl_1796840783774.jpg';

  const syncSummary = !lyricsEnabledInRoom
    ? 'Disabled by host'
    : lyrics?.found && lyrics.syncType === 'word'
      ? 'Word-synced · LRCLib'
      : lyrics?.found && lyrics.syncType === 'line'
        ? 'Word-synced (estimated) · LRCLib'
        : lyrics?.found && lyrics.syncType === 'plain'
          ? 'Plain lyrics · LRCLib'
          : 'Synchronized Lyrics';

  const containerHeightClass =
    variant === 'fullscreen'
      ? 'h-full'
      : variant === 'stage'
        ? 'lg:h-[calc(100vh-6.75rem)] lg:min-h-[500px] lg:max-h-[820px] h-[460px]'
        : 'h-full';

  const hasSyncedLines = Boolean(lyrics?.found && lyrics.lines.length > 0);

  const isFullscreenVariant = variant === 'fullscreen';

  return (
    <section
      className={`${
        variant === 'stage' ? 'sr-panel' : ''
      } flex flex-col overflow-hidden relative ${containerHeightClass}`}
    >
      {/* Clean Header: Full track details only in Fullscreen view; compact non-duplicating header when player is already visible */}
      <div className="px-4 py-2.5 border-b sr-divider flex items-center justify-between gap-3 shrink-0">
        {isFullscreenVariant ? (
          <div className="flex items-center gap-3 min-w-0">
            <div
              className="w-10 h-10 overflow-hidden shrink-0 flex items-center justify-center"
              style={{
                borderRadius: 'calc(var(--sr-radius-control) - 2px)',
                backgroundColor: 'var(--sr-surface-2)',
                border: '1px solid var(--sr-border)',
              }}
            >
              {!vinylFailed ? (
                <img
                  src={artworkSrc}
                  alt={trackTitle ? `Artwork for ${trackTitle}` : 'Track artwork'}
                  referrerPolicy="no-referrer"
                  onError={() => {
                    if (!thumbFallback && videoId) setThumbFallback(true);
                    else setVinylFailed(true);
                  }}
                  className="w-full h-full object-cover"
                />
              ) : (
                <Music2 className="w-4 h-4 text-[var(--brand-accent)]" />
              )}
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-display font-bold text-[var(--sr-text)] truncate">
                {trackTitle || 'Lyrics'}
              </h3>
              <p className="text-xs text-[var(--sr-text-muted)] truncate">
                {artistName ? `${artistName} · ` : ''}
                {syncSummary}
              </p>
            </div>
          </div>
        ) : (
          <div className="flex items-center gap-2 min-w-0">
            <Music2 className="w-4 h-4 text-[var(--brand-accent)] shrink-0" />
            <div className="min-w-0 flex items-baseline gap-2">
              <h3 className="text-sm font-display font-bold text-[var(--sr-text)] shrink-0">
                Lyrics
              </h3>
              <span className="text-[11px] text-[var(--sr-text-muted)] truncate">
                {syncSummary}
              </span>
            </div>
          </div>
        )}

        {/* Compact Toolbar */}
        <div className="flex items-center gap-1 shrink-0 relative" ref={popoverRef}>
          {hasSyncedLines && (
            <button
              type="button"
              onClick={() => {
                const next = !autoScroll;
                onToggleAutoScroll(next);
                if (next && activeLineIndex >= 0) {
                  setUserScrolledAway(false);
                  scrollToLine(activeLineIndex);
                }
              }}
              title={autoScroll ? 'Auto-scroll enabled' : 'Auto-scroll paused'}
              aria-label={autoScroll ? 'Pause auto-scroll' : 'Enable auto-scroll'}
              className="sr-btn-ghost h-8 w-8 flex items-center justify-center"
              style={
                autoScroll
                  ? { color: 'var(--brand-accent)', backgroundColor: 'var(--brand-accent-soft)' }
                  : undefined
              }
            >
              {autoScroll ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
            </button>
          )}

          {lyricsEnabledInRoom && (
            <button
              type="button"
              onClick={() => setSettingsOpen((v) => !v)}
              title="Lyrics settings"
              aria-label="Lyrics settings"
              aria-expanded={settingsOpen}
              className="sr-btn-ghost h-8 w-8 flex items-center justify-center"
              style={
                settingsOpen
                  ? { color: 'var(--brand-accent)', backgroundColor: 'var(--brand-accent-soft)' }
                  : undefined
              }
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
            </button>
          )}

          {onToggleFullscreen && (
            <button
              type="button"
              onClick={onToggleFullscreen}
              title={variant === 'fullscreen' ? 'Exit full screen lyrics' : 'Expand lyrics'}
              aria-label={variant === 'fullscreen' ? 'Exit full screen lyrics' : 'Expand lyrics'}
              className="sr-btn-ghost h-8 w-8 flex items-center justify-center"
            >
              {variant === 'fullscreen' ? (
                <Minimize2 className="w-3.5 h-3.5" />
              ) : (
                <Maximize2 className="w-3.5 h-3.5" />
              )}
            </button>
          )}

          {onHide && (
            <button
              type="button"
              onClick={onHide}
              title="Hide lyrics"
              aria-label="Hide lyrics"
              className="sr-btn-ghost h-8 w-8 flex items-center justify-center"
            >
              {variant === 'fullscreen' ? (
                <X className="w-4 h-4" />
              ) : (
                <EyeOff className="w-3.5 h-3.5" />
              )}
            </button>
          )}

          {/* Compact Lyrics Settings Popover */}
          {settingsOpen && (
            <div className="sr-popover absolute right-0 top-10 z-30 w-72 p-4 space-y-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-display font-bold text-[var(--sr-text)]">
                  Lyrics settings
                </span>
                <button
                  type="button"
                  onClick={() => setSettingsOpen(false)}
                  aria-label="Close lyrics settings"
                  className="text-[var(--sr-text-muted)] hover:text-[var(--sr-text)]"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* Text Size */}
              <div className="space-y-1.5">
                <span className="text-[11px] font-medium text-[var(--sr-text-secondary)] block">
                  Text size
                </span>
                <div
                  className="grid grid-cols-3 gap-1 p-1"
                  style={{
                    backgroundColor: 'var(--sr-surface-2)',
                    borderRadius: 'var(--sr-radius-control)',
                  }}
                >
                  {(
                    [
                      { id: 'sm', label: 'Small' },
                      { id: 'md', label: 'Medium' },
                      { id: 'lg', label: 'Large' },
                    ] as const
                  ).map((opt) => {
                    const active = fontSize === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => onChangeFontSize(opt.id)}
                        className="h-7 text-xs font-semibold transition-colors"
                        style={{
                          borderRadius: 'calc(var(--sr-radius-control) - 4px)',
                          backgroundColor: active ? 'var(--sr-surface)' : 'transparent',
                          color: active ? 'var(--brand-accent)' : 'var(--sr-text-secondary)',
                        }}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Timing Offset */}
              {hasSyncedLines && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-medium text-[var(--sr-text-secondary)]">
                      Timing offset
                    </span>
                    <span className="font-mono font-semibold text-[var(--sr-text)] tabular-nums">
                      {offsetMs > 0 ? `+${offsetMs}ms` : `${offsetMs}ms`}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-1.5">
                    <button
                      type="button"
                      onClick={() => adjustOffset(-100)}
                      aria-label="Shift lyrics earlier by 100ms"
                      className="sr-btn-icon h-8 w-8 flex items-center justify-center"
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onChangeOffset(0)}
                      className="sr-btn-ghost flex-1 h-8 text-xs font-medium"
                    >
                      Reset
                    </button>
                    <button
                      type="button"
                      onClick={() => adjustOffset(100)}
                      aria-label="Shift lyrics later by 100ms"
                      className="sr-btn-icon h-8 w-8 flex items-center justify-center"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              )}

              {/* Manual LRCLib Track Match */}
              <div className="pt-2 border-t sr-divider space-y-2">
                <button
                  type="button"
                  onClick={() => setShowSearch((v) => !v)}
                  className="sr-btn-secondary w-full h-8 px-3 text-xs font-semibold inline-flex items-center justify-center gap-1.5"
                >
                  <Search className="w-3.5 h-3.5" />
                  {showSearch ? 'Hide track search' : 'Match a different track'}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Synced Playback Position Strip — only in Fullscreen view where video player is hidden */}
      {isFullscreenVariant && trackTitle && duration > 0 && (
        <div className="px-4 py-1.5 border-b sr-divider flex items-center gap-2.5 text-[11px] font-mono tabular-nums text-[var(--sr-text-muted)] shrink-0">
          <span>{formatTimestamp(liveTime)}</span>
          <div
            className="flex-1 h-1 rounded-full overflow-hidden"
            style={{ backgroundColor: 'var(--sr-surface-3)' }}
          >
            <div
              className="h-full transition-[width] duration-300 ease-linear"
              style={{
                width: `${progressPct}%`,
                backgroundColor: 'var(--brand-accent)',
              }}
            />
          </div>
          <span>{formatTimestamp(duration)}</span>
        </div>
      )}

      {/* Optional Manual LRCLib Search Bar */}
      {showSearch && lyricsEnabledInRoom && (
        <form
          onSubmit={handleRefineSubmit}
          className="px-4 py-3 border-b sr-divider space-y-2 shrink-0"
          style={{ backgroundColor: 'var(--sr-surface-2)' }}
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <input
              type="text"
              value={queryTrack}
              onChange={(e) => setQueryTrack(e.target.value)}
              placeholder="Song title..."
              className="sr-input h-9 px-3 text-xs"
            />
            <input
              type="text"
              value={queryArtist}
              onChange={(e) => setQueryArtist(e.target.value)}
              placeholder="Artist (optional)..."
              className="sr-input h-9 px-3 text-xs"
            />
          </div>
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowSearch(false)}
              className="sr-btn-ghost h-8 px-3 text-xs font-medium"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="sr-btn-primary h-8 px-3.5 text-xs font-semibold whitespace-nowrap"
            >
              Search lyrics
            </button>
          </div>
        </form>
      )}

      {/* Scrollable Lyrics Canvas */}
      <div
        ref={scrollContainerRef}
        onWheel={handleManualScrollIntent}
        onTouchStart={handleManualScrollIntent}
        onPointerDown={handleManualScrollIntent}
        className="flex-1 min-h-0 overflow-y-auto px-5 sm:px-6 py-6 scroll-smooth"
      >
        {!lyricsEnabledInRoom ? (
          <div className="h-full flex flex-col items-center justify-center text-center px-4">
            <p className="text-sm font-semibold text-[var(--sr-text)]">
              Lyrics are turned off in this room
            </p>
            <p className="text-xs text-[var(--sr-text-muted)] mt-1 max-w-xs leading-relaxed">
              The host can enable synchronized lyrics anytime in Room Settings.
            </p>
          </div>
        ) : !trackTitle ? (
          <div className="h-full flex flex-col items-center justify-center text-center px-4">
            <Music2 className="w-5 h-5 text-[var(--sr-text-muted)] mb-2" />
            <p className="text-sm font-semibold text-[var(--sr-text)]">Waiting for a track</p>
            <p className="text-xs text-[var(--sr-text-muted)] mt-1 max-w-xs leading-relaxed">
              Play a YouTube Music song or video to follow synchronized lyrics automatically.
            </p>
          </div>
        ) : loading ? (
          <div className="space-y-4 py-6" aria-label="Loading lyrics">
            {[62, 84, 54, 78, 68, 48, 74].map((w, idx) => (
              <div
                key={idx}
                className="h-5 rounded animate-pulse"
                style={{
                  width: `${w}%`,
                  backgroundColor: 'var(--sr-surface-2)',
                }}
              />
            ))}
          </div>
        ) : error ? (
          <div className="h-full flex flex-col items-center justify-center text-center px-4 space-y-3">
            <div>
              <p className="text-sm font-semibold text-[var(--sr-text)]">
                Could not reach lyrics service
              </p>
              <p className="text-xs text-[var(--sr-text-muted)] mt-1 max-w-xs leading-relaxed">
                {error}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onManualSearch(queryTrack || trackTitle, queryArtist || artistName || '')}
              className="sr-btn-secondary h-8 px-3.5 text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Retry
            </button>
          </div>
        ) : !lyrics || !lyrics.found ? (
          <div className="h-full flex flex-col items-center justify-center text-center px-4 space-y-3">
            <div>
              <p className="text-sm font-semibold text-[var(--sr-text)]">
                {lyrics?.disabled ? 'Lyrics disabled' : 'No lyrics matched this track'}
              </p>
              <p className="text-xs text-[var(--sr-text-muted)] mt-1 max-w-xs leading-relaxed">
                {lyrics?.message ||
                  'Try searching with a cleaner song title or artist name.'}
              </p>
            </div>
            {!lyrics?.disabled && (
              <button
                type="button"
                onClick={() => setShowSearch(true)}
                className="sr-btn-secondary h-8 px-3.5 text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <Search className="w-3.5 h-3.5" />
                Match track manually
              </button>
            )}
          </div>
        ) : lyrics.instrumental ? (
          <div className="h-full flex flex-col items-center justify-center text-center px-4">
            <Music2 className="w-5 h-5 text-[var(--brand-accent)] mb-2" />
            <p className="text-sm font-semibold text-[var(--sr-text)]">Instrumental track</p>
            <p className="text-xs text-[var(--sr-text-muted)] mt-1">
              No vocals listed for this song.
            </p>
          </div>
        ) : lyrics.lines.length > 0 ? (
          <div className="space-y-3.5 pb-28 pt-2">
            {lyrics.lines.map((line, idx) => {
              const isActive = idx === activeLineIndex;
              return (
                <LyricLineRow
                  key={`${line.time}-${idx}`}
                  line={line}
                  lineIndex={idx}
                  isActive={isActive}
                  isPast={activeLineIndex > idx}
                  isNext={idx === activeLineIndex + 1}
                  activeWordIndex={isActive ? activeWordIndex : -1}
                  fontSize={fontSize}
                  canSeek={isHost && Boolean(onSeekToLine)}
                  onSeek={onSeekToLine}
                  setRowRef={setRowRef}
                />
              );
            })}
          </div>
        ) : (
          <div className="space-y-3 pb-10">
            <p className="text-xs text-[var(--sr-text-muted)]">
              Timestamps unavailable for this track — showing plain lyrics.
            </p>
            <div className="text-[15px] text-[var(--sr-text-secondary)] whitespace-pre-wrap leading-relaxed max-w-prose">
              {lyrics.plainLyrics}
            </div>
          </div>
        )}
      </div>

      {/* Floating "Return to current lyrics" button when user manually scrolls away */}
      {hasSyncedLines && activeLineIndex >= 0 && (userScrolledAway || !autoScroll) && (
        <div className="pointer-events-none absolute bottom-10 inset-x-0 flex justify-center z-20 px-4">
          <button
            type="button"
            onClick={handleReturnToCurrent}
            className="pointer-events-auto sr-btn-primary h-8 px-3.5 text-xs font-semibold inline-flex items-center gap-1.5 shadow-lg whitespace-nowrap"
          >
            <ArrowDown className="w-3.5 h-3.5" />
            Return to current lyrics
          </button>
        </div>
      )}

      {/* Quiet Attribution Footer */}
      <div className="px-4 py-2 border-t sr-divider flex items-center justify-between gap-2 text-[11px] text-[var(--sr-text-muted)] shrink-0">
        <span className="truncate">Lyrics via LRCLib</span>
        {offsetMs !== 0 && hasSyncedLines && (
          <span className="font-mono tabular-nums text-[var(--brand-accent)] shrink-0">
            Offset {offsetMs > 0 ? `+${offsetMs}ms` : `${offsetMs}ms`}
          </span>
        )}
      </div>
    </section>
  );
}
