import { useEffect, useState, type FormEvent } from 'react';
import { ArrowLeft, ArrowRight, Loader2, Music2, Palette, Users, Video } from 'lucide-react';
import { BrandMark } from '../components/common/BrandMark.tsx';
import {
  fetchRoomInfo,
  joinRoom,
  type JoinRoomResponse,
  type RoomPreviewInfo,
} from '../services/roomService.ts';
import { normalizeRoomCode } from '../utils/validators.ts';

interface JoinRoomPageProps {
  initialCode?: string;
  defaultDisplayName: string;
  getSavedSessionToken?: (roomCode: string) => string | null;
  onBack: () => void;
  onOpenAppearance: () => void;
  onJoined: (joined: JoinRoomResponse) => void;
}

export function JoinRoomPage({
  initialCode = '',
  defaultDisplayName,
  getSavedSessionToken,
  onBack,
  onOpenAppearance,
  onJoined,
}: JoinRoomPageProps) {
  const [code, setCode] = useState(normalizeRoomCode(initialCode));
  const [displayName, setDisplayName] = useState(defaultDisplayName);
  const [preview, setPreview] = useState<RoomPreviewInfo | null>(null);
  const [checkingCode, setCheckingCode] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [joining, setJoining] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);

  useEffect(() => {
    const cleaned = normalizeRoomCode(code);
    if (cleaned.length !== 4) {
      setPreview(null);
      setPreviewError(null);
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setCheckingCode(true);
      setPreviewError(null);
      try {
        const info = await fetchRoomInfo(cleaned);
        if (!cancelled) {
          setPreview(info);
        }
      } catch (err) {
        if (!cancelled) {
          setPreview(null);
          setPreviewError(err instanceof Error ? err.message : 'Room not found.');
        }
      } finally {
        if (!cancelled) setCheckingCode(false);
      }
    }, 280);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [code]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const cleaned = normalizeRoomCode(code);
    if (cleaned.length !== 4) {
      setJoinError('Enter a valid 4-character room code.');
      return;
    }
    if (displayName.trim().length < 2) {
      setJoinError('Display name must be at least 2 characters.');
      return;
    }

    setJoining(true);
    setJoinError(null);
    try {
      const previousSessionToken = getSavedSessionToken?.(cleaned) ?? undefined;
      const res = await joinRoom({
        roomCode: cleaned,
        displayName: displayName.trim(),
        previousSessionToken,
      });
      onJoined(res);
    } catch (err) {
      setJoinError(err instanceof Error ? err.message : 'Could not join room.');
    } finally {
      setJoining(false);
    }
  };

  return (
    <div className="sr-page min-h-screen flex flex-col">
      <header className="sr-header w-full">
        <div className="max-w-5xl mx-auto px-4 sm:px-8 h-[52px] flex items-center justify-between gap-6">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-2 text-base font-display font-bold text-[var(--sr-text)] whitespace-nowrap shrink-0"
          >
            <BrandMark size={24} />
            SyncRoom
          </button>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onOpenAppearance}
              className="sr-btn-ghost h-8 px-2.5 text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Palette className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
              <span className="hidden sm:inline">Appearance</span>
            </button>
            <button
              type="button"
              onClick={onBack}
              className="sr-btn-ghost h-8 px-2.5 inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Home
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center px-4 py-10">
        <div className="sr-card w-full max-w-lg p-6 sm:p-8">
          <form onSubmit={handleSubmit} className="space-y-5">
            <div>
              <h1 className="text-2xl font-display font-bold text-[var(--sr-text)]">
                Join a SyncRoom
              </h1>
              <p className="text-sm text-[var(--sr-text-secondary)] mt-1">
                Enter the four-character invitation code and choose a display name.
              </p>
            </div>

            <div className="space-y-4">
              <div>
                <label
                  htmlFor="join-room-code"
                  className="block text-xs font-semibold text-[var(--sr-text-secondary)] mb-1.5"
                >
                  Room Code
                </label>
                <input
                  id="join-room-code"
                  type="text"
                  required
                  maxLength={4}
                  value={code}
                  onChange={(e) => {
                    setCode(normalizeRoomCode(e.target.value));
                    setJoinError(null);
                  }}
                  placeholder="A7K9"
                  className="sr-input w-full h-12 px-4 text-lg font-mono uppercase tracking-[0.28em] placeholder:tracking-normal"
                />
              </div>

              {checkingCode && (
                <div className="sr-surface-subtle p-3 flex items-center gap-2 text-xs text-[var(--sr-text-secondary)]">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--brand-accent)]" />
                  Checking room code...
                </div>
              )}

              {preview && !checkingCode && (
                <div
                  className="p-3.5 space-y-1"
                  style={{
                    borderRadius: 'var(--sr-radius-control)',
                    backgroundColor: 'var(--sr-success-soft)',
                    border: '1px solid var(--sr-success)',
                  }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-[var(--sr-text)] truncate">
                      {preview.roomName}
                    </span>
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--sr-success)] shrink-0 tabular-nums">
                      <Users className="w-3.5 h-3.5" />
                      {preview.participantCount} active
                    </span>
                  </div>
                  <div className="flex items-center gap-2 text-xs text-[var(--sr-text-secondary)]">
                    <span>Host: {preview.hostName}</span>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1">
                      {preview.mediaSource === 'youtube_music' ? (
                        <>
                          <Music2 className="w-3 h-3 text-[var(--brand-accent)]" />
                          Music Mode
                        </>
                      ) : (
                        <>
                          <Video className="w-3 h-3 text-[var(--brand-accent)]" />
                          Watch Room
                        </>
                      )}
                    </span>
                  </div>
                  {preview.currentMediaTitle && (
                    <p className="text-xs text-[var(--sr-text)] truncate pt-0.5 font-medium">
                      Playing: {preview.currentMediaTitle}
                    </p>
                  )}
                </div>
              )}

              {previewError && !checkingCode && (
                <div
                  className="p-3 text-xs font-medium text-[var(--sr-text)]"
                  style={{
                    borderRadius: 'var(--sr-radius-control)',
                    backgroundColor: 'var(--sr-warning-soft)',
                    border: '1px solid var(--sr-warning)',
                  }}
                >
                  {previewError}
                </div>
              )}

              <div>
                <label
                  htmlFor="join-display-name"
                  className="block text-xs font-semibold text-[var(--sr-text-secondary)] mb-1.5"
                >
                  Display Name
                </label>
                <input
                  id="join-display-name"
                  type="text"
                  required
                  minLength={2}
                  maxLength={28}
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="How should others see you?"
                  className="sr-input w-full h-11 px-3.5 text-sm"
                />
              </div>
            </div>

            {joinError && (
              <div
                className="p-3 text-xs font-medium text-[var(--sr-text)]"
                style={{
                  borderRadius: 'var(--sr-radius-control)',
                  backgroundColor: 'var(--sr-danger-soft)',
                  border: '1px solid var(--brand-accent-border)',
                }}
              >
                {joinError}
              </div>
            )}

            <button
              type="submit"
              disabled={joining || Boolean(previewError)}
              className="sr-btn-primary w-full h-11 text-sm font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-50"
            >
              {joining ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Joining & syncing playback...
                </>
              ) : (
                <>
                  Join Room
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>
          </form>
        </div>
      </main>
    </div>
  );
}
