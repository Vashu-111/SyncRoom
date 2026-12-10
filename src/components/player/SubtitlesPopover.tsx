import { useEffect, useRef, useState } from 'react';
import { Check, Info, Loader2, RefreshCw, Subtitles, X } from 'lucide-react';
import type {
  CaptionFontSizePreset,
  CaptionPreferences,
  CaptionTrack,
} from '../../types/syncroom.ts';
import type { CaptionsStatus } from '../../hooks/useVideoCaptions.ts';

interface SubtitlesPopoverProps {
  hasMedia: boolean;
  status: CaptionsStatus;
  tracks: CaptionTrack[];
  activeTrack: CaptionTrack | null;
  prefs: CaptionPreferences;
  supportsFontSize: boolean;
  languageUnavailableNote: string | null;
  isHost: boolean;
  hostDefaultCaptionLang: string | null;
  onToggleCaptions: (enabled: boolean) => void;
  onSelectTrack: (track: CaptionTrack | null) => void;
  onChangeFontSize: (size: CaptionFontSizePreset) => void;
  onSetFollowHostDefault: (follow: boolean) => void;
  onUpdateHostDefaultLang: (langCode: string | null) => void;
  onRefresh: () => void;
}

const FONT_PRESETS: Array<{ value: CaptionFontSizePreset; label: string }> = [
  { value: -1, label: 'Small' },
  { value: 0, label: 'Medium' },
  { value: 1, label: 'Large' },
  { value: 2, label: 'XL' },
];

export function SubtitlesPopover({
  hasMedia,
  status,
  tracks,
  activeTrack,
  prefs,
  supportsFontSize,
  languageUnavailableNote,
  isHost,
  hostDefaultCaptionLang,
  onToggleCaptions,
  onSelectTrack,
  onChangeFontSize,
  onSetFollowHostDefault,
  onUpdateHostDefaultLang,
  onRefresh,
}: SubtitlesPopoverProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [open]);

  const isCaptionsOn = Boolean(activeTrack);
  const buttonLabel = !hasMedia
    ? 'CC'
    : isCaptionsOn
      ? `CC · ${activeTrack!.languageCode.toUpperCase()}`
      : 'CC';

  return (
    <div className="relative" ref={containerRef}>
      <button
        type="button"
        disabled={!hasMedia}
        onClick={() => setOpen((v) => !v)}
        aria-label="Video subtitles and closed captions"
        aria-expanded={open}
        title={
          !hasMedia
            ? 'Load a video to configure subtitles'
            : isCaptionsOn
              ? `Subtitles active: ${activeTrack!.displayName}`
              : status === 'unavailable'
                ? 'No captions available for this video'
                : 'Video subtitles (CC)'
        }
        className="sr-btn-secondary h-8 px-2.5 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-40"
        style={
          isCaptionsOn
            ? {
                backgroundColor: 'var(--brand-accent-soft)',
                borderColor: 'var(--brand-accent)',
                color: 'var(--brand-accent)',
              }
            : undefined
        }
      >
        <Subtitles className="w-3.5 h-3.5 shrink-0" />
        <span>{buttonLabel}</span>
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Video Subtitles"
          className="sr-popover fixed sm:absolute bottom-3 sm:bottom-auto left-3 right-3 sm:left-auto sm:right-0 sm:top-10 z-40 sm:w-80 max-h-[75vh] flex flex-col overflow-hidden"
        >
          {/* Header */}
          <div className="px-4 py-3 border-b sr-divider flex items-center justify-between gap-2 shrink-0">
            <div className="min-w-0">
              <h3 className="text-xs font-display font-bold text-[var(--sr-text)]">
                Video Subtitles (CC)
              </h3>
              <p className="text-[11px] text-[var(--sr-text-muted)] truncate">
                Personal to your view · Native YouTube captions
              </p>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={onRefresh}
                title="Re-check available captions"
                aria-label="Re-check available captions"
                className="sr-btn-ghost w-7 h-7 flex items-center justify-center"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${status === 'loading' ? 'animate-spin' : ''}`} />
              </button>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close subtitle settings"
                className="sr-btn-ghost w-7 h-7 flex items-center justify-center"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="p-4 space-y-4 overflow-y-auto">
            {/* Loading State */}
            {status === 'loading' && (
              <div className="py-5 flex flex-col items-center justify-center gap-2 text-center">
                <Loader2 className="w-4 h-4 animate-spin text-[var(--brand-accent)]" />
                <span className="text-xs text-[var(--sr-text-secondary)]">
                  Checking available subtitle tracks...
                </span>
              </div>
            )}

            {/* Unavailable State */}
            {status === 'unavailable' && (
              <div className="py-3 space-y-2 text-center">
                <p className="text-xs font-semibold text-[var(--sr-text)]">
                  No subtitles available for this video
                </p>
                <p className="text-[11px] text-[var(--sr-text-muted)] leading-relaxed">
                  YouTube did not publish closed captions for this video. If captions appear after
                  playback begins, tap refresh above.
                </p>
              </div>
            )}

            {/* Restricted / Native Fallback State */}
            {status === 'restricted' && (
              <div className="py-2 space-y-2.5">
                <div className="flex items-start gap-2 text-xs text-[var(--sr-text-secondary)]">
                  <Info className="w-4 h-4 text-[var(--brand-accent)] shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <p className="font-semibold text-[var(--sr-text)]">
                      Use YouTube&apos;s native CC button
                    </p>
                    <p className="text-[11px] text-[var(--sr-text-muted)] leading-relaxed">
                      This video embed hasn&apos;t exposed its caption track list to external
                      controls yet. Click the CC icon inside the YouTube player toolbar once the
                      video starts playing, then refresh here.
                    </p>
                  </div>
                </div>
              </div>
            )}

            {/* Available Tracks */}
            {status === 'available' && (
              <>
                {/* Master Subtitles ON/OFF */}
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <span className="text-xs font-semibold text-[var(--sr-text)] block">
                      Subtitles
                    </span>
                    <span className="text-[11px] text-[var(--sr-text-muted)]">
                      {activeTrack
                        ? `${activeTrack.displayName}${activeTrack.isAutoGenerated ? ' (Auto)' : ''}`
                        : 'Off'}
                    </span>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={isCaptionsOn}
                    onClick={() => onToggleCaptions(!isCaptionsOn)}
                    className="h-7 px-3 text-xs font-semibold transition-colors"
                    style={{
                      borderRadius: 'var(--sr-radius-button)',
                      backgroundColor: isCaptionsOn
                        ? 'var(--brand-accent)'
                        : 'var(--sr-surface-2)',
                      color: isCaptionsOn ? 'var(--brand-accent-fg)' : 'var(--sr-text-secondary)',
                      border: isCaptionsOn ? '1px solid transparent' : '1px solid var(--sr-border)',
                    }}
                  >
                    {isCaptionsOn ? 'On' : 'Off'}
                  </button>
                </div>

                {languageUnavailableNote && (
                  <p className="text-[11px] text-[var(--sr-warning)] leading-relaxed">
                    {languageUnavailableNote}
                  </p>
                )}

                {/* Real Available Language List */}
                <div className="space-y-1.5">
                  <span className="text-[11px] font-medium text-[var(--sr-text-secondary)] block">
                    Available languages ({tracks.length})
                  </span>
                  <div
                    className="max-h-44 overflow-y-auto divide-y sr-divider border sr-divider"
                    style={{ borderRadius: 'var(--sr-radius-control)' }}
                  >
                    <button
                      type="button"
                      onClick={() => onSelectTrack(null)}
                      className="w-full px-3 py-2 text-left text-xs flex items-center justify-between gap-2 hover:bg-[var(--sr-surface-2)] transition-colors"
                    >
                      <span
                        className={!activeTrack ? 'font-semibold text-[var(--brand-accent)]' : 'text-[var(--sr-text)]'}
                      >
                        Off
                      </span>
                      {!activeTrack && <Check className="w-3.5 h-3.5 text-[var(--brand-accent)]" />}
                    </button>

                    {tracks.map((track) => {
                      const selected =
                        activeTrack?.languageCode === track.languageCode &&
                        activeTrack?.isAutoGenerated === track.isAutoGenerated;
                      return (
                        <button
                          key={`${track.languageCode}-${track.isAutoGenerated ? 'asr' : 'm'}`}
                          type="button"
                          onClick={() => onSelectTrack(track)}
                          className="w-full px-3 py-2 text-left text-xs flex items-center justify-between gap-2 hover:bg-[var(--sr-surface-2)] transition-colors"
                        >
                          <div className="min-w-0 flex items-center gap-2">
                            <span
                              className={`truncate ${
                                selected
                                  ? 'font-semibold text-[var(--brand-accent)]'
                                  : 'text-[var(--sr-text)]'
                              }`}
                            >
                              {track.displayName}
                            </span>
                            {track.isAutoGenerated && (
                              <span className="text-[10px] text-[var(--sr-text-muted)] shrink-0">
                                Auto-generated
                              </span>
                            )}
                          </div>
                          {selected && (
                            <Check className="w-3.5 h-3.5 text-[var(--brand-accent)] shrink-0" />
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Native Font Size Presets (only rendered when YouTube exposes fontSize) */}
                {supportsFontSize && (
                  <div className="space-y-1.5">
                    <span className="text-[11px] font-medium text-[var(--sr-text-secondary)] block">
                      Caption size
                    </span>
                    <div
                      className="grid grid-cols-4 gap-1 p-1"
                      style={{
                        backgroundColor: 'var(--sr-surface-2)',
                        borderRadius: 'var(--sr-radius-control)',
                      }}
                    >
                      {FONT_PRESETS.map((preset) => {
                        const active = prefs.fontSize === preset.value;
                        return (
                          <button
                            key={preset.value}
                            type="button"
                            onClick={() => onChangeFontSize(preset.value)}
                            className="h-7 text-[11px] font-semibold transition-colors"
                            style={{
                              borderRadius: 'calc(var(--sr-radius-control) - 4px)',
                              backgroundColor: active ? 'var(--sr-surface)' : 'transparent',
                              color: active ? 'var(--brand-accent)' : 'var(--sr-text-secondary)',
                            }}
                          >
                            {preset.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Honest Native Styling Notice */}
                <p className="text-[11px] text-[var(--sr-text-muted)] leading-relaxed">
                  Captions render natively inside the YouTube player for frame-accurate sync. For
                  color, opacity, or position options, open the gear icon inside the video player.
                </p>
              </>
            )}

            {/* Room Default Caption Language (Optional Host Default vs Personal Setting) */}
            {(isHost || hostDefaultCaptionLang) && (
              <div className="pt-3 border-t sr-divider space-y-2">
                {isHost ? (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-semibold text-[var(--sr-text-secondary)]">
                        Room default suggestion (Host)
                      </span>
                      {hostDefaultCaptionLang && (
                        <button
                          type="button"
                          onClick={() => onUpdateHostDefaultLang(null)}
                          className="text-[11px] font-medium text-[var(--brand-accent)] hover:underline"
                        >
                          Clear
                        </button>
                      )}
                    </div>
                    <p className="text-[11px] text-[var(--sr-text-muted)]">
                      Optional default for viewers who choose to follow room defaults. Never forces
                      viewers who set their own captions.
                    </p>
                    {tracks.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pt-0.5">
                        {tracks.slice(0, 6).map((t) => {
                          const isDefault =
                            hostDefaultCaptionLang?.toLowerCase() === t.languageCode.toLowerCase();
                          return (
                            <button
                              key={`host-${t.languageCode}-${t.isAutoGenerated}`}
                              type="button"
                              onClick={() =>
                                onUpdateHostDefaultLang(isDefault ? null : t.languageCode)
                              }
                              className="h-7 px-2.5 text-[11px] font-medium transition-colors"
                              style={{
                                borderRadius: 'var(--sr-radius-control)',
                                backgroundColor: isDefault
                                  ? 'var(--brand-accent-soft)'
                                  : 'var(--sr-surface-2)',
                                border: isDefault
                                  ? '1px solid var(--brand-accent)'
                                  : '1px solid var(--sr-border)',
                                color: isDefault
                                  ? 'var(--brand-accent)'
                                  : 'var(--sr-text-secondary)',
                              }}
                            >
                              {t.displayName}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                ) : (
                  hostDefaultCaptionLang && (
                    <label className="flex items-center justify-between gap-3 cursor-pointer">
                      <div>
                        <span className="text-xs font-medium text-[var(--sr-text)] block">
                          Follow host default ({hostDefaultCaptionLang.toUpperCase()})
                        </span>
                        <span className="text-[11px] text-[var(--sr-text-muted)]">
                          Automatically match the host&apos;s suggested language
                        </span>
                      </div>
                      <input
                        type="checkbox"
                        checked={prefs.followHostDefault}
                        onChange={(e) => onSetFollowHostDefault(e.target.checked)}
                        className="h-4 w-4 accent-[#FF0033] rounded"
                      />
                    </label>
                  )
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
