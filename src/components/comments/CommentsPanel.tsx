import { useState, type FormEvent } from 'react';
import { Clock, MessageSquarePlus, Navigation, Radio } from 'lucide-react';
import { formatTimestamp } from '../../utils/urlParser.ts';
import type { VideoComment } from '../../types/syncroom.ts';

interface CommentsPanelProps {
  comments: VideoComment[];
  currentMediaId: string | null;
  liveTime: number;
  isHost: boolean;
  isMuted: boolean;
  allowParticipantRequests: boolean;
  onAddComment: (params: { mediaId: string; videoTimestamp: number; message: string }) => void;
  onJumpLocal: (timestamp: number) => void;
  onHostSeekEveryone: (timestamp: number) => void;
  onRequestHostSeek: (timestamp: number, note: string) => void;
}

export function CommentsPanel({
  comments,
  currentMediaId,
  liveTime,
  isHost,
  isMuted,
  allowParticipantRequests,
  onAddComment,
  onJumpLocal,
  onHostSeekEveryone,
  onRequestHostSeek,
}: CommentsPanelProps) {
  const [draft, setDraft] = useState('');

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const cleaned = draft.trim();
    if (!cleaned || !currentMediaId || isMuted) return;
    onAddComment({
      mediaId: currentMediaId,
      videoTimestamp: Math.floor(liveTime * 10) / 10,
      message: cleaned,
    });
    setDraft('');
  };

  return (
    <div className="flex flex-col h-full min-h-0">
      <div className="px-4 py-2.5 border-b sr-divider flex items-center justify-between text-xs text-[var(--sr-text-muted)]">
        <span>Pinned to current video timeline</span>
        <span className="font-mono font-semibold tabular-nums text-[var(--sr-text)]">
          {formatTimestamp(liveTime)}
        </span>
      </div>

      {/* Chronological comments list */}
      <div className="flex-1 overflow-y-auto px-4 py-3 space-y-2.5 min-h-0">
        {!currentMediaId ? (
          <div className="h-full flex flex-col items-center justify-center text-center py-10 px-4">
            <Clock className="w-5 h-5 text-[var(--sr-text-muted)] mb-2" />
            <p className="text-sm font-semibold text-[var(--sr-text)]">No active video</p>
            <p className="text-xs text-[var(--sr-text-muted)] mt-1 max-w-[230px]">
              Load a YouTube video or track to attach comments to exact playback moments.
            </p>
          </div>
        ) : comments.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center py-10 px-4">
            <MessageSquarePlus className="w-5 h-5 text-[var(--sr-text-muted)] mb-2" />
            <p className="text-sm font-semibold text-[var(--sr-text)]">
              No timestamped moments yet
            </p>
            <p className="text-xs text-[var(--sr-text-muted)] mt-1 max-w-[240px] leading-relaxed">
              Pin a note to the exact second you are watching. Moments persist for this video in your room.
            </p>
          </div>
        ) : (
          comments.map((c) => {
            const isNearCurrent = Math.abs(c.videoTimestamp - liveTime) <= 3;
            return (
              <div
                key={c.id}
                className="p-3 transition-colors"
                style={{
                  borderRadius: 'var(--sr-radius-control)',
                  backgroundColor: isNearCurrent ? 'var(--brand-accent-soft)' : 'var(--sr-surface-2)',
                  border: isNearCurrent
                    ? '1px solid var(--brand-accent-border)'
                    : '1px solid var(--sr-border)',
                }}
              >
                <div className="flex items-center justify-between gap-2 mb-1">
                  <div className="flex items-center gap-2 min-w-0">
                    <button
                      type="button"
                      onClick={() =>
                        isHost
                          ? onHostSeekEveryone(c.videoTimestamp)
                          : onJumpLocal(c.videoTimestamp)
                      }
                      title={
                        isHost
                          ? `Seek room to ${formatTimestamp(c.videoTimestamp)}`
                          : `Preview ${formatTimestamp(c.videoTimestamp)} locally`
                      }
                      className="font-mono text-xs font-bold tabular-nums shrink-0 hover:underline"
                      style={{ color: 'var(--brand-accent)' }}
                    >
                      {formatTimestamp(c.videoTimestamp)}
                    </button>
                    <span className="text-[var(--sr-text-muted)]" aria-hidden="true">
                      ·
                    </span>
                    <span className="text-xs font-semibold text-[var(--sr-text)] truncate">
                      {c.authorName}
                    </span>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {isHost ? (
                      <button
                        type="button"
                        onClick={() => onHostSeekEveryone(c.videoTimestamp)}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--sr-text-secondary)] hover:text-[var(--brand-accent)] transition-colors whitespace-nowrap"
                      >
                        <Radio className="w-3 h-3 text-[var(--brand-accent)]" />
                        Sync all
                      </button>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => onJumpLocal(c.videoTimestamp)}
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--sr-text-secondary)] hover:text-[var(--sr-text)] transition-colors whitespace-nowrap"
                        >
                          <Navigation className="w-3 h-3" />
                          Preview
                        </button>
                        {allowParticipantRequests && (
                          <button
                            type="button"
                            onClick={() => onRequestHostSeek(c.videoTimestamp, c.message)}
                            className="text-[11px] font-semibold text-[var(--brand-accent)] hover:underline transition-colors whitespace-nowrap"
                          >
                            Ask host
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </div>
                <p className="text-sm text-[var(--sr-text-secondary)] leading-relaxed break-words">
                  {c.message}
                </p>
              </div>
            );
          })
        )}
      </div>

      {/* Add Timestamped Comment Form */}
      <form
        onSubmit={handleSubmit}
        className="p-3 border-t sr-divider space-y-2"
        style={{ backgroundColor: 'var(--sr-surface)' }}
      >
        <div className="flex items-center justify-between text-[11px] text-[var(--sr-text-muted)]">
          <span>Attach moment at live position</span>
          <span
            className="font-mono font-semibold tabular-nums"
            style={{ color: 'var(--brand-accent)' }}
          >
            @{formatTimestamp(liveTime)}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <input
            type="text"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            maxLength={320}
            disabled={!currentMediaId || isMuted}
            placeholder={
              !currentMediaId
                ? 'Load a video first...'
                : isMuted
                  ? 'You are muted by the host'
                  : 'Comment on this moment...'
            }
            className="sr-input flex-1 min-w-0 h-10 px-3 text-sm disabled:opacity-50"
          />
          <button
            type="submit"
            disabled={!currentMediaId || isMuted || !draft.trim()}
            className="sr-btn-secondary h-10 px-3.5 text-xs font-semibold whitespace-nowrap shrink-0 disabled:opacity-40 disabled:cursor-not-allowed"
          >
            Pin moment
          </button>
        </div>
      </form>
    </div>
  );
}
