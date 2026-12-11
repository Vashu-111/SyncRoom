import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Clock, CornerDownRight, Navigation, Radio, Send, Smile, Trash2, X } from 'lucide-react';
import { formatTimestamp } from '../../utils/urlParser.ts';
import type { ChatMessage, VideoComment } from '../../types/syncroom.ts';

interface ChatPanelProps {
  messages: ChatMessage[];
  comments: VideoComment[];
  currentMediaId: string | null;
  liveTime: number;
  selfParticipantId: string;
  hostParticipantId?: string | null;
  isHost: boolean;
  isMuted: boolean;
  allowChat: boolean;
  allowParticipantRequests: boolean;
  onSendMessage: (
    text: string,
    replyTo?: { id: string; authorName: string; message: string } | null,
  ) => void;
  onAddComment: (params: { mediaId: string; videoTimestamp: number; message: string }) => void;
  onJumpLocal: (timestamp: number) => void;
  onHostSeekEveryone: (timestamp: number) => void;
  onRequestHostSeek: (timestamp: number, note: string) => void;
  onClearChat: () => void;
}

type UnifiedFeedItem =
  | { kind: 'chat'; sortTs: number; data: ChatMessage }
  | { kind: 'timestamp'; sortTs: number; data: VideoComment };

const QUICK_EMOJIS = ['😂', '🔥', '❤️', '👏', '🎵', '💀', '🤯', '🙌'];

function formatClock(iso: string): string {
  try {
    const d = new Date(iso);
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

export function ChatPanel({
  messages,
  comments,
  currentMediaId,
  liveTime,
  selfParticipantId,
  hostParticipantId,
  isHost,
  isMuted,
  allowChat,
  allowParticipantRequests,
  onSendMessage,
  onAddComment,
  onJumpLocal,
  onHostSeekEveryone,
  onRequestHostSeek,
  onClearChat,
}: ChatPanelProps) {
  const [draft, setDraft] = useState('');
  const [replyTarget, setReplyTarget] = useState<ChatMessage | null>(null);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [attachTimestamp, setAttachTimestamp] = useState(false);
  const [feedFilter, setFeedFilter] = useState<'all' | 'timestamps'>('all');
  const scrollEndRef = useRef<HTMLDivElement | null>(null);

  // Turn off timestamp toggle automatically if room clears media
  useEffect(() => {
    if (!currentMediaId && attachTimestamp) {
      setAttachTimestamp(false);
    }
  }, [currentMediaId, attachTimestamp]);

  // Unified chronological stream of normal chat messages + timestamped chat moments
  const feedItems = useMemo<UnifiedFeedItem[]>(() => {
    if (feedFilter === 'timestamps') {
      return [...comments]
        .sort((a, b) => a.videoTimestamp - b.videoTimestamp)
        .map((c) => ({
          kind: 'timestamp' as const,
          sortTs: Date.parse(c.createdAt) || 0,
          data: c,
        }));
    }

    const combined: UnifiedFeedItem[] = [
      ...messages.map((m) => ({
        kind: 'chat' as const,
        sortTs: Date.parse(m.createdAt) || 0,
        data: m,
      })),
      ...comments.map((c) => ({
        kind: 'timestamp' as const,
        sortTs: Date.parse(c.createdAt) || 0,
        data: c,
      })),
    ];

    combined.sort((a, b) => a.sortTs - b.sortTs);
    return combined;
  }, [messages, comments, feedFilter]);

  useEffect(() => {
    if (feedFilter === 'all') {
      scrollEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [feedItems.length, feedFilter]);

  const canSendChat = (allowChat || isHost) && !isMuted;
  const canSendTimestamp = Boolean(currentMediaId) && !isMuted;
  const canSubmit = attachTimestamp ? canSendTimestamp : canSendChat;

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const cleaned = draft.trim();
    if (!cleaned || !canSubmit) return;

    if (attachTimestamp && currentMediaId) {
      onAddComment({
        mediaId: currentMediaId,
        videoTimestamp: Math.floor(liveTime * 10) / 10,
        message: cleaned,
      });
    } else {
      onSendMessage(
        cleaned,
        replyTarget
          ? { id: replyTarget.id, authorName: replyTarget.authorName, message: replyTarget.message }
          : null,
      );
    }

    setDraft('');
    setReplyTarget(null);
    setShowEmojiPicker(false);
  };

  const showTopToolbar = comments.length > 0 || (isHost && messages.length > 0);

  return (
    <div className="flex flex-col h-full min-h-0">
      {showTopToolbar && (
        <div className="flex items-center justify-between gap-2 px-3.5 py-2 border-b sr-divider text-xs shrink-0">
          {comments.length > 0 ? (
            <div
              className="inline-flex items-center p-0.5"
              style={{
                backgroundColor: 'var(--sr-surface-2)',
                borderRadius: 'var(--sr-radius-control)',
              }}
            >
              <button
                type="button"
                onClick={() => setFeedFilter('all')}
                className="h-6 px-2.5 text-[11px] font-semibold transition-colors whitespace-nowrap"
                style={{
                  borderRadius: 'calc(var(--sr-radius-control) - 3px)',
                  backgroundColor: feedFilter === 'all' ? 'var(--sr-surface)' : 'transparent',
                  color: feedFilter === 'all' ? 'var(--sr-text)' : 'var(--sr-text-secondary)',
                }}
              >
                All
              </button>
              <button
                type="button"
                onClick={() => setFeedFilter('timestamps')}
                className="h-6 px-2.5 text-[11px] font-semibold inline-flex items-center gap-1 transition-colors whitespace-nowrap"
                style={{
                  borderRadius: 'calc(var(--sr-radius-control) - 3px)',
                  backgroundColor: feedFilter === 'timestamps' ? 'var(--sr-surface)' : 'transparent',
                  color:
                    feedFilter === 'timestamps'
                      ? 'var(--brand-accent)'
                      : 'var(--sr-text-secondary)',
                }}
              >
                <Clock className="w-3 h-3" />
                <span>Timestamps</span>
                <span className="font-mono text-[10px] tabular-nums">{comments.length}</span>
              </button>
            </div>
          ) : (
            <span className="tabular-nums font-mono text-[var(--sr-text-muted)]">
              {messages.length} messages
            </span>
          )}

          {isHost && messages.length > 0 && (
            <button
              type="button"
              onClick={onClearChat}
              className="inline-flex items-center gap-1 text-[11px] text-[var(--sr-text-secondary)] hover:text-[var(--brand-accent)] transition-colors whitespace-nowrap shrink-0"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Clear
            </button>
          )}
        </div>
      )}

      {/* Unified Scrollable Chat & Timestamp Feed */}
      <div className="flex-1 overflow-y-auto px-4 py-3 space-y-3 min-h-0">
        {feedItems.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center py-10 px-4">
            <p className="text-sm font-semibold text-[var(--sr-text)]">
              {feedFilter === 'timestamps' ? 'No timestamped messages yet' : 'Room chat is quiet'}
            </p>
            <p className="text-xs text-[var(--sr-text-muted)] mt-1 max-w-[240px] leading-relaxed">
              {feedFilter === 'timestamps'
                ? 'Toggle the clock icon below to attach the live video timestamp to any chat message.'
                : 'Chat with everyone here, or toggle the clock button below to tag a message with the live video timestamp.'}
            </p>
          </div>
        ) : (
          feedItems.map((entry) => {
            if (entry.kind === 'timestamp') {
              const c = entry.data;
              const isNearCurrent = Math.abs(c.videoTimestamp - liveTime) <= 3;
              const isSelf = c.participantId === selfParticipantId;
              const isHostMsg = Boolean(hostParticipantId && c.participantId === hostParticipantId);
              return (
                <div
                  key={`ts-${c.id}`}
                  className="p-2.5 transition-colors"
                  style={{
                    borderRadius: 'var(--sr-radius-control)',
                    backgroundColor: isNearCurrent
                      ? 'var(--brand-accent-soft)'
                      : 'var(--sr-surface-2)',
                    border: isNearCurrent
                      ? '1px solid var(--brand-accent-border)'
                      : '1px solid var(--sr-border)',
                  }}
                >
                  <div className="flex items-center justify-between gap-2 mb-0.5">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <button
                        type="button"
                        onClick={() =>
                          isHost
                            ? onHostSeekEveryone(c.videoTimestamp)
                            : onJumpLocal(c.videoTimestamp)
                        }
                        title={
                          isHost
                            ? `Seek everyone to ${formatTimestamp(c.videoTimestamp)}`
                            : `Preview ${formatTimestamp(c.videoTimestamp)} locally`
                        }
                        className="inline-flex items-center gap-1 font-mono text-xs font-bold tabular-nums shrink-0 hover:underline"
                        style={{ color: 'var(--brand-accent)' }}
                      >
                        <Clock className="w-3 h-3 shrink-0" />
                        {formatTimestamp(c.videoTimestamp)}
                      </button>
                      <span className="text-[var(--sr-text-muted)]" aria-hidden="true">
                        ·
                      </span>
                      <span
                        className="text-xs font-semibold truncate"
                        style={{ color: isSelf ? 'var(--brand-accent)' : 'var(--sr-text)' }}
                      >
                        {c.authorName}
                      </span>
                      {isHostMsg && (
                        <span
                          className="text-[10px] font-semibold shrink-0"
                          style={{ color: 'var(--brand-accent)' }}
                        >
                          Host
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {isHost ? (
                        <button
                          type="button"
                          onClick={() => onHostSeekEveryone(c.videoTimestamp)}
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--sr-text-secondary)] hover:text-[var(--brand-accent)] transition-colors whitespace-nowrap"
                        >
                          <Radio className="w-3 h-3 text-[var(--brand-accent)]" />
                          Sync
                        </button>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => onJumpLocal(c.videoTimestamp)}
                            className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--sr-text-secondary)] hover:text-[var(--sr-text)] transition-colors whitespace-nowrap"
                          >
                            <Navigation className="w-3 h-3" />
                            Jump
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
                  <p className="text-sm text-[var(--sr-text)] leading-relaxed break-words whitespace-pre-wrap">
                    {c.message}
                  </p>
                </div>
              );
            }

            const msg = entry.data;
            const isSelf = msg.participantId === selfParticipantId;
            const isHostMsg = Boolean(hostParticipantId && msg.participantId === hostParticipantId);
            return (
              <div key={`msg-${msg.id}`} className="group flex flex-col gap-0.5">
                {msg.replyToAuthor && msg.replyToExcerpt && (
                  <div className="flex items-center gap-1.5 text-[11px] text-[var(--sr-text-muted)] pl-2 mb-0.5 truncate">
                    <CornerDownRight className="w-3 h-3 shrink-0" />
                    <span className="font-semibold text-[var(--sr-text-secondary)] shrink-0">
                      {msg.replyToAuthor}:
                    </span>
                    <span className="truncate">{msg.replyToExcerpt}</span>
                  </div>
                )}
                <div className="flex items-baseline justify-between gap-2">
                  <div className="flex items-baseline gap-1.5 min-w-0">
                    <span
                      className="text-xs font-semibold truncate"
                      style={{ color: isSelf ? 'var(--brand-accent)' : 'var(--sr-text)' }}
                    >
                      {msg.authorName}
                    </span>
                    {isHostMsg && (
                      <span
                        className="text-[10px] font-semibold shrink-0"
                        style={{ color: 'var(--brand-accent)' }}
                      >
                        Host
                      </span>
                    )}
                    <span className="text-[11px] text-[var(--sr-text-muted)] font-mono tabular-nums shrink-0">
                      {formatClock(msg.createdAt)}
                    </span>
                  </div>
                  {canSendChat && (
                    <button
                      type="button"
                      onClick={() => {
                        setAttachTimestamp(false);
                        setReplyTarget(msg);
                      }}
                      className="opacity-0 group-hover:opacity-100 focus:opacity-100 text-[11px] text-[var(--sr-text-muted)] hover:text-[var(--sr-text)] transition-opacity shrink-0"
                    >
                      Reply
                    </button>
                  )}
                </div>
                <p className="text-sm text-[var(--sr-text-secondary)] leading-relaxed break-words whitespace-pre-wrap">
                  {msg.message}
                </p>
              </div>
            );
          })
        )}
        <div ref={scrollEndRef} />
      </div>

      {/* Unified Composer with Toggleable Timestamp Attachment */}
      <div
        className="p-3 border-t sr-divider space-y-2"
        style={{ backgroundColor: 'var(--sr-surface)' }}
      >
        {replyTarget && !attachTimestamp && (
          <div className="sr-surface-subtle flex items-center justify-between gap-2 px-2.5 py-1.5 text-xs">
            <div className="truncate text-[var(--sr-text-secondary)]">
              Replying to{' '}
              <span className="text-[var(--sr-text)] font-semibold">{replyTarget.authorName}</span>:{' '}
              {replyTarget.message}
            </div>
            <button
              type="button"
              onClick={() => setReplyTarget(null)}
              className="text-[var(--sr-text-muted)] hover:text-[var(--sr-text)] p-0.5 shrink-0"
              aria-label="Cancel reply"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {attachTimestamp && currentMediaId && (
          <div
            className="flex items-center justify-between gap-2 px-2.5 py-1.5 text-xs"
            style={{
              borderRadius: 'var(--sr-radius-control)',
              backgroundColor: 'var(--brand-accent-soft)',
              border: '1px solid var(--brand-accent-border)',
            }}
          >
            <span className="inline-flex items-center gap-1.5 text-[var(--sr-text)] font-medium truncate">
              <Clock className="w-3.5 h-3.5 text-[var(--brand-accent)] shrink-0" />
              <span>Attaching live timestamp</span>
              <span className="font-mono font-bold tabular-nums text-[var(--brand-accent)]">
                @{formatTimestamp(liveTime)}
              </span>
            </span>
            <button
              type="button"
              onClick={() => setAttachTimestamp(false)}
              className="text-[var(--sr-text-secondary)] hover:text-[var(--sr-text)] p-0.5 shrink-0"
              aria-label="Remove timestamp attachment"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {showEmojiPicker && (
          <div className="flex items-center gap-1 flex-wrap">
            {QUICK_EMOJIS.map((em) => (
              <button
                key={em}
                type="button"
                onClick={() => setDraft((prev) => `${prev}${em}`)}
                className="sr-btn-icon w-8 h-8 text-sm flex items-center justify-center"
              >
                {em}
              </button>
            ))}
          </div>
        )}

        <form onSubmit={handleSubmit} className="flex items-center gap-1.5">
          {/* Toggleable Timestamp Attachment Button */}
          <button
            type="button"
            disabled={!canSendTimestamp}
            onClick={() => {
              setAttachTimestamp((v) => {
                const next = !v;
                if (next) setReplyTarget(null);
                return next;
              });
            }}
            title={
              !currentMediaId
                ? 'Load a video to tag messages with a timestamp'
                : attachTimestamp
                  ? `Timestamp attached (@${formatTimestamp(liveTime)}) — click to send normal chat`
                  : `Attach live timestamp (@${formatTimestamp(liveTime)}) to this message`
            }
            aria-label="Toggle timestamp attachment"
            aria-pressed={attachTimestamp}
            className="sr-btn-icon h-10 px-2.5 inline-flex items-center justify-center gap-1 disabled:opacity-35 shrink-0"
            style={
              attachTimestamp
                ? {
                    backgroundColor: 'var(--brand-accent-soft)',
                    borderColor: 'var(--brand-accent)',
                    color: 'var(--brand-accent)',
                  }
                : undefined
            }
          >
            <Clock className="w-4 h-4 shrink-0" />
            {attachTimestamp && (
              <span className="font-mono text-[11px] font-bold tabular-nums">
                {formatTimestamp(liveTime)}
              </span>
            )}
          </button>

          <button
            type="button"
            disabled={!canSubmit}
            onClick={() => setShowEmojiPicker((v) => !v)}
            aria-label="Insert emoji"
            className="sr-btn-icon h-10 w-10 flex items-center justify-center disabled:opacity-40 shrink-0"
          >
            <Smile className="w-4 h-4" />
          </button>

          <input
            type="text"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            maxLength={attachTimestamp ? 320 : 500}
            disabled={!canSubmit}
            placeholder={
              isMuted
                ? 'You are muted by the host'
                : attachTimestamp
                  ? `Note at ${formatTimestamp(liveTime)}...`
                  : !allowChat && !isHost
                    ? 'Chat is disabled by host'
                    : 'Message room...'
            }
            className="sr-input flex-1 min-w-0 h-10 px-3 text-sm disabled:opacity-50"
          />

          <button
            type="submit"
            disabled={!canSubmit || !draft.trim()}
            aria-label={attachTimestamp ? 'Send timestamped message' : 'Send message'}
            className="sr-btn-primary h-10 px-3.5 text-sm font-semibold flex items-center justify-center gap-1.5 disabled:opacity-40 disabled:cursor-not-allowed shrink-0"
          >
            <Send className="w-4 h-4" />
          </button>
        </form>
      </div>
    </div>
  );
}
