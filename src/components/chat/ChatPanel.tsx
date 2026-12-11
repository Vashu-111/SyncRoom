import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  BarChart3,
  Check,
  Clock,
  CornerDownRight,
  Navigation,
  Plus,
  Radio,
  Send,
  Smile,
  Trash2,
  X,
} from 'lucide-react';
import { formatTimestamp } from '../../utils/urlParser.ts';
import type { ChatMessage, MediaSource, RoomPoll, VideoComment } from '../../types/syncroom.ts';

interface ChatPanelProps {
  messages: ChatMessage[];
  comments: VideoComment[];
  polls: RoomPoll[];
  mediaSource: MediaSource;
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
  onCreatePoll: (question: string, options: string[]) => void;
  onVotePoll: (pollId: string, optionId: string) => void;
  onClosePoll: (pollId: string) => void;
  onJumpLocal: (timestamp: number) => void;
  onHostSeekEveryone: (timestamp: number) => void;
  onRequestHostSeek: (timestamp: number, note: string) => void;
  onClearChat: () => void;
}

type UnifiedFeedItem =
  | { kind: 'chat'; sortTs: number; data: ChatMessage }
  | { kind: 'timestamp'; sortTs: number; data: VideoComment }
  | { kind: 'poll'; sortTs: number; data: RoomPoll };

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
  polls,
  mediaSource,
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
  onCreatePoll,
  onVotePoll,
  onClosePoll,
  onJumpLocal,
  onHostSeekEveryone,
  onRequestHostSeek,
  onClearChat,
}: ChatPanelProps) {
  const [draft, setDraft] = useState('');
  const [replyTarget, setReplyTarget] = useState<ChatMessage | null>(null);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [attachTimestamp, setAttachTimestamp] = useState(false);
  const [feedFilter, setFeedFilter] = useState<'all' | 'timestamps' | 'polls'>('all');

  // Inline Poll Creator state
  const [showPollCreator, setShowPollCreator] = useState(false);
  const [pollQuestion, setPollQuestion] = useState('');
  const [pollOptions, setPollOptions] = useState<string[]>(['', '']);
  const [pollError, setPollError] = useState<string | null>(null);

  const scrollEndRef = useRef<HTMLDivElement | null>(null);
  const isMusic = mediaSource === 'youtube_music';
  const mediaNoun = isMusic ? 'song' : 'video';

  // Turn off timestamp toggle automatically if room clears media
  useEffect(() => {
    if (!currentMediaId && attachTimestamp) {
      setAttachTimestamp(false);
    }
  }, [currentMediaId, attachTimestamp]);

  // Reset filter cleanly if filtered category becomes empty
  useEffect(() => {
    if (feedFilter === 'timestamps' && comments.length === 0) setFeedFilter('all');
    if (feedFilter === 'polls' && polls.length === 0) setFeedFilter('all');
  }, [feedFilter, comments.length, polls.length]);

  // Unified chronological stream of chat messages + timestamped moments + live polls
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

    if (feedFilter === 'polls') {
      return [...polls]
        .sort((a, b) => (Date.parse(a.createdAt) || 0) - (Date.parse(b.createdAt) || 0))
        .map((p) => ({
          kind: 'poll' as const,
          sortTs: Date.parse(p.createdAt) || 0,
          data: p,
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
      ...polls.map((p) => ({
        kind: 'poll' as const,
        sortTs: Date.parse(p.createdAt) || 0,
        data: p,
      })),
    ];

    combined.sort((a, b) => a.sortTs - b.sortTs);
    return combined;
  }, [messages, comments, polls, feedFilter]);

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

  const handleCreatePollSubmit = (e: FormEvent) => {
    e.preventDefault();
    const q = pollQuestion.trim();
    const opts = pollOptions.map((o) => o.trim()).filter(Boolean);
    const uniqueOpts = Array.from(new Set(opts.map((o) => o.toLowerCase())));
    if (q.length < 2) {
      setPollError('Enter a poll question.');
      return;
    }
    if (opts.length < 2 || uniqueOpts.length < 2) {
      setPollError('Add at least 2 distinct options.');
      return;
    }
    onCreatePoll(q, opts);
    setPollQuestion('');
    setPollOptions(['', '']);
    setPollError(null);
    setShowPollCreator(false);
  };

  const hasFilters = comments.length > 0 || polls.length > 0;
  const showTopToolbar = hasFilters || (isHost && messages.length > 0);

  return (
    <div className="flex flex-col h-full min-h-0">
      {showTopToolbar && (
        <div className="flex items-center justify-between gap-2 px-3.5 py-2 border-b sr-divider text-xs shrink-0">
          {hasFilters ? (
            <div
              className="inline-flex items-center p-0.5 overflow-x-auto"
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
              {comments.length > 0 && (
                <button
                  type="button"
                  onClick={() => setFeedFilter('timestamps')}
                  className="h-6 px-2.5 text-[11px] font-semibold inline-flex items-center gap-1 transition-colors whitespace-nowrap"
                  style={{
                    borderRadius: 'calc(var(--sr-radius-control) - 3px)',
                    backgroundColor:
                      feedFilter === 'timestamps' ? 'var(--sr-surface)' : 'transparent',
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
              )}
              {polls.length > 0 && (
                <button
                  type="button"
                  onClick={() => setFeedFilter('polls')}
                  className="h-6 px-2.5 text-[11px] font-semibold inline-flex items-center gap-1 transition-colors whitespace-nowrap"
                  style={{
                    borderRadius: 'calc(var(--sr-radius-control) - 3px)',
                    backgroundColor: feedFilter === 'polls' ? 'var(--sr-surface)' : 'transparent',
                    color:
                      feedFilter === 'polls'
                        ? 'var(--brand-accent)'
                        : 'var(--sr-text-secondary)',
                  }}
                >
                  <BarChart3 className="w-3 h-3" />
                  <span>Polls</span>
                  <span className="font-mono text-[10px] tabular-nums">{polls.length}</span>
                </button>
              )}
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

      {/* Unified Scrollable Chat, Timestamp & Poll Feed */}
      <div className="flex-1 overflow-y-auto px-4 py-3 space-y-3 min-h-0">
        {feedItems.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center py-10 px-4">
            <p className="text-sm font-semibold text-[var(--sr-text)]">
              {feedFilter === 'timestamps'
                ? 'No timestamped messages yet'
                : feedFilter === 'polls'
                  ? 'No polls yet'
                  : 'Room chat is quiet'}
            </p>
            <p className="text-xs text-[var(--sr-text-muted)] mt-1 max-w-[250px] leading-relaxed">
              {feedFilter === 'timestamps'
                ? `Toggle the clock button below to attach the live ${mediaNoun} timestamp to any message.`
                : feedFilter === 'polls'
                  ? 'Tap the poll button below to start a quick live vote in chat.'
                  : `Chat with everyone, toggle the clock icon to attach a ${mediaNoun} timestamp, or launch a live poll.`}
            </p>
          </div>
        ) : (
          feedItems.map((entry) => {
            if (entry.kind === 'poll') {
              const poll = entry.data;
              const totalVotes = poll.options.reduce((sum, opt) => sum + opt.voterIds.length, 0);
              const canClose =
                !poll.isClosed && (isHost || poll.creatorParticipantId === selfParticipantId);

              return (
                <div
                  key={`poll-${poll.id}`}
                  className="p-3 space-y-2.5"
                  style={{
                    borderRadius: 'var(--sr-radius-control)',
                    backgroundColor: 'var(--sr-surface-2)',
                    border: '1px solid var(--sr-border)',
                  }}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 text-[11px] text-[var(--sr-text-muted)] mb-0.5">
                        <BarChart3
                          className="w-3 h-3 shrink-0"
                          style={{ color: 'var(--brand-accent)' }}
                        />
                        <span className="font-semibold text-[var(--sr-text-secondary)] truncate">
                          {poll.creatorName}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span
                          className="font-semibold"
                          style={{
                            color: poll.isClosed
                              ? 'var(--sr-text-muted)'
                              : 'var(--brand-accent)',
                          }}
                        >
                          {poll.isClosed ? 'Closed' : 'Live poll'}
                        </span>
                      </div>
                      <p className="text-sm font-semibold text-[var(--sr-text)] leading-snug break-words">
                        {poll.question}
                      </p>
                    </div>
                    {canClose && (
                      <button
                        type="button"
                        onClick={() => onClosePoll(poll.id)}
                        className="text-[11px] font-semibold text-[var(--sr-text-muted)] hover:text-[var(--brand-accent)] transition-colors shrink-0"
                      >
                        End
                      </button>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    {poll.options.map((opt) => {
                      const votes = opt.voterIds.length;
                      const pct = totalVotes > 0 ? Math.round((votes / totalVotes) * 100) : 0;
                      const selected = opt.voterIds.includes(selfParticipantId);

                      return (
                        <button
                          key={opt.id}
                          type="button"
                          disabled={poll.isClosed}
                          onClick={() => onVotePoll(poll.id, opt.id)}
                          className="relative w-full text-left overflow-hidden px-3 py-2 text-xs transition-colors disabled:cursor-default"
                          style={{
                            borderRadius: 'calc(var(--sr-radius-control) - 4px)',
                            backgroundColor: 'var(--sr-surface)',
                            border: selected
                              ? '1px solid var(--brand-accent)'
                              : '1px solid var(--sr-border)',
                          }}
                        >
                          <div
                            aria-hidden="true"
                            className="absolute inset-y-0 left-0 transition-all duration-300"
                            style={{
                              width: `${pct}%`,
                              backgroundColor: selected
                                ? 'var(--brand-accent-soft)'
                                : 'var(--sr-surface-3)',
                              opacity: selected ? 1 : 0.55,
                            }}
                          />
                          <div className="relative z-10 flex items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-1.5 font-medium text-[var(--sr-text)] min-w-0">
                              {selected && (
                                <Check
                                  className="w-3.5 h-3.5 shrink-0"
                                  style={{ color: 'var(--brand-accent)' }}
                                />
                              )}
                              <span className="truncate">{opt.label}</span>
                            </span>
                            <span className="font-mono text-[11px] tabular-nums text-[var(--sr-text-secondary)] shrink-0">
                              {pct}%{votes > 0 ? ` (${votes})` : ''}
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  <div className="flex items-center justify-between text-[11px] text-[var(--sr-text-muted)]">
                    <span className="font-mono tabular-nums">
                      {totalVotes} {totalVotes === 1 ? 'vote' : 'votes'}
                    </span>
                    <span className="font-mono tabular-nums">{formatClock(poll.createdAt)}</span>
                  </div>
                </div>
              );
            }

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

      {/* Unified Composer with Toggleable Timestamp Attachment & Live Poll Creator */}
      <div
        className="p-3 border-t sr-divider space-y-2"
        style={{ backgroundColor: 'var(--sr-surface)' }}
      >
        {/* Inline Live Poll Composer */}
        {showPollCreator && (
          <form
            onSubmit={handleCreatePollSubmit}
            className="p-2.5 space-y-2"
            style={{
              borderRadius: 'var(--sr-radius-control)',
              backgroundColor: 'var(--sr-surface-2)',
              border: '1px solid var(--sr-border)',
            }}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--sr-text)]">
                <BarChart3 className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                Create a live poll
              </span>
              <button
                type="button"
                onClick={() => {
                  setShowPollCreator(false);
                  setPollError(null);
                }}
                aria-label="Close poll composer"
                className="text-[var(--sr-text-muted)] hover:text-[var(--sr-text)] p-0.5"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            <input
              type="text"
              value={pollQuestion}
              onChange={(e) => {
                setPollQuestion(e.target.value);
                setPollError(null);
              }}
              maxLength={140}
              placeholder="Ask the room a question..."
              className="sr-input w-full h-8 px-2.5 text-xs"
            />

            <div className="space-y-1.5">
              {pollOptions.map((opt, idx) => (
                <div key={idx} className="flex items-center gap-1.5">
                  <input
                    type="text"
                    value={opt}
                    onChange={(e) => {
                      const next = [...pollOptions];
                      next[idx] = e.target.value;
                      setPollOptions(next);
                      setPollError(null);
                    }}
                    maxLength={60}
                    placeholder={`Option ${idx + 1}`}
                    className="sr-input flex-1 min-w-0 h-8 px-2.5 text-xs"
                  />
                  {pollOptions.length > 2 && (
                    <button
                      type="button"
                      onClick={() => setPollOptions(pollOptions.filter((_, i) => i !== idx))}
                      aria-label={`Remove option ${idx + 1}`}
                      className="sr-btn-ghost w-7 h-7 flex items-center justify-center shrink-0"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>

            {pollError && <p className="text-[11px] font-medium text-[var(--sr-danger)]">{pollError}</p>}

            <div className="flex items-center justify-between gap-2 pt-0.5">
              {pollOptions.length < 5 ? (
                <button
                  type="button"
                  onClick={() => setPollOptions([...pollOptions, ''])}
                  className="sr-btn-ghost h-7 px-2 text-[11px] font-semibold inline-flex items-center gap-1"
                >
                  <Plus className="w-3 h-3" />
                  Add option
                </button>
              ) : (
                <span className="text-[11px] text-[var(--sr-text-muted)]">Max 5 options</span>
              )}
              <button
                type="submit"
                className="sr-btn-primary h-7 px-3 text-xs font-semibold whitespace-nowrap"
              >
                Post Poll
              </button>
            </div>
          </form>
        )}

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
              <span>Attaching {mediaNoun} timestamp</span>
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
          {/* Toggleable Timestamp Attachment Button (works in both Video Mode & Music Mode) */}
          <button
            type="button"
            disabled={!canSendTimestamp}
            onClick={() => {
              setAttachTimestamp((v) => {
                const next = !v;
                if (next) {
                  setReplyTarget(null);
                  setShowPollCreator(false);
                }
                return next;
              });
            }}
            title={
              !currentMediaId
                ? `Load a ${mediaNoun} to tag messages with a timestamp`
                : attachTimestamp
                  ? `Timestamp attached (@${formatTimestamp(liveTime)}) — click to send normal chat`
                  : `Attach live ${mediaNoun} timestamp (@${formatTimestamp(liveTime)})`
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

          {/* Toggleable Poll Creator Button */}
          <button
            type="button"
            disabled={!canSendChat}
            onClick={() => {
              setShowPollCreator((v) => {
                const next = !v;
                if (next) {
                  setShowEmojiPicker(false);
                  setAttachTimestamp(false);
                }
                return next;
              });
            }}
            title="Create a live poll in chat"
            aria-label="Create poll"
            aria-pressed={showPollCreator}
            className="sr-btn-icon h-10 w-10 flex items-center justify-center disabled:opacity-35 shrink-0"
            style={
              showPollCreator
                ? {
                    backgroundColor: 'var(--brand-accent-soft)',
                    borderColor: 'var(--brand-accent)',
                    color: 'var(--brand-accent)',
                  }
                : undefined
            }
          >
            <BarChart3 className="w-4 h-4" />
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
