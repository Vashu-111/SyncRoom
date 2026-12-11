import { useCallback, useEffect, useRef, useState } from 'react';
import { ClockSyncEstimator } from '../utils/timeSync.ts';
import type {
  ChatMessage,
  ConnectionStatus,
  FloatingReaction,
  HostRequestItem,
  MediaSource,
  Participant,
  PlaybackState,
  PlaybackStatus,
  PlaylistItem,
  RoomPoll,
  RoomSettings,
  RoomSnapshot,
  VideoComment,
} from '../types/syncroom.ts';

interface UseRoomConnectionParams {
  roomCode: string;
  sessionToken: string;
  initialRoom: RoomSnapshot | null;
  initialParticipantId: string;
  onKickedOrClosed?: (reason: string) => void;
}

export function useRoomConnection({
  roomCode,
  sessionToken,
  initialRoom,
  initialParticipantId,
  onKickedOrClosed,
}: UseRoomConnectionParams) {
  const [room, setRoom] = useState<RoomSnapshot | null>(initialRoom);
  const [selfParticipantId, setSelfParticipantId] = useState<string>(initialParticipantId);
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>('syncing');
  const [floatingReactions, setFloatingReactions] = useState<FloatingReaction[]>([]);
  const [hostRequests, setHostRequests] = useState<HostRequestItem[]>([]);
  const [toast, setToast] = useState<{ id: number; tone: 'error' | 'info' | 'success'; text: string } | null>(null);
  const [clockOffsetMs, setClockOffsetMs] = useState<number>(0);

  const wsRef = useRef<WebSocket | null>(null);
  const clockRef = useRef(new ClockSyncEstimator());
  const reconnectTimerRef = useRef<number | null>(null);
  const clockPingTimerRef = useRef<number | null>(null);
  const reconnectAttemptRef = useRef<number>(0);
  const closedByUserRef = useRef<boolean>(false);
  const lastRevisionRef = useRef<number>(initialRoom?.playback.revision ?? 0);
  const onKickedOrClosedRef = useRef(onKickedOrClosed);
  onKickedOrClosedRef.current = onKickedOrClosed;

  const showToast = useCallback((tone: 'error' | 'info' | 'success', text: string) => {
    const id = Date.now();
    setToast({ id, tone, text });
    window.setTimeout(() => {
      setToast((prev) => (prev?.id === id ? null : prev));
    }, 4200);
  }, []);

  const sendEvent = useCallback((payload: Record<string, unknown>): boolean => {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      return false;
    }
    ws.send(JSON.stringify(payload));
    return true;
  }, []);

  useEffect(() => {
    if (!roomCode || !sessionToken) return;

    closedByUserRef.current = false;
    clockRef.current.reset();

    const clearTimers = () => {
      if (reconnectTimerRef.current !== null) {
        window.clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
      if (clockPingTimerRef.current !== null) {
        window.clearInterval(clockPingTimerRef.current);
        clockPingTimerRef.current = null;
      }
    };

    const connect = () => {
      clearTimers();
      setConnectionStatus(reconnectAttemptRef.current === 0 ? 'syncing' : 'reconnecting');

      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${protocol}//${window.location.host}/ws`;
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        reconnectAttemptRef.current = 0;
        // Send initial burst of clock sync pings + room auth
        ws.send(JSON.stringify({ type: 'clock:ping', clientSentAt: Date.now() }));
        ws.send(
          JSON.stringify({
            type: 'auth',
            roomCode,
            sessionToken,
          }),
        );

        // Quick second & third clock sample for low-RTT accuracy, then every 25s
        window.setTimeout(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'clock:ping', clientSentAt: Date.now() }));
          }
        }, 450);

        clockPingTimerRef.current = window.setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'clock:ping', clientSentAt: Date.now() }));
          }
        }, 25_000);
      };

      ws.onmessage = (event) => {
        let data: Record<string, unknown>;
        try {
          data = JSON.parse(String(event.data)) as Record<string, unknown>;
        } catch {
          return;
        }

        const type = String(data.type || '');

        switch (type) {
          case 'clock:pong': {
            if (typeof data.clientSentAt === 'number' && typeof data.serverTime === 'number') {
              const offset = clockRef.current.recordSample(
                data.clientSentAt,
                data.serverTime,
                Date.now(),
              );
              setClockOffsetMs(offset);
            }
            break;
          }

          case 'room:snapshot': {
            const snapshot = data.room as RoomSnapshot;
            if (snapshot) {
              lastRevisionRef.current = snapshot.playback.revision;
              setRoom(snapshot);
              if (typeof data.selfParticipantId === 'string') {
                setSelfParticipantId(data.selfParticipantId);
              }
              setConnectionStatus('connected');
            }
            break;
          }

          case 'playback:state': {
            const nextPlayback = data.playback as PlaybackState;
            const nextComments = data.comments as VideoComment[] | undefined;
            if (!nextPlayback) break;
            // Monotonic revision check: reject stale/out-of-order events
            if (nextPlayback.revision < lastRevisionRef.current) break;
            lastRevisionRef.current = nextPlayback.revision;

            setRoom((prev) =>
              prev
                ? {
                    ...prev,
                    playback: nextPlayback,
                    comments: nextComments !== undefined ? nextComments : prev.comments,
                  }
                : prev,
            );
            break;
          }

          case 'participants:updated': {
            const participants = data.participants as Participant[];
            if (Array.isArray(participants)) {
              setRoom((prev) => (prev ? { ...prev, participants } : prev));
            }
            break;
          }

          case 'chat:message': {
            const message = data.message as ChatMessage;
            if (!message) break;
            setRoom((prev) => {
              if (!prev) return prev;
              // Idempotent guard against duplicate delivery on reconnect
              if (prev.messages.some((m) => m.id === message.id)) return prev;
              return { ...prev, messages: [...prev.messages.slice(-199), message] };
            });
            break;
          }

          case 'chat:cleared': {
            setRoom((prev) => (prev ? { ...prev, messages: [] } : prev));
            showToast('info', 'Chat history was cleared by the host.');
            break;
          }

          case 'comment:created': {
            const comment = data.comment as VideoComment;
            if (!comment) break;
            setRoom((prev) => {
              if (!prev) return prev;
              if (prev.comments.some((c) => c.id === comment.id)) return prev;
              const merged = [...prev.comments, comment].sort(
                (a, b) => a.videoTimestamp - b.videoTimestamp,
              );
              return { ...prev, comments: merged };
            });
            break;
          }

          case 'poll:created': {
            const poll = data.poll as RoomPoll;
            if (!poll) break;
            setRoom((prev) => {
              if (!prev) return prev;
              const existing = prev.polls ?? [];
              if (existing.some((p) => p.id === poll.id)) return prev;
              return { ...prev, polls: [...existing.slice(-9), poll] };
            });
            break;
          }

          case 'poll:updated': {
            const poll = data.poll as RoomPoll;
            if (!poll) break;
            setRoom((prev) => {
              if (!prev) return prev;
              const existing = prev.polls ?? [];
              const found = existing.some((p) => p.id === poll.id);
              const nextPolls = found
                ? existing.map((p) => (p.id === poll.id ? poll : p))
                : [...existing.slice(-9), poll];
              return { ...prev, polls: nextPolls };
            });
            break;
          }

          case 'reaction:broadcast': {
            const reaction = data.reaction as FloatingReaction;
            if (!reaction) break;
            setFloatingReactions((prev) => [...prev.slice(-18), reaction]);
            window.setTimeout(() => {
              setFloatingReactions((prev) => prev.filter((r) => r.id !== reaction.id));
            }, 3100);
            break;
          }

          case 'host:status': {
            const graceEndsAt =
              typeof data.graceEndsAt === 'number' ? data.graceEndsAt : null;
            setRoom((prev) => (prev ? { ...prev, hostGraceEndsAt: graceEndsAt } : prev));
            break;
          }

          case 'room:host_changed': {
            const newHostId = String(data.newHostParticipantId || '');
            const newHostName = String(data.newHostName || 'Participant');
            const participants = data.participants as Participant[];
            setRoom((prev) =>
              prev
                ? {
                    ...prev,
                    hostParticipantId: newHostId,
                    hostGraceEndsAt: null,
                    participants: Array.isArray(participants) ? participants : prev.participants,
                  }
                : prev,
            );
            showToast(
              'info',
              data.reason === 'timeout'
                ? `${newHostName} became host after the previous host disconnected.`
                : data.reason === 'reclaimed'
                  ? `${newHostName} reclaimed host controls.`
                  : `${newHostName} is now the room host.`,
            );
            break;
          }

          case 'host:request': {
            const req = data.request as HostRequestItem;
            if (!req) break;
            setHostRequests((prev) => [...prev.slice(-4), req]);
            break;
          }

          case 'settings:updated': {
            const settings = data.settings as RoomSettings;
            const roomName = typeof data.roomName === 'string' ? data.roomName : undefined;
            setRoom((prev) =>
              prev
                ? {
                    ...prev,
                    settings: settings ?? prev.settings,
                    roomName: roomName ?? prev.roomName,
                  }
                : prev,
            );
            break;
          }

          case 'participant:kicked':
          case 'room:closed':
          case 'auth:error': {
            closedByUserRef.current = true;
            const reason =
              typeof data.reason === 'string'
                ? data.reason
                : typeof data.message === 'string'
                  ? data.message
                  : 'This room session has ended.';
            onKickedOrClosedRef.current?.(reason);
            break;
          }

          case 'error': {
            if (typeof data.message === 'string') {
              showToast('error', data.message);
            }
            break;
          }

          case 'info': {
            if (typeof data.message === 'string') {
              showToast('info', data.message);
            }
            break;
          }

          default:
            break;
        }
      };

      ws.onclose = (ev) => {
        clearTimers();
        if (closedByUserRef.current || ev.code === 4001 || ev.code === 4003 || ev.code === 4004) {
          setConnectionStatus('disconnected');
          return;
        }
        setConnectionStatus('reconnecting');
        const attempt = reconnectAttemptRef.current++;
        const delayMs = Math.min(8000, 900 * Math.pow(1.6, attempt));
        reconnectTimerRef.current = window.setTimeout(connect, delayMs);
      };

      ws.onerror = () => {
        // onclose will trigger reconnection cleanly
      };
    };

    connect();

    return () => {
      closedByUserRef.current = true;
      clearTimers();
      if (wsRef.current) {
        wsRef.current.close(1000, 'Leaving room');
        wsRef.current = null;
      }
    };
  }, [roomCode, sessionToken, showToast]);

  const selfParticipant =
    room?.participants.find((p) => p.id === selfParticipantId) ?? null;
  const isHost = Boolean(selfParticipant?.isHost);
  const canEditQueue = Boolean(selfParticipant?.isHost || selfParticipant?.canEditQueue);

  const optimisticUpdatePlayback = useCallback(
    (patch: Partial<PlaybackState>) => {
      setRoom((prev) =>
        prev
          ? {
              ...prev,
              playback: {
                ...prev.playback,
                ...patch,
                serverTimestamp: Date.now(),
              },
            }
          : prev,
      );
    },
    [],
  );

  const publishPlaybackUpdate = useCallback(
    (patch: {
      mediaSource?: MediaSource;
      videoId?: string | null;
      playlistId?: string | null;
      title?: string | null;
      author?: string | null;
      duration?: number | null;
      state?: PlaybackStatus;
      position?: number;
      playbackRate?: number;
      playlist?: PlaylistItem[];
      playlistIndex?: number;
    }) => {
      return sendEvent({ type: 'playback:update', ...patch });
    },
    [sendEvent],
  );

  const sendChatMessage = useCallback(
    (
      message: string,
      replyTo?: { id: string; authorName: string; message: string } | null,
    ) => {
      return sendEvent({
        type: 'chat:send',
        message,
        replyToId: replyTo?.id ?? null,
        replyToAuthor: replyTo?.authorName ?? null,
        replyToExcerpt: replyTo ? replyTo.message.slice(0, 90) : null,
      });
    },
    [sendEvent],
  );

  const clearChat = useCallback(() => {
    return sendEvent({ type: 'chat:clear' });
  }, [sendEvent]);

  const addVideoComment = useCallback(
    (params: { mediaId: string; videoTimestamp: number; message: string }) => {
      return sendEvent({
        type: 'comment:create',
        mediaId: params.mediaId,
        videoTimestamp: params.videoTimestamp,
        message: params.message,
      });
    },
    [sendEvent],
  );

  const emitReaction = useCallback(
    (emoji: string) => {
      return sendEvent({ type: 'reaction:emit', emoji });
    },
    [sendEvent],
  );

  const sendHostRequest = useCallback(
    (params: { requestType: 'seek' | 'toggle_play' | 'queue_add'; timestamp?: number; note?: string; url?: string }) => {
      return sendEvent({ type: 'request:host', ...params });
    },
    [sendEvent],
  );

  const dismissHostRequest = useCallback((id: string) => {
    setHostRequests((prev) => prev.filter((r) => r.id !== id));
  }, []);

  const transferHost = useCallback(
    (targetParticipantId: string) => {
      return sendEvent({ type: 'host:transfer', targetParticipantId });
    },
    [sendEvent],
  );

  const muteParticipant = useCallback(
    (targetParticipantId: string, isMuted: boolean) => {
      return sendEvent({ type: 'participant:mute', targetParticipantId, isMuted });
    },
    [sendEvent],
  );

  const kickParticipant = useCallback(
    (targetParticipantId: string) => {
      return sendEvent({ type: 'participant:kick', targetParticipantId });
    },
    [sendEvent],
  );

  const updateRoomSettings = useCallback(
    (patch: Partial<RoomSettings> & { roomName?: string }) => {
      return sendEvent({ type: 'settings:update', ...patch });
    },
    [sendEvent],
  );

  const setParticipantQueueAccess = useCallback(
    (targetParticipantId: string, allow: boolean) => {
      return sendEvent({
        type: 'participant:queue_access',
        targetParticipantId,
        canEditQueue: allow,
      });
    },
    [sendEvent],
  );

  const addQueueItem = useCallback(
    (params: { url?: string; videoId?: string; title?: string; author?: string; source?: MediaSource }) => {
      return sendEvent({ type: 'queue:add', ...params });
    },
    [sendEvent],
  );

  const removeQueueItem = useCallback(
    (itemId: string) => {
      return sendEvent({ type: 'queue:remove', itemId });
    },
    [sendEvent],
  );

  const selectQueueIndex = useCallback(
    (index: number) => {
      return sendEvent({ type: 'queue:select', index });
    },
    [sendEvent],
  );

  const createPoll = useCallback(
    (question: string, options: string[]) => {
      return sendEvent({ type: 'poll:create', question, options });
    },
    [sendEvent],
  );

  const votePoll = useCallback(
    (pollId: string, optionId: string) => {
      return sendEvent({ type: 'poll:vote', pollId, optionId });
    },
    [sendEvent],
  );

  const closePoll = useCallback(
    (pollId: string) => {
      return sendEvent({ type: 'poll:close', pollId });
    },
    [sendEvent],
  );

  const closeRoom = useCallback(() => {
    return sendEvent({ type: 'room:close' });
  }, [sendEvent]);

  return {
    room,
    selfParticipant,
    selfParticipantId,
    isHost,
    canEditQueue,
    connectionStatus,
    clockOffsetMs,
    floatingReactions,
    hostRequests,
    toast,
    showToast,
    optimisticUpdatePlayback,
    publishPlaybackUpdate,
    sendChatMessage,
    clearChat,
    addVideoComment,
    emitReaction,
    sendHostRequest,
    dismissHostRequest,
    transferHost,
    muteParticipant,
    kickParticipant,
    setParticipantQueueAccess,
    addQueueItem,
    removeQueueItem,
    selectQueueIndex,
    createPoll,
    votePoll,
    closePoll,
    updateRoomSettings,
    closeRoom,
  };
}
