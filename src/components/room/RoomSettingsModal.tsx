import { useEffect, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Monitor,
  Moon,
  Palette,
  Settings,
  SlidersHorizontal,
  Sun,
  X,
} from 'lucide-react';
import { DESIGN_LANGUAGES, type ColorMode } from '../../theme/designSystem.ts';
import { useTheme } from '../../theme/ThemeProvider.tsx';
import type { RoomSettings, UserPreferences } from '../../types/syncroom.ts';

interface RoomSettingsModalProps {
  open: boolean;
  roomName: string;
  roomCode: string;
  settings: RoomSettings;
  isHost: boolean;
  preferences: UserPreferences;
  onUpdatePreferences: (next: UserPreferences) => void;
  onOpenAppearance: () => void;
  onOpenAccountSettings: () => void;
  onClose: () => void;
  onSave: (patch: Partial<RoomSettings> & { roomName?: string }) => void;
  onCloseRoom: () => void;
}

type SettingsTab = 'room' | 'personal';

export function RoomSettingsModal({
  open,
  roomName,
  roomCode,
  settings,
  isHost,
  preferences,
  onUpdatePreferences,
  onOpenAppearance,
  onOpenAccountSettings,
  onClose,
  onSave,
  onCloseRoom,
}: RoomSettingsModalProps) {
  const { designLanguage, colorMode, resolvedMode, setColorMode } = useTheme();
  const [activeTab, setActiveTab] = useState<SettingsTab>(isHost ? 'room' : 'personal');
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
      setActiveTab(isHost ? 'room' : 'personal');
      setName(roomName);
      setAllowChat(settings.allowChat);
      setAllowReactions(settings.allowReactions);
      setAllowParticipantRequests(settings.allowParticipantRequests);
      setLyricsEnabled(settings.lyricsEnabled);
      setDefaultCaptionLang(settings.defaultCaptionLang ?? '');
      setMaxParticipants(settings.maxParticipants);
      setConfirmEnd(false);
    }
  }, [open, isHost, roomName, settings]);

  if (!open) return null;

  const activeThemeName =
    DESIGN_LANGUAGES.find((d) => d.id === designLanguage)?.name ?? 'Material 3';

  const handleSubmitRoom = (e: FormEvent) => {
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
      aria-label="Room and Personal Settings"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/65 backdrop-blur-[2px]"
    >
      <div className="sr-dialog w-full max-w-md max-h-[90vh] flex flex-col overflow-hidden">
        {/* Header + Clean 2-Tab Switcher */}
        <div className="px-5 pt-4 pb-3 border-b sr-divider space-y-3 shrink-0">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-display font-bold text-[var(--sr-text)]">
                Settings
              </h2>
              <p className="text-xs text-[var(--sr-text-secondary)] mt-0.5">
                Room <span className="font-mono font-semibold text-[var(--brand-accent)]">{roomCode}</span>
                {activeTab === 'room' && !isHost && ' · View only'}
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

          <div
            className="grid grid-cols-2 gap-1 p-1"
            style={{
              backgroundColor: 'var(--sr-surface-2)',
              border: '1px solid var(--sr-border)',
              borderRadius: 'var(--sr-radius-control)',
            }}
          >
            <button
              type="button"
              onClick={() => setActiveTab('room')}
              className="h-8 px-3 text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
              style={{
                borderRadius: 'calc(var(--sr-radius-control) - 3px)',
                backgroundColor: activeTab === 'room' ? 'var(--sr-surface)' : 'transparent',
                color: activeTab === 'room' ? 'var(--sr-text)' : 'var(--sr-text-secondary)',
              }}
            >
              <Settings className="w-3.5 h-3.5" />
              Room
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('personal')}
              className="h-8 px-3 text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
              style={{
                borderRadius: 'calc(var(--sr-radius-control) - 3px)',
                backgroundColor: activeTab === 'personal' ? 'var(--sr-surface)' : 'transparent',
                color: activeTab === 'personal' ? 'var(--sr-text)' : 'var(--sr-text-secondary)',
              }}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              Personal &amp; Theme
            </button>
          </div>
        </div>

        {activeTab === 'room' ? (
          <form onSubmit={handleSubmitRoom} className="p-5 space-y-4 overflow-y-auto">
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
                  label: 'Allow participant seek & queue requests',
                  desc: 'Let participants suggest links or ask the host to jump to a timestamp.',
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
                {isHost ? 'Cancel' : 'Close'}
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
        ) : (
          <div className="p-5 space-y-4 overflow-y-auto">
            {/* Appearance & Instant Mode */}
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

            {/* Instant Personal Playback Toggles */}
            <div className="space-y-3">
              <label className="flex items-start justify-between gap-4 cursor-pointer">
                <div>
                  <span className="text-sm font-medium text-[var(--sr-text)] block">
                    Video ambient lighting
                  </span>
                  <span className="text-xs text-[var(--sr-text-muted)]">
                    Cast a smooth dynamic color glow around the video player.
                  </span>
                </div>
                <input
                  type="checkbox"
                  checked={preferences.ambientLighting}
                  onChange={(e) =>
                    onUpdatePreferences({
                      ...preferences,
                      ambientLighting: e.target.checked,
                    })
                  }
                  className="mt-1 h-4 w-4 accent-[#FF0033] rounded"
                />
              </label>

              <label className="flex items-start justify-between gap-4 cursor-pointer">
                <div>
                  <span className="text-sm font-medium text-[var(--sr-text)] block">
                    Automatic drift correction
                  </span>
                  <span className="text-xs text-[var(--sr-text-muted)]">
                    Keep your player aligned with the host clock automatically.
                  </span>
                </div>
                <input
                  type="checkbox"
                  checked={preferences.autoSyncDrift}
                  onChange={(e) =>
                    onUpdatePreferences({
                      ...preferences,
                      autoSyncDrift: e.target.checked,
                    })
                  }
                  className="mt-1 h-4 w-4 accent-[#FF0033] rounded"
                />
              </label>

              <label className="flex items-start justify-between gap-4 cursor-pointer">
                <div>
                  <span className="text-sm font-medium text-[var(--sr-text)] block">
                    Floating emoji reactions
                  </span>
                  <span className="text-xs text-[var(--sr-text-muted)]">
                    Display live emoji animations along the upper-right margin.
                  </span>
                </div>
                <input
                  type="checkbox"
                  checked={preferences.showFloatingReactions}
                  onChange={(e) =>
                    onUpdatePreferences({
                      ...preferences,
                      showFloatingReactions: e.target.checked,
                    })
                  }
                  className="mt-1 h-4 w-4 accent-[#FF0033] rounded"
                />
              </label>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-xs font-semibold text-[var(--sr-text-secondary)]">
                  Lyrics Timing Offset
                </label>
                <span className="text-xs font-mono text-[var(--sr-text)] tabular-nums">
                  {preferences.lyricsOffsetMs > 0
                    ? `+${preferences.lyricsOffsetMs}ms`
                    : `${preferences.lyricsOffsetMs}ms`}
                </span>
              </div>
              <input
                type="range"
                min={-1500}
                max={1500}
                step={100}
                value={preferences.lyricsOffsetMs}
                onChange={(e) =>
                  onUpdatePreferences({
                    ...preferences,
                    lyricsOffsetMs: Number(e.target.value),
                  })
                }
                className="w-full accent-[#FF0033]"
              />
            </div>

            <div className="pt-2 border-t sr-divider flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenAccountSettings();
                }}
                className="sr-btn-ghost px-2.5 py-1.5 text-xs font-semibold"
              >
                Account &amp; Profile…
              </button>
              <button
                type="button"
                onClick={onClose}
                className="sr-btn-primary px-5 py-2 text-xs font-semibold"
              >
                Done
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
