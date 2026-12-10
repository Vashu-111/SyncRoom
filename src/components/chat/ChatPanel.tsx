import { useEffect, useRef, useState, type FormEvent } from 'react';
import { CornerDownRight, Send, Smile, Trash2, X } from 'lucide-react';
import type { ChatMessage } from '../../types/syncroom.ts';

interface ChatPanelProps {
  messages: ChatMessage[];
  selfParticipantId: string;
  hostParticipantId?: string | null;
  isHost: boolean;
  isMuted: boolean;
  allowChat: boolean;
  onSendMessage: (
    text: string,
    replyTo?: { id: string; authorName: string; message: string } | null,
  ) => void;
  onClearChat: () => void;
}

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
  selfParticipantId,
  hostParticipantId,
  isHost,
  isMuted,
  allowChat,
  onSendMessage,
  onClearChat,
}: ChatPanelProps) {
  const [draft, setDraft] = useState('');
  const [replyTarget, setReplyTarget] = useState<ChatMessage | null>(null);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const scrollEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  const canSend = (allowChat || isHost) && !isMuted;

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const cleaned = draft.trim();
    if (!cleaned || !canSend) return;
    onSendMessage(
      cleaned,
      replyTarget
        ? { id: replyTarget.id, authorName: replyTarget.authorName, message: replyTarget.message }
        : null,
    );
    setDraft('');
    setReplyTarget(null);
    setShowEmojiPicker(false);
  };

  return (
    <div className="flex flex-col h-full min-h-0">
      {isHost && messages.length > 0 && (
        <div className="flex items-center justify-between px-4 py-2 border-b sr-divider text-xs text-[var(--sr-text-muted)] shrink-0">
          <span className="tabular-nums font-mono">{messages.length} messages</span>
          <button
            type="button"
            onClick={onClearChat}
            className="inline-flex items-center gap-1.5 text-xs text-[var(--sr-text-secondary)] hover:text-[var(--brand-accent)] transition-colors whitespace-nowrap shrink-0"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Clear chat
          </button>
        </div>
      )}

      {/* Scrollable Chat History */}
      <div className="flex-1 overflow-y-auto px-4 py-3 space-y-3 min-h-0">
        {messages.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center py-10 px-4">
            <p className="text-sm font-semibold text-[var(--sr-text)]">Room chat is quiet</p>
            <p className="text-xs text-[var(--sr-text-muted)] mt-1 max-w-[230px] leading-relaxed">
              Say hello to everyone in the room. Chat stays separate from timestamped Moments.
            </p>
          </div>
        ) : (
          messages.map((msg) => {
            const isSelf = msg.participantId === selfParticipantId;
            const isHostMsg = Boolean(hostParticipantId && msg.participantId === hostParticipantId);
            return (
              <div key={msg.id} className="group flex flex-col gap-0.5">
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
                  {canSend && (
                    <button
                      type="button"
                      onClick={() => setReplyTarget(msg)}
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

      {/* Composer */}
      <div
        className="p-3 border-t sr-divider"
        style={{ backgroundColor: 'var(--sr-surface)' }}
      >
        {replyTarget && (
          <div className="sr-surface-subtle mb-2 flex items-center justify-between gap-2 px-2.5 py-1.5 text-xs">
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

        {showEmojiPicker && (
          <div className="mb-2 flex items-center gap-1 flex-wrap">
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

        <form onSubmit={handleSubmit} className="flex items-center gap-2">
          <button
            type="button"
            disabled={!canSend}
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
            maxLength={500}
            disabled={!canSend}
            placeholder={
              isMuted
                ? 'You are muted by the host'
                : !allowChat && !isHost
                  ? 'Chat is disabled by host'
                  : 'Message room...'
            }
            className="sr-input flex-1 min-w-0 h-10 px-3 text-sm disabled:opacity-50"
          />
          <button
            type="submit"
            disabled={!canSend || !draft.trim()}
            aria-label="Send message"
            className="sr-btn-primary h-10 px-3.5 text-sm font-semibold flex items-center justify-center gap-1.5 disabled:opacity-40 disabled:cursor-not-allowed shrink-0"
          >
            <Send className="w-4 h-4" />
          </button>
        </form>
      </div>
    </div>
  );
}
