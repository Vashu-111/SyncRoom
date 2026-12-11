import { Crown, ListMusic, MicOff, Shield, UserMinus, Volume2 } from 'lucide-react';
import { formatTimestamp } from '../../utils/urlParser.ts';
import type { HostRequestItem, Participant } from '../../types/syncroom.ts';

interface ParticipantsPanelProps {
  participants: Participant[];
  selfParticipantId: string;
  isHost: boolean;
  hostRequests: HostRequestItem[];
  onTransferHost: (participantId: string) => void;
  onToggleQueueAccess: (participantId: string, allow: boolean) => void;
  onToggleMute: (participantId: string, isMuted: boolean) => void;
  onKick: (participantId: string) => void;
  onApproveSeekRequest: (req: HostRequestItem) => void;
  onDismissRequest: (id: string) => void;
}

export function ParticipantsPanel({
  participants,
  selfParticipantId,
  isHost,
  hostRequests,
  onTransferHost,
  onToggleQueueAccess,
  onToggleMute,
  onKick,
  onApproveSeekRequest,
  onDismissRequest,
}: ParticipantsPanelProps) {
  const sorted = [...participants].sort((a, b) => {
    if (a.isHost !== b.isHost) return a.isHost ? -1 : 1;
    if (a.isOnline !== b.isOnline) return a.isOnline ? -1 : 1;
    return a.displayName.localeCompare(b.displayName);
  });

  const onlineCount = participants.filter((p) => p.isOnline).length;

  return (
    <div className="flex flex-col h-full min-h-0">
      <div className="px-4 py-2.5 border-b sr-divider flex items-center justify-between text-xs text-[var(--sr-text-muted)]">
        <span className="tabular-nums font-medium text-[var(--sr-text)]">
          {onlineCount} connected
        </span>
        <span className="tabular-nums">{participants.length} total</span>
      </div>

      {/* Host Incoming Requests Queue */}
      {isHost && hostRequests.length > 0 && (
        <div
          className="px-4 py-3 border-b sr-divider space-y-2"
          style={{ backgroundColor: 'var(--brand-accent-soft)' }}
        >
          <p className="text-xs font-semibold text-[var(--sr-text)]">Participant Requests</p>
          {hostRequests.map((req) => (
            <div
              key={req.id}
              className="p-2.5 flex items-center justify-between gap-2"
              style={{
                borderRadius: 'var(--sr-radius-control)',
                backgroundColor: 'var(--sr-surface)',
                border: '1px solid var(--sr-border)',
              }}
            >
              <div className="min-w-0">
                <p className="text-xs text-[var(--sr-text)] truncate">
                  <span className="font-semibold">{req.fromName}</span>{' '}
                  {req.type === 'queue_add' ? (
                    'suggested a link'
                  ) : (
                    <>
                      requested seek to{' '}
                      <span
                        className="font-mono font-semibold"
                        style={{ color: 'var(--brand-accent)' }}
                      >
                        {formatTimestamp(req.timestamp ?? 0)}
                      </span>
                    </>
                  )}
                </p>
                {req.note && (
                  <p className="text-[11px] text-[var(--sr-text-muted)] truncate mt-0.5">
                    {req.note}
                  </p>
                )}
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => onApproveSeekRequest(req)}
                  className="sr-btn-primary px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap"
                >
                  Approve
                </button>
                <button
                  type="button"
                  onClick={() => onDismissRequest(req.id)}
                  className="sr-btn-secondary px-2 py-1 text-[11px]"
                >
                  Ignore
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Participant List */}
      <div className="flex-1 overflow-y-auto divide-y sr-divider">
        {sorted.map((p) => {
          const isSelf = p.id === selfParticipantId;
          const hasQueueAccess = Boolean(!p.isHost && p.canEditQueue);
          return (
            <div key={p.id} className="px-4 py-3 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div
                  className="w-8 h-8 flex items-center justify-center text-xs font-bold shrink-0"
                  style={{
                    borderRadius: 'var(--sr-radius-control)',
                    backgroundColor: p.isHost ? 'var(--brand-accent-soft)' : 'var(--sr-surface-2)',
                    color: p.isHost ? 'var(--brand-accent)' : 'var(--sr-text)',
                    border: p.isHost
                      ? '1px solid var(--brand-accent-border)'
                      : '1px solid var(--sr-border)',
                  }}
                >
                  {p.displayName.slice(0, 2).toUpperCase()}
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="text-sm font-semibold text-[var(--sr-text)] truncate">
                      {p.displayName}
                    </span>
                    {isSelf && (
                      <span className="text-xs text-[var(--sr-text-muted)] shrink-0">(You)</span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-[var(--sr-text-secondary)]">
                    {p.isHost ? (
                      <span
                        className="inline-flex items-center gap-1 font-medium"
                        style={{ color: 'var(--brand-accent)' }}
                      >
                        <Crown className="w-3 h-3" />
                        Host
                      </span>
                    ) : hasQueueAccess ? (
                      <span
                        className="inline-flex items-center gap-1 font-medium"
                        style={{ color: 'var(--brand-accent)' }}
                      >
                        <ListMusic className="w-3 h-3" />
                        Queue DJ
                      </span>
                    ) : (
                      <span>Participant</span>
                    )}
                    <span aria-hidden="true">·</span>
                    <span
                      style={{
                        color: p.isOnline ? 'var(--sr-success)' : 'var(--sr-text-muted)',
                      }}
                    >
                      {p.isOnline ? 'Online' : 'Away'}
                    </span>
                    {p.isMuted && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span style={{ color: 'var(--sr-danger)' }}>Muted</span>
                      </>
                    )}
                  </div>
                </div>
              </div>

              {isHost && !isSelf && (
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => onToggleQueueAccess(p.id, !hasQueueAccess)}
                    title={
                      hasQueueAccess
                        ? 'Revoke queue editing access'
                        : 'Allow participant to add & manage queue'
                    }
                    aria-label={
                      hasQueueAccess
                        ? `Revoke queue access from ${p.displayName}`
                        : `Grant queue access to ${p.displayName}`
                    }
                    aria-pressed={hasQueueAccess}
                    className="sr-btn-icon w-8 h-8 flex items-center justify-center"
                    style={
                      hasQueueAccess
                        ? {
                            backgroundColor: 'var(--brand-accent-soft)',
                            color: 'var(--brand-accent)',
                            borderColor: 'var(--brand-accent-border)',
                          }
                        : undefined
                    }
                  >
                    <ListMusic className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onToggleMute(p.id, !p.isMuted)}
                    title={p.isMuted ? 'Unmute in chat' : 'Mute in chat'}
                    className="sr-btn-icon w-8 h-8 flex items-center justify-center"
                    style={
                      p.isMuted
                        ? {
                            backgroundColor: 'var(--brand-accent-soft)',
                            color: 'var(--brand-accent)',
                            borderColor: 'var(--brand-accent-border)',
                          }
                        : undefined
                    }
                  >
                    {p.isMuted ? (
                      <Volume2 className="w-3.5 h-3.5" />
                    ) : (
                      <MicOff className="w-3.5 h-3.5" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => onTransferHost(p.id)}
                    title="Transfer host role"
                    className="sr-btn-icon w-8 h-8 flex items-center justify-center"
                  >
                    <Shield className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onKick(p.id)}
                    title="Remove from room"
                    className="sr-btn-icon w-8 h-8 flex items-center justify-center hover:!text-[var(--sr-danger)]"
                  >
                    <UserMinus className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
