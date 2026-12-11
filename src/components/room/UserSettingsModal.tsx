import { useEffect, useState, type FormEvent } from 'react';
import { LogIn, LogOut, Monitor, Moon, Palette, Sun, User, X } from 'lucide-react';
import type { User as FirebaseUser } from 'firebase/auth';
import { DESIGN_LANGUAGES, type ColorMode } from '../../theme/designSystem.ts';
import { useTheme } from '../../theme/ThemeProvider.tsx';
import type { MediaSource, UserPreferences } from '../../types/syncroom.ts';

interface UserSettingsModalProps {
  open: boolean;
  preferences: UserPreferences;
  authUser: FirebaseUser | null;
  onClose: () => void;
  onSave: (next: UserPreferences) => void;
  onOpenAppearance: () => void;
  onSignIn: () => Promise<void>;
  onSignOut: () => Promise<void>;
}

export function UserSettingsModal({
  open,
  preferences,
  authUser,
  onClose,
  onSave,
  onOpenAppearance,
  onSignIn,
  onSignOut,
}: UserSettingsModalProps) {
  const { designLanguage, colorMode, resolvedMode, setColorMode } = useTheme();
  const [displayName, setDisplayName] = useState(preferences.displayName);
  const [defaultSource, setDefaultSource] = useState<MediaSource>(preferences.defaultSource);
  const [lyricsOffsetMs, setLyricsOffsetMs] = useState(preferences.lyricsOffsetMs);
  const [showFloatingReactions, setShowFloatingReactions] = useState(
    preferences.showFloatingReactions,
  );
  const [autoSyncDrift, setAutoSyncDrift] = useState(preferences.autoSyncDrift);
  const [ambientLighting, setAmbientLighting] = useState(preferences.ambientLighting);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setDisplayName(preferences.displayName);
    setDefaultSource(preferences.defaultSource);
    setLyricsOffsetMs(preferences.lyricsOffsetMs);
    setShowFloatingReactions(preferences.showFloatingReactions);
    setAutoSyncDrift(preferences.autoSyncDrift);
    setAmbientLighting(preferences.ambientLighting);
  }, [open, preferences]);

  if (!open) return null;

  const activeThemeName =
    DESIGN_LANGUAGES.find((d) => d.id === designLanguage)?.name ?? 'Material 3';

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    onSave({
      ...preferences,
      displayName: displayName.trim().slice(0, 28),
      defaultSource,
      lyricsOffsetMs,
      showFloatingReactions,
      autoSyncDrift,
      ambientLighting,
    });
    onClose();
  };

  const handleGoogleSignIn = async () => {
    setAuthBusy(true);
    setAuthError(null);
    try {
      await onSignIn();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Google sign-in was cancelled or failed.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleGoogleSignOut = async () => {
    setAuthBusy(true);
    setAuthError(null);
    try {
      await onSignOut();
    } finally {
      setAuthBusy(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Settings"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/65 backdrop-blur-[2px]"
    >
      <div className="sr-dialog w-full max-w-md max-h-[90vh] flex flex-col overflow-hidden">
        <div className="px-5 py-4 border-b sr-divider flex items-center justify-between shrink-0">
          <div>
            <h2 className="text-base font-display font-bold text-[var(--sr-text)]">
              Settings
            </h2>
            <p className="text-xs text-[var(--sr-text-secondary)] mt-0.5">
              Appearance, identity, and playback preferences
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="sr-btn-icon w-8 h-8 flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4 overflow-y-auto">
          {/* Appearance & Instant Mode Control */}
          <div className="sr-surface-subtle p-3.5 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <Palette className="w-4 h-4 text-[var(--brand-accent)] shrink-0" />
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[var(--sr-text)] truncate">
                    {activeThemeName} · {resolvedMode === 'dark' ? 'Dark' : 'Light'}
                  </p>
                  <p className="text-[11px] text-[var(--sr-text-muted)]">
                    Switch design language or preview all 6 themes
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenAppearance();
                }}
                className="sr-btn-secondary px-3 py-1.5 text-xs font-semibold shrink-0"
              >
                Themes
              </button>
            </div>

            <div
              className="grid grid-cols-3 gap-1 p-1"
              style={{
                backgroundColor: 'var(--sr-surface)',
                border: '1px solid var(--sr-border)',
                borderRadius: 'var(--sr-radius-control)',
              }}
            >
              {(
                [
                  { id: 'system', label: 'System', icon: Monitor },
                  { id: 'light', label: 'Light', icon: Sun },
                  { id: 'dark', label: 'Dark', icon: Moon },
                ] as Array<{ id: ColorMode; label: string; icon: typeof Monitor }>
              ).map((item) => {
                const Icon = item.icon;
                const active = colorMode === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setColorMode(item.id)}
                    className="h-8 px-2 text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
                    style={{
                      borderRadius: 'calc(var(--sr-radius-control) - 3px)',
                      backgroundColor: active ? 'var(--sr-surface-2)' : 'transparent',
                      color: active ? 'var(--sr-text)' : 'var(--sr-text-secondary)',
                    }}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    {item.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Optional Google Account Link */}
          <div className="sr-surface-subtle p-3.5">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div
                  className="w-8 h-8 flex items-center justify-center shrink-0"
                  style={{
                    backgroundColor: 'var(--sr-surface-3)',
                    borderRadius: 'var(--sr-radius-control)',
                  }}
                >
                  <User className="w-4 h-4 text-[var(--sr-text-secondary)]" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[var(--sr-text)] truncate">
                    {authUser ? authUser.displayName || authUser.email : 'Guest Identity'}
                  </p>
                  <p className="text-[11px] text-[var(--sr-text-muted)] truncate">
                    {authUser
                      ? authUser.email
                      : 'Sign in with Google to track rooms you host'}
                  </p>
                </div>
              </div>
              {authUser ? (
                <button
                  type="button"
                  disabled={authBusy}
                  onClick={handleGoogleSignOut}
                  className="sr-btn-secondary px-3 py-1.5 text-xs font-semibold inline-flex items-center gap-1.5 shrink-0"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Sign out
                </button>
              ) : (
                <button
                  type="button"
                  disabled={authBusy}
                  onClick={handleGoogleSignIn}
                  className="sr-btn-primary px-3 py-1.5 text-xs font-semibold inline-flex items-center gap-1.5 shrink-0"
                >
                  <LogIn className="w-3.5 h-3.5" />
                  Google Sign In
                </button>
              )}
            </div>
            {authError && <p className="text-xs text-[var(--sr-danger)] mt-2">{authError}</p>}
          </div>

          <div>
            <label className="block text-xs font-semibold text-[var(--sr-text-secondary)] mb-1.5">
              Default Display Name
            </label>
            <input
              type="text"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              maxLength={28}
              placeholder="e.g. Alex"
              className="sr-input w-full h-10 px-3 text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-[var(--sr-text-secondary)] mb-1.5">
              Preferred Media Source
            </label>
            <div
              className="grid grid-cols-2 gap-1.5 p-1"
              style={{
                backgroundColor: 'var(--sr-surface-2)',
                border: '1px solid var(--sr-border)',
                borderRadius: 'var(--sr-radius-control)',
              }}
            >
              <button
                type="button"
                onClick={() => setDefaultSource('youtube')}
                className="py-2 text-xs font-semibold transition-colors"
                style={{
                  borderRadius: 'calc(var(--sr-radius-control) - 3px)',
                  backgroundColor: defaultSource === 'youtube' ? 'var(--sr-surface)' : 'transparent',
                  color: defaultSource === 'youtube' ? 'var(--sr-text)' : 'var(--sr-text-secondary)',
                }}
              >
                YouTube
              </button>
              <button
                type="button"
                onClick={() => setDefaultSource('youtube_music')}
                className="py-2 text-xs font-semibold transition-colors"
                style={{
                  borderRadius: 'calc(var(--sr-radius-control) - 3px)',
                  backgroundColor:
                    defaultSource === 'youtube_music' ? 'var(--brand-accent-soft)' : 'transparent',
                  color:
                    defaultSource === 'youtube_music'
                      ? 'var(--brand-accent)'
                      : 'var(--sr-text-secondary)',
                }}
              >
                YouTube Music
              </button>
            </div>
          </div>

          <div className="space-y-3 pt-1">
            <label className="flex items-start justify-between gap-4 cursor-pointer">
              <div>
                <span className="text-sm font-medium text-[var(--sr-text)] block">
                  Automatic drift correction
                </span>
                <span className="text-xs text-[var(--sr-text-muted)]">
                  Continuously align your player with the host clock when latency fluctuates.
                </span>
              </div>
              <input
                type="checkbox"
                checked={autoSyncDrift}
                onChange={(e) => setAutoSyncDrift(e.target.checked)}
                className="mt-1 h-4 w-4 accent-[#FF0033] rounded"
              />
            </label>

            <label className="flex items-start justify-between gap-4 cursor-pointer">
              <div>
                <span className="text-sm font-medium text-[var(--sr-text)] block">
                  Floating emoji reactions
                </span>
                <span className="text-xs text-[var(--sr-text-muted)]">
                  Display transient live emoji animations along the upper-right margin.
                </span>
              </div>
              <input
                type="checkbox"
                checked={showFloatingReactions}
                onChange={(e) => setShowFloatingReactions(e.target.checked)}
                className="mt-1 h-4 w-4 accent-[#FF0033] rounded"
              />
            </label>

            <label className="flex items-start justify-between gap-4 cursor-pointer">
              <div>
                <span className="text-sm font-medium text-[var(--sr-text)] block">
                  Video ambient lighting
                </span>
                <span className="text-xs text-[var(--sr-text-muted)]">
                  Cast a soft YouTube-style color glow around the video player.
                </span>
              </div>
              <input
                type="checkbox"
                checked={ambientLighting}
                onChange={(e) => setAmbientLighting(e.target.checked)}
                className="mt-1 h-4 w-4 accent-[#FF0033] rounded"
              />
            </label>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs font-semibold text-[var(--sr-text-secondary)]">
                Default Lyrics Offset
              </label>
              <span className="text-xs font-mono text-[var(--sr-text)] tabular-nums">
                {lyricsOffsetMs > 0 ? `+${lyricsOffsetMs}ms` : `${lyricsOffsetMs}ms`}
              </span>
            </div>
            <input
              type="range"
              min={-1500}
              max={1500}
              step={100}
              value={lyricsOffsetMs}
              onChange={(e) => setLyricsOffsetMs(Number(e.target.value))}
              className="w-full accent-[#FF0033]"
            />
          </div>

          <div className="pt-2 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="sr-btn-secondary px-4 py-2 text-xs font-semibold"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="sr-btn-primary px-5 py-2 text-xs font-semibold"
            >
              Save preferences
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
