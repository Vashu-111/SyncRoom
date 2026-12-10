import { useEffect, useState, type FormEvent } from 'react';
import { AlertTriangle, X } from 'lucide-react';
import type { RoomSettings } from '../../types/syncroom.ts';

interface RoomSettingsModalProps {
  open: boolean;
  roomName: string;
  roomCode: string;
  settings: RoomSettings;
  isHost: boolean;
  onClose: () => void;
  onSave: (patch: Partial<RoomSettings> & { roomName?: string }) => void;
  onCloseRoom: () => void;
}

export function RoomSettingsModal({
  open,
  roomName,
  roomCode,
  settings,
  isHost,
  onClose,
  onSave,
  onCloseRoom,
}: RoomSettingsModalProps) {
  const [name, setName] = useState(roomName);
  const [allowChat, setAllowChat] = useState(settings.allowChat);
  const [allowReactions, setAllowReactions] = useState(settings.allowReactions);
  const [allowParticipantRequests, setAllowParticipantRequests] = useState(
    settings.allowParticipantRequests,
  );
  const [lyricsEnabled, setLyricsEnabled] = useState(settings.lyricsEnabled);
  const [defaultCaptionLang, setDefaultCaptionLang] = useState<string>(
    settings.defaultCaptionLang ?? '',
  );
  const [maxParticipants, setMaxParticipants] = useState(settings.maxParticipants);
  const [confirmEnd, setConfirmEnd] = useState(false);

  useEffect(() => {
    if (open) {
      setName(roomName);
      setAllowChat(settings.allowChat);
      setAllowReactions(settings.allowReactions);
      setAllowParticipantRequests(settings.allowParticipantRequests);
      setLyricsEnabled(settings.lyricsEnabled);
      setDefaultCaptionLang(settings.defaultCaptionLang ?? '');
      setMaxParticipants(settings.maxParticipants);
      setConfirmEnd(false);
    }
  }, [open, roomName, settings]);

  if (!open) return null;

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!isHost) {
      onClose();
      return;
    }
    onSave({
      roomName: name.trim() || roomName,
      allowChat,
      allowReactions,
      allowParticipantRequests,
      lyricsEnabled,
      defaultCaptionLang: defaultCaptionLang.trim() ? defaultCaptionLang.trim() : null,
      maxParticipants,
    });
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Room Settings"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/65 backdrop-blur-[2px]"
    >
      <div className="sr-dialog w-full max-w-md max-h-[90vh] flex flex-col overflow-hidden">
        <div className="px-5 py-4 border-b sr-divider flex items-center justify-between shrink-0">
          <div>
            <h2 className="text-base font-display font-bold text-[var(--sr-text)]">
              Room Settings
            </h2>
            <p className="text-xs text-[var(--sr-text-secondary)] mt-0.5">
              Code <span className="font-mono font-semibold text-[var(--brand-accent)]">{roomCode}</span>
              {!isHost && ' · View only (Host permissions required)'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close room settings"
            className="sr-btn-icon w-8 h-8 flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4 overflow-y-auto">
          <div>
            <label className="block text-xs font-semibold text-[var(--sr-text-secondary)] mb-1.5">
              Room Name
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              disabled={!isHost}
              maxLength={48}
              className="sr-input w-full h-10 px-3 text-sm disabled:opacity-55"
            />
          </div>

          <div className="space-y-3 pt-1">
            {[
              {
                label: 'Allow live room chat',
                desc: 'Participants can send messages and reply in chat.',
                checked: allowChat,
                onChange: setAllowChat,
              },
              {
                label: 'Allow emoji reactions',
                desc: 'Show real-time floating emoji reactions on screen.',
                checked: allowReactions,
                onChange: setAllowReactions,
              },
              {
                label: 'Allow participant seek requests',
                desc: 'Let participants ask the host to jump everyone to a timestamp.',
                checked: allowParticipantRequests,
                onChange: setAllowParticipantRequests,
              },
              {
                label: 'Enable Music Mode lyrics (LRCLib)',
                desc: 'Allow participants to view synchronized lyrics for YouTube Music tracks.',
                checked: lyricsEnabled,
                onChange: setLyricsEnabled,
              },
            ].map((item) => (
              <label
                key={item.label}
                className="flex items-start justify-between gap-4 cursor-pointer"
              >
                <div>
                  <span className="text-sm font-medium text-[var(--sr-text)] block">
                    {item.label}
                  </span>
                  <span className="text-xs text-[var(--sr-text-muted)]">{item.desc}</span>
                </div>
                <input
                  type="checkbox"
                  checked={item.checked}
                  disabled={!isHost}
                  onChange={(e) => item.onChange(e.target.checked)}
                  className="mt-1 h-4 w-4 accent-[#FF0033] rounded"
                />
              </label>
            ))}
          </div>

          <div>
            <label
              htmlFor="room-default-caption-lang"
              className="block text-xs font-semibold text-[var(--sr-text-secondary)] mb-1"
            >
              Default Video Subtitles (Optional)
            </label>
            <p className="text-[11px] text-[var(--sr-text-muted)] mb-1.5">
              Suggests a caption language for viewers following room defaults. Participants can
              always pick their own language or turn captions off.
            </p>
            <select
              id="room-default-caption-lang"
              value={defaultCaptionLang}
              disabled={!isHost}
              onChange={(e) => setDefaultCaptionLang(e.target.value)}
              className="sr-input w-full h-10 px-3 text-sm disabled:opacity-55"
            >
              <option value="">No default (personal choice)</option>
              <option value="en">English (en)</option>
              <option value="hi">Hindi (hi)</option>
              <option value="es">Spanish (es)</option>
              <option value="fr">French (fr)</option>
              <option value="de">German (de)</option>
              <option value="ja">Japanese (ja)</option>
              <option value="ko">Korean (ko)</option>
              <option value="pt">Portuguese (pt)</option>
              <option value="ar">Arabic (ar)</option>
            </select>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs font-semibold text-[var(--sr-text-secondary)]">
                Room Capacity
              </label>
              <span className="text-xs font-mono text-[var(--sr-text)] tabular-nums">
                {maxParticipants} people
              </span>
            </div>
            <input
              type="range"
              min={2}
              max={50}
              value={maxParticipants}
              disabled={!isHost}
              onChange={(e) => setMaxParticipants(Number(e.target.value))}
              className="w-full accent-[#FF0033]"
            />
          </div>

          {isHost && (
            <div className="pt-3 border-t sr-divider">
              {!confirmEnd ? (
                <button
                  type="button"
                  onClick={() => setConfirmEnd(true)}
                  className="text-xs font-semibold text-[var(--sr-danger)] hover:opacity-80 inline-flex items-center gap-1.5"
                >
                  <AlertTriangle className="w-3.5 h-3.5" />
                  End room session for everyone
                </button>
              ) : (
                <div
                  className="p-3 flex items-center justify-between gap-3"
                  style={{
                    borderRadius: 'var(--sr-radius-control)',
                    backgroundColor: 'var(--sr-danger-soft)',
                    border: '1px solid var(--brand-accent-border)',
                  }}
                >
                  <span className="text-xs font-medium text-[var(--sr-text)]">
                    Close this room permanently?
                  </span>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setConfirmEnd(false)}
                      className="sr-btn-secondary px-2.5 py-1 text-xs"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={onCloseRoom}
                      className="sr-btn-primary px-3 py-1 text-xs font-semibold"
                    >
                      Close room
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="pt-2 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="sr-btn-secondary px-4 py-2 text-xs font-semibold"
            >
              Cancel
            </button>
            {isHost && (
              <button
                type="submit"
                className="sr-btn-primary px-5 py-2 text-xs font-semibold"
              >
                Save changes
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}
