import { useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Copy,
  Loader2,
  Maximize,
  Minimize,
  Music2,
  Settings,
  Video,
} from 'lucide-react';
import { BrandMark } from '../components/common/BrandMark.tsx';
import { useFullscreen } from '../hooks/useFullscreen.ts';
import { createRoom, type CreateRoomResponse } from '../services/roomService.ts';
import type { MediaSource } from '../types/syncroom.ts';

interface CreateRoomPageProps {
  defaultDisplayName: string;
  defaultSource: MediaSource;
  onBack: () => void;
  onOpenUserSettings: () => void;
  onEnterRoom: (created: CreateRoomResponse) => void;
}

export function CreateRoomPage({
  defaultDisplayName,
  defaultSource,
  onBack,
  onOpenUserSettings,
  onEnterRoom,
}: CreateRoomPageProps) {
  const { isFullscreen, isSupported: fullscreenSupported, toggleFullscreen } = useFullscreen();
  const [displayName, setDisplayName] = useState(defaultDisplayName);
  const [roomName, setRoomName] = useState('');
  const [mediaSource, setMediaSource] = useState<MediaSource>(defaultSource);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<CreateRoomResponse | null>(null);
  const [copied, setCopied] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!displayName.trim() || displayName.trim().length < 2) {
      setError('Enter a display name of at least 2 characters.');
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const res = await createRoom({
        displayName: displayName.trim(),
        roomName: roomName.trim() || 'Watch Party',
        mediaSource,
      });
      setCreated(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create room right now.');
    } finally {
      setLoading(false);
    }
  };

  const inviteUrl = created
    ? `${window.location.origin}/room/${created.room.roomCode}`
    : '';

  const handleCopyLink = async () => {
    if (!inviteUrl) return;
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    } catch {
      // Clipboard blocked fallback
    }
  };

  return (
    <div className="sr-page min-h-screen flex flex-col">
      {/* Minimal Floating Top Controls */}
      <div className="sticky top-0 z-30 w-full pointer-events-none">
        <div className="max-w-5xl mx-auto px-4 sm:px-8 pt-4 sm:pt-5 flex items-center justify-between gap-4">
          <button
            type="button"
            onClick={onBack}
            aria-label="Back to SyncRoom home"
            className="pointer-events-auto inline-flex items-center gap-2 text-base font-display font-bold text-[var(--sr-text)] hover:opacity-85 transition-opacity whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="w-4 h-4 text-[var(--sr-text-muted)]" />
            <BrandMark size={24} />
            SyncRoom
          </button>

          <div className="pointer-events-auto flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onOpenUserSettings}
              title="Settings"
              aria-label="Open Settings"
              className="sr-btn-icon h-10 w-10 sm:w-auto sm:px-3.5 text-xs font-medium inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <Settings className="w-4 h-4" />
              <span className="hidden sm:inline">Settings</span>
            </button>

            {fullscreenSupported && (
              <button
                type="button"
                onClick={() => void toggleFullscreen()}
                title={isFullscreen ? 'Exit Fullscreen' : 'Enter Fullscreen'}
                aria-label={isFullscreen ? 'Exit Fullscreen' : 'Enter Fullscreen'}
                className="sr-btn-icon h-10 w-10 inline-flex items-center justify-center shrink-0"
              >
                {isFullscreen ? (
                  <Minimize className="w-4 h-4" />
                ) : (
                  <Maximize className="w-4 h-4" />
                )}
              </button>
            )}
          </div>
        </div>
      </div>

      <main className="flex-1 flex items-center justify-center px-4 py-10">
        <div className="sr-card w-full max-w-lg p-6 sm:p-8">
          {!created ? (
            <form onSubmit={handleSubmit} className="space-y-5">
              <div>
                <h1 className="text-2xl font-display font-bold text-[var(--sr-text)]">
                  Create a SyncRoom
                </h1>
                <p className="text-sm text-[var(--sr-text-secondary)] mt-1">
                  Start as the room host and share your four-character room code.
                </p>
              </div>

              <div className="space-y-4">
                <div>
                  <label
                    htmlFor="host-display-name"
                    className="block text-xs font-semibold text-[var(--sr-text-secondary)] mb-1.5"
                  >
                    Your Display Name
                  </label>
                  <input
                    id="host-display-name"
                    type="text"
                    required
                    minLength={2}
                    maxLength={28}
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="e.g. Jordan"
                    className="sr-input w-full h-11 px-3.5 text-sm"
                  />
                </div>

                <div>
                  <label
                    htmlFor="room-name"
                    className="block text-xs font-semibold text-[var(--sr-text-secondary)] mb-1.5"
                  >
                    Room Name <span className="text-[var(--sr-text-muted)] font-normal">(optional)</span>
                  </label>
                  <input
                    id="room-name"
                    type="text"
                    maxLength={48}
                    value={roomName}
                    onChange={(e) => setRoomName(e.target.value)}
                    placeholder="e.g. Friday Night Listening Session"
                    className="sr-input w-full h-11 px-3.5 text-sm"
                  />
                </div>

                <div>
                  <span className="block text-xs font-semibold text-[var(--sr-text-secondary)] mb-1.5">
                    Starting Mode
                  </span>
                  <div className="grid grid-cols-2 gap-2.5">
                    {(
                      [
                        {
                          id: 'youtube',
                          title: 'YouTube',
                          subtitle: 'Videos & playlists',
                          icon: Video,
                        },
                        {
                          id: 'youtube_music',
                          title: 'YouTube Music',
                          subtitle: 'Tracks + synced lyrics',
                          icon: Music2,
                        },
                      ] as const
                    ).map((opt) => {
                      const Icon = opt.icon;
                      const active = mediaSource === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setMediaSource(opt.id)}
                          className="p-3.5 text-left transition-all"
                          style={{
                            borderRadius: 'var(--sr-radius-control)',
                            backgroundColor: active
                              ? 'var(--brand-accent-soft)'
                              : 'var(--sr-surface-2)',
                            border: active
                              ? '1.5px solid var(--brand-accent)'
                              : '1px solid var(--sr-border)',
                          }}
                        >
                          <Icon
                            className="w-4 h-4 mb-1.5"
                            style={{
                              color: active ? 'var(--brand-accent)' : 'var(--sr-text-secondary)',
                            }}
                          />
                          <span className="text-sm font-semibold text-[var(--sr-text)] block">
                            {opt.title}
                          </span>
                          <span className="text-xs text-[var(--sr-text-muted)]">
                            {opt.subtitle}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {error && (
                <div
                  className="p-3 text-xs font-medium text-[var(--sr-text)]"
                  style={{
                    borderRadius: 'var(--sr-radius-control)',
                    backgroundColor: 'var(--sr-danger-soft)',
                    border: '1px solid var(--brand-accent-border)',
                  }}
                >
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="sr-btn-primary w-full h-11 text-sm font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-50"
              >
                {loading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Creating room...
                  </>
                ) : (
                  <>
                    Create Room
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>
            </form>
          ) : (
            <div className="space-y-6">
              <div>
                <p className="text-xs font-semibold text-[var(--sr-success)]">Room ready</p>
                <h1 className="text-2xl font-display font-bold text-[var(--sr-text)] mt-1">
                  {created.room.roomName}
                </h1>
                <p className="text-sm text-[var(--sr-text-secondary)] mt-1">
                  Share this four-character code or invitation link with friends.
                </p>
              </div>

              <div className="sr-surface-subtle sr-dot-accent p-5 text-center space-y-1.5">
                <span className="text-xs text-[var(--sr-text-muted)] block">Room Code</span>
                <p className="text-4xl font-mono font-bold tracking-[0.28em] text-[var(--brand-accent)] pl-2">
                  {created.room.roomCode}
                </p>
              </div>

              <div className="flex items-center gap-2">
                <input
                  type="text"
                  readOnly
                  value={inviteUrl}
                  aria-label="Invitation link"
                  className="sr-input flex-1 min-w-0 h-10 px-3 text-xs font-mono"
                />
                <button
                  type="button"
                  onClick={handleCopyLink}
                  className="sr-btn-secondary h-10 px-3.5 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  {copied ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-[var(--sr-success)]" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      Copy link
                    </>
                  )}
                </button>
              </div>

              <button
                type="button"
                onClick={() => onEnterRoom(created)}
                className="sr-btn-primary w-full h-11 text-sm font-semibold inline-flex items-center justify-center gap-2"
              >
                Enter Watch Room
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>
      </main>

      <footer className="w-full">
        <div className="max-w-5xl mx-auto px-4 sm:px-8 py-5 flex items-center justify-center text-xs text-[var(--sr-text-muted)]">
          <span>© basil creativity</span>
        </div>
      </footer>
    </div>
  );
}
