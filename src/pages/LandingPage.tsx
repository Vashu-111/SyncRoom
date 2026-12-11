import { useState, type FormEvent } from 'react';
import { ArrowRight, Loader2, Maximize, Minimize, Moon, Palette, Sun, Trash2 } from 'lucide-react';
import { BrandMark } from '../components/common/BrandMark.tsx';
import { PWAInstallButton } from '../components/common/PWAInstallButton.tsx';
import { useFullscreen } from '../hooks/useFullscreen.ts';
import { DESIGN_LANGUAGES } from '../theme/designSystem.ts';
import { useTheme } from '../theme/ThemeProvider.tsx';
import { normalizeRoomCode } from '../utils/validators.ts';
import type { HostedRoomSummary } from '../services/roomService.ts';

interface LandingPageProps {
  hostedRooms: HostedRoomSummary[];
  onNavigateCreate: () => void;
  onNavigateJoin: (prefillCode?: string) => void;
  onCloseHostedRoom?: (roomCode: string) => Promise<void> | void;
  onOpenAppearance: () => void;
  onOpenUserSettings: () => void;
}

export function LandingPage({
  hostedRooms,
  onNavigateCreate,
  onNavigateJoin,
  onCloseHostedRoom,
  onOpenAppearance,
  onOpenUserSettings,
}: LandingPageProps) {
  const { designLanguage, resolvedMode, toggleQuickMode } = useTheme();
  const { isFullscreen, isSupported: fullscreenSupported, toggleFullscreen } = useFullscreen();
  const [quickCode, setQuickCode] = useState('');
  const [closingCode, setClosingCode] = useState<string | null>(null);

  const currentThemeMeta =
    DESIGN_LANGUAGES.find((d) => d.id === designLanguage) ?? DESIGN_LANGUAGES[0];

  const handleQuickJoin = (e: FormEvent) => {
    e.preventDefault();
    const cleaned = normalizeRoomCode(quickCode);
    onNavigateJoin(cleaned || undefined);
  };

  return (
    <div className="sr-page min-h-screen flex flex-col">
      {/* Compact 3-zone Top Bar Contract */}
      <header className="sr-header sticky top-0 z-30 w-full">
        <div className="max-w-5xl mx-auto px-4 sm:px-8 h-[52px] flex items-center justify-between gap-8">
          <a
            href="/"
            onClick={(e) => {
              e.preventDefault();
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            className="inline-flex items-center gap-2 text-base font-display font-bold text-[var(--sr-text)] whitespace-nowrap shrink-0"
          >
            <BrandMark size={24} />
            SyncRoom
          </a>

          <nav className="hidden sm:flex items-center gap-6 text-sm font-medium text-[var(--sr-text-secondary)]">
            <button
              type="button"
              onClick={() => onNavigateJoin()}
              className="hover:text-[var(--sr-text)] transition-colors whitespace-nowrap shrink-0"
            >
              Join Room
            </button>
            <button
              type="button"
              onClick={onOpenAppearance}
              className="hover:text-[var(--sr-text)] transition-colors whitespace-nowrap shrink-0"
            >
              Appearance
            </button>
            <button
              type="button"
              onClick={onOpenUserSettings}
              className="hover:text-[var(--sr-text)] transition-colors whitespace-nowrap shrink-0"
            >
              Settings
            </button>
          </nav>

          <div className="shrink-0">
            <button
              type="button"
              onClick={onNavigateCreate}
              className="sr-btn-primary h-9 px-4 text-xs font-semibold whitespace-nowrap shrink-0"
            >
              Create Room
            </button>
          </div>
        </div>
      </header>

      {/* Ultra-Minimal Centered Create & Join Stage */}
      <main className="flex-1 w-full max-w-2xl mx-auto px-4 sm:px-8 py-12 sm:py-16 flex flex-col justify-center">
        <div className="space-y-8">
          {/* Primary Identity & Headline */}
          <div className="space-y-3">
            <h1
              className="text-3xl sm:text-[2.65rem] font-display font-bold text-[var(--sr-text)] leading-[1.1] tracking-tight"
              style={{ textWrap: 'balance' }}
            >
              Watch YouTube and listen together in real time.
            </h1>
            <p className="text-base text-[var(--sr-text-secondary)] leading-relaxed max-w-lg">
              Create a room to host playback, or join an existing watch party with a 4-character
              code.
            </p>
          </div>

          {/* Single-Elevation Create & Join Action Block */}
          <div className="sr-card p-6 sm:p-7 space-y-6">
            {/* Primary Action: Create Room */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-0.5">
                <h2 className="text-base font-display font-bold text-[var(--sr-text)]">
                  Start a new room
                </h2>
                <p className="text-xs text-[var(--sr-text-secondary)]">
                  Get a shareable 4-character code for synchronized video, music, lyrics, and chat.
                </p>
              </div>
              <button
                type="button"
                onClick={onNavigateCreate}
                className="sr-btn-primary h-11 px-5 text-sm font-semibold inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0"
              >
                Create Room
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>

            <div className="border-t sr-divider" />

            {/* Secondary Action: Join by 4-character Room Code */}
            <form onSubmit={handleQuickJoin} className="space-y-2.5">
              <div className="flex items-baseline justify-between gap-2">
                <label
                  htmlFor="landing-room-code"
                  className="text-sm font-display font-bold text-[var(--sr-text)]"
                >
                  Join with a room code
                </label>
                <span className="text-xs text-[var(--sr-text-muted)]">
                  4 letters or numbers
                </span>
              </div>
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                <input
                  id="landing-room-code"
                  type="text"
                  value={quickCode}
                  onChange={(e) => setQuickCode(normalizeRoomCode(e.target.value))}
                  maxLength={4}
                  autoComplete="off"
                  spellCheck={false}
                  placeholder="Enter code (e.g. A7K9)"
                  className="sr-input flex-1 h-11 px-3.5 text-sm font-mono uppercase tracking-[0.2em] placeholder:font-sans placeholder:tracking-normal placeholder:normal-case"
                />
                <button
                  type="submit"
                  className="sr-btn-secondary h-11 px-5 text-sm font-semibold whitespace-nowrap shrink-0"
                >
                  Join Room
                </button>
              </div>
            </form>
          </div>

          {/* Active Hosted Rooms (only shown if signed-in user currently hosts active rooms) */}
          {hostedRooms.length > 0 && (
            <section className="space-y-2.5">
              <div className="flex items-center justify-between text-xs text-[var(--sr-text-muted)]">
                <span className="font-semibold text-[var(--sr-text-secondary)]">
                  Your active rooms
                </span>
                <span className="font-mono tabular-nums">{hostedRooms.length} active</span>
              </div>
              <div className="divide-y sr-divider border sr-divider overflow-hidden" style={{ borderRadius: 'var(--sr-radius-panel)', backgroundColor: 'var(--sr-surface)' }}>
                {hostedRooms.map((r) => {
                  const isClosing = closingCode === r.roomCode;
                  return (
                    <div
                      key={r.id}
                      className="flex items-center hover:bg-[var(--sr-surface-2)] transition-colors"
                    >
                      <button
                        type="button"
                        disabled={isClosing}
                        onClick={() => onNavigateJoin(r.roomCode)}
                        className="flex-1 min-w-0 text-left px-4 py-3 flex items-center justify-between gap-3 disabled:opacity-50"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-[var(--sr-text)] truncate">
                            {r.roomName}
                          </p>
                          <p className="text-xs text-[var(--sr-text-muted)] truncate">
                            {r.currentMediaTitle || 'Ready for media'}
                          </p>
                        </div>
                        <span className="font-mono text-xs font-bold text-[var(--brand-accent)] shrink-0">
                          {r.roomCode}
                        </span>
                      </button>
                      {onCloseHostedRoom && (
                        <button
                          type="button"
                          disabled={isClosing}
                          onClick={async (e) => {
                            e.stopPropagation();
                            setClosingCode(r.roomCode);
                            try {
                              await onCloseHostedRoom(r.roomCode);
                            } finally {
                              setClosingCode((prev) => (prev === r.roomCode ? null : prev));
                            }
                          }}
                          title="End & delete room"
                          aria-label={`End and delete ${r.roomName}`}
                          className="p-2 mr-2 rounded-lg text-[var(--sr-text-muted)] hover:text-[var(--brand-accent)] hover:bg-[var(--brand-accent-soft)] transition-colors shrink-0 disabled:opacity-50"
                        >
                          {isClosing ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Trash2 className="w-3.5 h-3.5" />
                          )}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          )}
        </div>
      </main>

      {/* Quiet Compact Footer with Instant Theme & Mode Controls */}
      <footer className="border-t sr-divider">
        <div className="max-w-5xl mx-auto px-4 sm:px-8 py-4 flex flex-wrap items-center justify-between gap-3 text-xs text-[var(--sr-text-muted)]">
          <span>SyncRoom · Powered by the official YouTube IFrame Player API</span>
          <div className="flex items-center gap-2 flex-wrap">
            <PWAInstallButton />
            {fullscreenSupported && (
              <button
                type="button"
                onClick={() => void toggleFullscreen()}
                className="sr-btn-ghost h-8 px-2.5 text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                {isFullscreen ? (
                  <>
                    <Minimize className="w-3.5 h-3.5" />
                    Exit Fullscreen
                  </>
                ) : (
                  <>
                    <Maximize className="w-3.5 h-3.5" />
                    Fullscreen
                  </>
                )}
              </button>
            )}
            <button
              type="button"
              onClick={toggleQuickMode}
              className="sr-btn-ghost h-8 px-2.5 text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              {resolvedMode === 'dark' ? (
                <>
                  <Sun className="w-3.5 h-3.5" />
                  Light
                </>
              ) : (
                <>
                  <Moon className="w-3.5 h-3.5" />
                  Dark
                </>
              )}
            </button>
            <button
              type="button"
              onClick={onOpenAppearance}
              className="sr-btn-ghost h-8 px-2.5 text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Palette className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
              {currentThemeMeta.name}
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
