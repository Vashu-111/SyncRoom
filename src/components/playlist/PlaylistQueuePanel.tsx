import { ListMusic, Music2, Play, Plus, SkipBack, SkipForward, Trash2, Video } from 'lucide-react';
import type { MediaSource, PlaylistItem } from '../../types/syncroom.ts';

interface PlaylistQueuePanelProps {
  playlist: PlaylistItem[];
  playlistIndex: number;
  currentVideoId: string | null;
  currentPlaylistId: string | null;
  isHost: boolean;
  onSelectIndex: (index: number) => void;
  onRemoveItem: (id: string) => void;
  onPlayPrev: () => void;
  onPlayNext: () => void;
  onFocusAddUrl?: () => void;
  mediaSource: MediaSource;
}

export function PlaylistQueuePanel({
  playlist,
  playlistIndex,
  currentVideoId,
  currentPlaylistId,
  isHost,
  onSelectIndex,
  onRemoveItem,
  onPlayPrev,
  onPlayNext,
  onFocusAddUrl,
  mediaSource,
}: PlaylistQueuePanelProps) {
  const isMusic = mediaSource === 'youtube_music';
  const hasPrev = playlist.length > 1 && playlistIndex > 0;
  const hasNext = playlist.length > 1 && playlistIndex < playlist.length - 1;

  return (
    <div className="flex flex-col h-full min-h-0">
      {/* Compact Queue Header Bar */}
      <div className="px-4 py-2.5 border-b sr-divider flex items-center justify-between gap-2 shrink-0">
        <span className="text-xs text-[var(--sr-text-muted)] font-mono tabular-nums">
          {playlist.length}{' '}
          {isMusic
            ? playlist.length === 1
              ? 'track'
              : 'tracks'
            : playlist.length === 1
              ? 'item'
              : 'items'}{' '}
          queued
        </span>

        <div className="flex items-center gap-1 shrink-0">
          {isHost && (playlist.length > 1 || currentPlaylistId) && (
            <>
              <button
                type="button"
                onClick={onPlayPrev}
                disabled={!hasPrev && !currentPlaylistId}
                title={isMusic ? 'Previous track' : 'Previous item'}
                aria-label={isMusic ? 'Previous track' : 'Previous item'}
                className="sr-btn-ghost h-7 w-7 flex items-center justify-center disabled:opacity-35"
              >
                <SkipBack className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={onPlayNext}
                disabled={!hasNext && !currentPlaylistId}
                title={isMusic ? 'Next track' : 'Next item'}
                aria-label={isMusic ? 'Next track' : 'Next item'}
                className="sr-btn-ghost h-7 w-7 flex items-center justify-center disabled:opacity-35"
              >
                <SkipForward className="w-3.5 h-3.5" />
              </button>
            </>
          )}
          {isHost && onFocusAddUrl && (
            <button
              type="button"
              onClick={onFocusAddUrl}
              className="sr-btn-secondary h-7 px-2.5 text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap"
            >
              <Plus className="w-3 h-3" />
              {isMusic ? 'Add track / playlist' : 'Add link'}
            </button>
          )}
        </div>
      </div>

      {currentPlaylistId && (
        <div
          className="px-4 py-2 border-b sr-divider text-xs text-[var(--sr-text-secondary)] flex items-center justify-between gap-2 shrink-0"
          style={{ backgroundColor: 'var(--sr-surface-2)' }}
        >
          <span className="truncate inline-flex items-center gap-1.5">
            {isMusic ? (
              <Music2 className="w-3.5 h-3.5 text-[var(--brand-accent)] shrink-0" />
            ) : (
              <ListMusic className="w-3.5 h-3.5 text-[var(--brand-accent)] shrink-0" />
            )}
            <span className="truncate">
              {isMusic ? 'YouTube Music Playlist' : 'YouTube Playlist'}:{' '}
              <span className="font-mono font-semibold text-[var(--sr-text)]">
                {currentPlaylistId}
              </span>
            </span>
          </span>
        </div>
      )}

      {playlist.length === 0 ? (
        <div className="flex-1 flex flex-col items-center justify-center text-center px-6 py-10">
          <ListMusic className="w-5 h-5 text-[var(--sr-text-muted)] mb-2" />
          <p className="text-sm font-semibold text-[var(--sr-text)]">
            {isMusic ? 'Music queue is empty' : 'Queue is empty'}
          </p>
          <p className="text-xs text-[var(--sr-text-muted)] mt-1 max-w-[240px] leading-relaxed">
            {isHost
              ? isMusic
                ? 'Paste any YouTube Music song, album, or playlist link below the player to load or queue tracks.'
                : 'Paste YouTube or YouTube Music video, song, or playlist links below the player to queue them.'
              : 'Tracks and playlists queued by the host will appear here in playback order.'}
          </p>
        </div>
      ) : (
        <ul className="flex-1 overflow-y-auto divide-y sr-divider min-h-0">
          {playlist.map((item, idx) => {
            const isCurrent = idx === playlistIndex && item.videoId === currentVideoId;
            return (
              <li
                key={item.id}
                onClick={isHost && !isCurrent ? () => onSelectIndex(idx) : undefined}
                className={`px-3.5 py-2.5 flex items-center justify-between gap-2.5 transition-colors hover:bg-[var(--sr-surface-2)]/60 ${
                  isHost && !isCurrent ? 'cursor-pointer' : ''
                }`}
                style={{
                  backgroundColor: isCurrent ? 'var(--brand-accent-soft)' : undefined,
                }}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="w-5 text-[11px] font-mono tabular-nums text-[var(--sr-text-muted)] shrink-0 flex items-center justify-center">
                    {isCurrent ? (
                      <Play
                        className="w-3 h-3"
                        style={{ color: 'var(--brand-accent)', fill: 'var(--brand-accent)' }}
                      />
                    ) : (
                      String(idx + 1).padStart(2, '0')
                    )}
                  </span>

                  {/* Compact Media Thumbnail */}
                  <div
                    className="w-12 aspect-video overflow-hidden shrink-0 flex items-center justify-center"
                    style={{
                      borderRadius: 'calc(var(--sr-radius-control) - 5px)',
                      backgroundColor: 'var(--sr-surface-2)',
                      border: '1px solid var(--sr-border)',
                    }}
                  >
                    <img
                      src={`https://i.ytimg.com/vi/${item.videoId}/mqdefault.jpg`}
                      alt=""
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  </div>

                  <div className="min-w-0">
                    <p
                      className={`text-xs truncate ${
                        isCurrent
                          ? 'text-[var(--sr-text)] font-bold'
                          : 'text-[var(--sr-text)] font-medium'
                      }`}
                    >
                      {item.title}
                    </p>
                    <p className="text-[11px] text-[var(--sr-text-muted)] truncate flex items-center gap-1 mt-0.5">
                      {item.source === 'youtube_music' ? (
                        <Music2 className="w-3 h-3 text-[var(--brand-accent)] shrink-0" />
                      ) : (
                        <Video className="w-3 h-3 text-[var(--sr-text-muted)] shrink-0" />
                      )}
                      <span className="truncate">{item.author}</span>
                    </p>
                  </div>
                </div>

                {isHost && (
                  <div className="flex items-center gap-1 shrink-0">
                    {!isCurrent && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onSelectIndex(idx);
                        }}
                        className="sr-btn-ghost h-7 px-2 text-[11px] font-semibold text-[var(--sr-text)] whitespace-nowrap"
                      >
                        Play
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onRemoveItem(item.id);
                      }}
                      aria-label={`Remove ${item.title} from queue`}
                      className="sr-btn-ghost w-7 h-7 flex items-center justify-center hover:!text-[var(--sr-danger)]"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
