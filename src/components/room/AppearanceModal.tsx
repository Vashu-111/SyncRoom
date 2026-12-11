import { useEffect, useState, type CSSProperties } from 'react';
import { Check, Monitor, Moon, Music2, Play, Sparkles, Sun, Users, X } from 'lucide-react';
import {
  DESIGN_LANGUAGES,
  type ColorMode,
  type DesignLanguage,
  type ResolvedColorMode,
} from '../../theme/designSystem.ts';
import { useTheme } from '../../theme/ThemeProvider.tsx';

interface AppearanceModalProps {
  open: boolean;
  onClose: () => void;
}

function resolveMode(mode: ColorMode): ResolvedColorMode {
  if (mode === 'system') {
    if (typeof window !== 'undefined' && window.matchMedia) {
      return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    }
    return 'dark';
  }
  return mode;
}

export function AppearanceModal({ open, onClose }: AppearanceModalProps) {
  const {
    designLanguage,
    colorMode,
    reducedMotion,
    applyAppearance,
  } = useTheme();

  const [draftLang, setDraftLang] = useState<DesignLanguage>(designLanguage);
  const [draftMode, setDraftMode] = useState<ColorMode>(colorMode);
  const [draftReducedMotion, setDraftReducedMotion] = useState<boolean>(reducedMotion);

  useEffect(() => {
    if (open) {
      setDraftLang(designLanguage);
      setDraftMode(colorMode);
      setDraftReducedMotion(reducedMotion);
    }
  }, [open, designLanguage, colorMode, reducedMotion]);

  if (!open) return null;

  const previewResolvedMode = resolveMode(draftMode);
  const activeMeta = DESIGN_LANGUAGES.find((d) => d.id === draftLang) ?? DESIGN_LANGUAGES[0];
  const hasChanges =
    draftLang !== designLanguage ||
    draftMode !== colorMode ||
    draftReducedMotion !== reducedMotion;

  const handleApply = () => {
    applyAppearance({
      designLanguage: draftLang,
      colorMode: draftMode,
      reducedMotion: draftReducedMotion,
    });
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Appearance and Theme Settings"
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-black/65 backdrop-blur-[2px]"
    >
      <div className="sr-dialog w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 sm:px-6 py-4 border-b sr-divider flex items-center justify-between gap-4 shrink-0">
          <div>
            <h2 className="text-base sm:text-lg font-display font-bold text-[var(--sr-text)]">
              Appearance & Design Language
            </h2>
            <p className="text-xs text-[var(--sr-text-secondary)] mt-0.5">
              One SyncRoom platform, six visual personalities. Preview before applying — changes apply without reload.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close appearance settings"
            className="sr-btn-icon w-9 h-9 flex items-center justify-center shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-6 grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left Column: Controls */}
          <div className="lg:col-span-7 space-y-5">
            {/* Design Language Selector */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[var(--sr-text)]">
                  Design Language
                </span>
                <span className="text-xs text-[var(--sr-text-muted)]">
                  6 themes available
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {DESIGN_LANGUAGES.map((lang) => {
                  const selected = draftLang === lang.id;
                  return (
                    <button
                      key={lang.id}
                      type="button"
                      onClick={() => setDraftLang(lang.id)}
                      className="text-left p-3 transition-all flex flex-col gap-2.5"
                      style={{
                        borderRadius: 'var(--sr-radius-control)',
                        backgroundColor: selected ? 'var(--brand-accent-soft)' : 'var(--sr-surface-2)',
                        border: selected
                          ? '1.5px solid var(--brand-accent)'
                          : '1px solid var(--sr-border)',
                      }}
                    >
                      {/* Miniature live-token visual swatch showing each theme's signature texture & geometry */}
                      <div
                        data-design={lang.id}
                        data-mode={previewResolvedMode}
                        className="sr-page w-full h-11 px-2.5 flex items-center justify-between gap-2 overflow-hidden"
                        style={{
                          borderRadius: 'var(--sr-radius-control)',
                          border: 'var(--sr-border-width) var(--sr-border-style) var(--sr-border-strong)',
                        }}
                      >
                        <div className="sr-card px-2 py-1 flex items-center gap-1.5 min-w-0">
                          <span
                            className="w-2.5 h-2.5 shrink-0"
                            style={{
                              backgroundColor: 'var(--brand-accent)',
                              borderRadius: 'var(--sr-radius-button)',
                            }}
                          />
                          <span
                            className="text-[10px] font-bold truncate"
                            style={{
                              fontFamily: 'var(--sr-font-heading)',
                              color: 'var(--sr-text)',
                            }}
                          >
                            {lang.shortName}
                          </span>
                        </div>
                        <span
                          className="sr-btn-primary px-2 py-0.5 text-[9px] font-bold shrink-0"
                        >
                          Play
                        </span>
                      </div>

                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-semibold text-[var(--sr-text)]">
                            {lang.name}
                          </span>
                          {selected && (
                            <Check className="w-4 h-4 text-[var(--brand-accent)] shrink-0" />
                          )}
                        </div>
                        <p className="text-xs text-[var(--sr-text-secondary)] mt-0.5 leading-snug">
                          {lang.tagline}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Color Mode */}
            <div className="space-y-2">
              <span className="text-xs font-semibold text-[var(--sr-text)] block">
                Color Appearance
              </span>
              <div
                className="grid grid-cols-3 gap-1.5 p-1"
                style={{
                  backgroundColor: 'var(--sr-surface-2)',
                  border: '1px solid var(--sr-border)',
                  borderRadius: 'var(--sr-radius-control)',
                }}
              >
                {(
                  [
                    { id: 'system', label: 'System', icon: Monitor },
                    { id: 'light', label: 'Light', icon: Sun },
                    { id: 'dark', label: 'Dark', icon: Moon },
                  ] as const
                ).map((item) => {
                  const Icon = item.icon;
                  const active = draftMode === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setDraftMode(item.id)}
                      className="h-9 px-3 text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
                      style={{
                        borderRadius: 'calc(var(--sr-radius-control) - 3px)',
                        backgroundColor: active ? 'var(--sr-surface)' : 'transparent',
                        color: active ? 'var(--sr-text)' : 'var(--sr-text-secondary)',
                        boxShadow: active ? 'var(--sr-shadow-card)' : 'none',
                      }}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      {item.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Reduced Motion */}
            <label
              className="flex items-start justify-between gap-4 p-3.5 cursor-pointer"
              style={{
                backgroundColor: 'var(--sr-surface-2)',
                border: '1px solid var(--sr-border)',
                borderRadius: 'var(--sr-radius-control)',
              }}
            >
              <div>
                <span className="text-sm font-medium text-[var(--sr-text)] block">
                  Reduce motion
                </span>
                <span className="text-xs text-[var(--sr-text-secondary)]">
                  Minimizes transitions and floating animation effects across the interface.
                </span>
              </div>
              <input
                type="checkbox"
                checked={draftReducedMotion}
                onChange={(e) => setDraftReducedMotion(e.target.checked)}
                className="mt-1 h-4 w-4 accent-[#FF0033] rounded"
              />
            </label>
          </div>

          {/* Right Column: Live Scoped Component Preview */}
          <div className="lg:col-span-5 flex flex-col gap-3">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-[var(--sr-text)] inline-flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                Live Component Preview
              </span>
              <span className="text-[var(--sr-text-muted)] font-mono">
                {activeMeta.shortName} · {previewResolvedMode}
              </span>
            </div>

            {/* Scoped Preview Container applying actual CSS variables of the draft theme */}
            <div
              data-design={draftLang}
              data-mode={previewResolvedMode}
              className="sr-page flex-1 p-4 space-y-3 border overflow-hidden"
              style={
                {
                  borderRadius: 'var(--sr-radius-card)',
                  borderColor: 'var(--sr-border-strong)',
                  '--sr-dyn-active': '1',
                  '--sr-dyn-r': '218',
                  '--sr-dyn-g': '146',
                  '--sr-dyn-b': '72',
                  '--sr-dyn2-r': '78',
                  '--sr-dyn2-g': '114',
                  '--sr-dyn2-b': '164',
                } as CSSProperties
              }
            >
              {/* Preview Mini Room Header */}
              <div className="sr-card sr-dot-accent px-3.5 py-2.5 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className="w-5 h-5 flex items-center justify-center shrink-0"
                    style={{
                      backgroundColor: 'var(--brand-accent)',
                      borderRadius: draftLang === 'classic' ? '4px' : '6px',
                    }}
                  >
                    <Play className="w-2.5 h-2.5 text-white fill-white" />
                  </span>
                  <span
                    className="text-xs font-bold truncate"
                    style={{
                      fontFamily: 'var(--sr-font-heading)',
                      color: 'var(--sr-text)',
                    }}
                  >
                    Midnight Session
                  </span>
                </div>
                <div className="flex items-center gap-2 text-[11px] font-mono shrink-0">
                  <span style={{ color: 'var(--brand-accent)' }} className="font-semibold">
                    A7K9
                  </span>
                  <span style={{ color: 'var(--sr-text-muted)' }}>·</span>
                  <span
                    style={{ color: 'var(--sr-text-secondary)' }}
                    className="inline-flex items-center gap-1"
                  >
                    <Users className="w-3 h-3" />
                    4
                  </span>
                </div>
              </div>

              {/* Preview Mini Player & Sync Bar */}
              <div className="sr-card p-3 space-y-2.5">
                <div
                  className="aspect-video w-full relative overflow-hidden flex items-end p-3"
                  style={{
                    borderRadius: 'calc(var(--sr-radius-player) - 6px)',
                    background:
                      previewResolvedMode === 'dark'
                        ? 'linear-gradient(135deg, #171923 0%, #090A0F 100%)'
                        : 'linear-gradient(135deg, #272B36 0%, #12141B 100%)',
                  }}
                >
                  <div className="w-full space-y-1.5">
                    <div className="flex items-center justify-between text-[10px] text-white/80 font-mono">
                      <span className="truncate">Official YouTube Player</span>
                      <span>02:14 / 04:08</span>
                    </div>
                    <div className="h-1 w-full bg-white/20 rounded-full overflow-hidden">
                      <div
                        className="h-full w-[56%]"
                        style={{ backgroundColor: 'var(--brand-accent)' }}
                      />
                    </div>
                  </div>
                </div>

                {/* Preview Lyric & Chat Strip */}
                <div className="sr-surface-subtle p-2.5 space-y-1">
                  <div className="flex items-center justify-between text-[10px]" style={{ color: 'var(--sr-text-muted)' }}>
                    <span className="inline-flex items-center gap-1">
                      <Music2 className="w-3 h-3" style={{ color: 'var(--brand-accent)' }} />
                      Synced Lyrics
                    </span>
                    <span className="font-mono">In sync</span>
                  </div>
                  <p className="text-xs font-semibold" style={{ color: 'var(--sr-text)' }}>
                    I said, ooh, I&apos;m blinded by the{' '}
                    <span style={{ color: 'var(--brand-accent)' }}>lights</span>
                  </p>
                </div>

                {/* Preview Controls */}
                <div className="flex items-center gap-2 pt-0.5">
                  <span className="sr-btn-primary px-3 py-1.5 text-[11px] font-semibold">
                    Create Room
                  </span>
                  <span className="sr-btn-secondary px-3 py-1.5 text-[11px] font-medium">
                    Copy Link
                  </span>
                </div>
              </div>

              <p className="text-[11px] leading-relaxed" style={{ color: 'var(--sr-text-secondary)' }}>
                {activeMeta.description}
              </p>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 sm:px-6 py-3.5 border-t sr-divider flex items-center justify-between gap-3 shrink-0">
          <span className="text-xs text-[var(--sr-text-muted)] hidden sm:inline">
            Theme preferences are saved locally in your browser.
          </span>
          <div className="flex items-center gap-2 ml-auto">
            <button
              type="button"
              onClick={onClose}
              className="sr-btn-secondary px-4 py-2 text-xs font-semibold"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleApply}
              className="sr-btn-primary px-5 py-2 text-xs font-semibold"
            >
              {hasChanges ? `Apply ${activeMeta.name}` : 'Done'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
