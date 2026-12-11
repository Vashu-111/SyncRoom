import 'dotenv/config';
import crypto from 'crypto';
import http from 'http';
import path from 'path';
import express, { type Request, type Response } from 'express';
import { WebSocket, WebSocketServer } from 'ws';
import { optionalAuth, requireAuth, type AuthRequest } from './src/middleware/auth.ts';
import {
  cleanupExpiredRooms,
  clearRoomChatInDb,
  closeRoomInDb,
  closeUserHostedRoomInDb,
  createRoomInDb,
  deleteRoomIfEmptyInDb,
  getActiveRoomByCode,
  getCommentsForMediaInDb,
  getOrCreateUser,
  getRoomParticipantsInDb,
  getRoomSnapshotByCode,
  getUserHostedRoomsInDb,
  insertChatMessageInDb,
  insertVideoCommentInDb,
  joinRoomInDb,
  removeParticipantInDb,
  setParticipantMutedInDb,
  setParticipantOnlineStatus,
  transferHostInDb,
  updateRoomPlaybackInDb,
  updateRoomSettingsInDb,
  verifyParticipantSession,
} from './src/db/queries.ts';
import { lookupLyricsFromLrcLib, pruneLyricsCache } from './src/server/lyrics.ts';
import {
  chatLimiter,
  commentLimiter,
  playbackCommandLimiter,
  pollLimiter,
  reactionLimiter,
  roomCreateLimiter,
  roomLookupLimiter,
  searchLimiter,
} from './src/server/rateLimit.ts';
import { fetchYouTubeOEmbed, pruneMetaCache } from './src/server/youtubeMeta.ts';
import { pruneSearchCache, searchYouTubeVideos } from './src/server/youtubeSearch.ts';
import {
  ALLOWED_REACTION_EMOJIS,
  validateDisplayName,
  validateMessageText,
  validateRoomCode,
  validateRoomName,
} from './src/utils/validators.ts';
import { parseYouTubeUrl } from './src/utils/urlParser.ts';
import type {
  MediaSource,
  Participant,
  PlaybackStatus,
  PlaylistItem,
  RoomPoll,
  RoomSettings,
} from './src/types/syncroom.ts';

const PORT = Number(process.env['PORT'] || 3000);
const HOST_GRACE_PERIOD_MS = 45_000;
const EMPTY_ROOM_CLEANUP_MS = 10 * 60 * 1000; // Auto-delete empty rooms after 10 minutes of zero connected users

interface ConnectedClient {
  ws: WebSocket;
  roomCode: string;
  roomId: string;
  participantId: string;
  sessionToken: string;
  displayName: string;
  isHost: boolean;
  isAlive: boolean;
}

const roomSockets = new Map<string, Set<ConnectedClient>>();
const hostGraceTimers = new Map<string, { timer: NodeJS.Timeout; endsAt: number }>();
const emptyRoomTimers = new Map<string, NodeJS.Timeout>();
const roomSettingsCache = new Map<string, RoomSettings>();
const roomQueueEditors = new Map<string, Set<string>>();
const roomPolls = new Map<string, RoomPoll[]>();

function canEditRoomQueue(roomId: string, participantId: string, isHost: boolean): boolean {
  if (isHost) return true;
  return roomQueueEditors.get(roomId)?.has(participantId) ?? false;
}

function enrichParticipantsWithQueueAccess(roomId: string, list: Participant[]): Participant[] {
  const editors = roomQueueEditors.get(roomId);
  return list.map((p) => ({
    ...p,
    canEditQueue: p.isHost || Boolean(editors?.has(p.id)),
  }));
}

function cleanupRoomMemoryState(roomId: string) {
  roomSettingsCache.delete(roomId);
  roomQueueEditors.delete(roomId);
  roomPolls.delete(roomId);
}

function cancelEmptyRoomTimer(roomCode: string) {
  const timer = emptyRoomTimers.get(roomCode);
  if (timer) {
    clearTimeout(timer);
    emptyRoomTimers.delete(roomCode);
  }
}

function scheduleEmptyRoomCleanup(roomCode: string, roomId: string) {
  cancelEmptyRoomTimer(roomCode);
  const timer = setTimeout(async () => {
    emptyRoomTimers.delete(roomCode);
    const activeClients = roomSockets.get(roomCode);
    if (activeClients && activeClients.size > 0) return;
    cleanupRoomMemoryState(roomId);
    cancelHostGraceTimer(roomCode);
    await deleteRoomIfEmptyInDb(roomId);
  }, EMPTY_ROOM_CLEANUP_MS);
  emptyRoomTimers.set(roomCode, timer);
}

function getClientIp(req: Request): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) {
    return fwd.split(',')[0].trim();
  }
  return req.socket.remoteAddress || 'unknown';
}

function sendJson(ws: WebSocket, payload: Record<string, unknown>) {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function broadcastToRoom(
  roomCode: string,
  payload: Record<string, unknown>,
  excludeParticipantId?: string,
) {
  const clients = roomSockets.get(roomCode);
  if (!clients) return;
  const serialized = JSON.stringify(payload);
  for (const client of clients) {
    if (excludeParticipantId && client.participantId === excludeParticipantId) continue;
    if (client.ws.readyState === WebSocket.OPEN) {
      client.ws.send(serialized);
    }
  }
}

function sendToHost(roomCode: string, payload: Record<string, unknown>) {
  const clients = roomSockets.get(roomCode);
  if (!clients) return;
  const serialized = JSON.stringify(payload);
  for (const client of clients) {
    if (client.isHost && client.ws.readyState === WebSocket.OPEN) {
      client.ws.send(serialized);
    }
  }
}

function cancelHostGraceTimer(roomCode: string) {
  const entry = hostGraceTimers.get(roomCode);
  if (entry) {
    clearTimeout(entry.timer);
    hostGraceTimers.delete(roomCode);
    broadcastToRoom(roomCode, { type: 'host:status', online: true, graceEndsAt: null });
  }
}

function scheduleHostGraceTimer(roomCode: string, roomId: string, disconnectedHostId: string) {
  cancelHostGraceTimer(roomCode);
  const endsAt = Date.now() + HOST_GRACE_PERIOD_MS;

  broadcastToRoom(roomCode, {
    type: 'host:status',
    online: false,
    graceEndsAt: endsAt,
  });

  const timer = setTimeout(async () => {
    hostGraceTimers.delete(roomCode);
    const clients = roomSockets.get(roomCode);
    if (!clients || clients.size === 0) return;

    // Verify the original host hasn't reconnected
    const hostBack = [...clients].some(
      (c) => c.participantId === disconnectedHostId && c.ws.readyState === WebSocket.OPEN,
    );
    if (hostBack) return;

    // Pick the longest-present connected participant to become the new host
    const nextHost = [...clients].find((c) => c.ws.readyState === WebSocket.OPEN);
    if (!nextHost) return;

    try {
      const ok = await transferHostInDb(roomId, nextHost.participantId);
      if (ok) {
        for (const client of clients) {
          client.isHost = client.participantId === nextHost.participantId;
        }
        const participants = enrichParticipantsWithQueueAccess(
          roomId,
          await getRoomParticipantsInDb(roomId),
        );
        broadcastToRoom(roomCode, {
          type: 'room:host_changed',
          newHostParticipantId: nextHost.participantId,
          newHostName: nextHost.displayName,
          reason: 'timeout',
          participants,
        });
      }
    } catch (err) {
      console.error('Auto host transfer failed:', err);
    }
  }, HOST_GRACE_PERIOD_MS);

  hostGraceTimers.set(roomCode, { timer, endsAt });
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '64kb' }));

  // Periodic expired/idle room & memory cache cleanup (never runs eagerly on startup to obey lazy Cloud SQL pool rule)
  setInterval(() => {
    pruneLyricsCache();
    pruneMetaCache();
    pruneSearchCache();
    void cleanupExpiredRooms();
  }, 5 * 60 * 1000);

  // --- REST API ROUTES ---

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true, serverTime: Date.now() });
  });

  app.get('/api/time', (_req: Request, res: Response) => {
    res.json({ serverTime: Date.now() });
  });

  // Protected user endpoint: list active rooms hosted by signed-in Firebase user
  app.get('/api/me/rooms', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const uid = req.user!.uid;
      const email = req.user!.email ?? '';
      const name = typeof req.user!.name === 'string' ? req.user!.name : null;
      await getOrCreateUser(uid, email, name);
      const activeRooms = await getUserHostedRoomsInDb(uid);
      res.json({ rooms: activeRooms });
    } catch (error) {
      console.error('GET /api/me/rooms failed:', error);
      res.status(500).json({ error: 'Could not load your active rooms.' });
    }
  });

  // Protected user endpoint: allow signed-in host to close & delete an old hosted room from landing page
  app.delete('/api/rooms/:code', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const codeCheck = validateRoomCode(String(req.params['code'] || ''));
      if (!codeCheck.valid) {
        res.status(400).json({ error: codeCheck.error });
        return;
      }

      const result = await closeUserHostedRoomInDb(codeCheck.normalized, req.user!.uid);
      if (!result.closed) {
        res.status(404).json({ error: 'Active hosted room not found or not owned by your account.' });
        return;
      }

      cancelEmptyRoomTimer(codeCheck.normalized);
      cancelHostGraceTimer(codeCheck.normalized);
      if (result.roomId) {
        cleanupRoomMemoryState(result.roomId);
      }

      broadcastToRoom(codeCheck.normalized, {
        type: 'room:closed',
        reason: 'The host ended this SyncRoom session.',
      });
      const clients = roomSockets.get(codeCheck.normalized);
      if (clients) {
        for (const c of clients) {
          c.ws.close(4004, 'Room closed');
        }
        roomSockets.delete(codeCheck.normalized);
      }

      res.json({ closed: true });
    } catch (error) {
      console.error('DELETE /api/rooms/:code failed:', error);
      res.status(500).json({ error: 'Could not close room right now.' });
    }
  });

  // Create a new watch party room
  app.post('/api/rooms', optionalAuth, async (req: AuthRequest, res: Response) => {
    try {
      const ip = getClientIp(req);
      const limit = roomCreateLimiter.consume(ip);
      if (!limit.allowed) {
        res.status(429).json({
          error: 'Too many rooms created recently. Please wait a moment and try again.',
          retryAfterMs: limit.retryAfterMs,
        });
        return;
      }

      const body = req.body as {
        roomName?: unknown;
        displayName?: unknown;
        mediaSource?: unknown;
      };

      const nameCheck = validateDisplayName(
        typeof body.displayName === 'string' ? body.displayName : '',
      );
      if (!nameCheck.valid) {
        res.status(400).json({ error: nameCheck.error });
        return;
      }

      const roomName = validateRoomName(typeof body.roomName === 'string' ? body.roomName : '');
      const mediaSource: MediaSource =
        body.mediaSource === 'youtube_music' ? 'youtube_music' : 'youtube';

      let firebaseUserId: number | null = null;
      if (req.user) {
        const dbUser = await getOrCreateUser(
          req.user.uid,
          req.user.email ?? '',
          typeof req.user.name === 'string' ? req.user.name : nameCheck.sanitized,
        );
        firebaseUserId = dbUser.id;
      }

      const created = await createRoomInDb({
        roomName,
        displayName: nameCheck.sanitized,
        mediaSource,
        firebaseUserId,
      });

      res.status(201).json(created);
    } catch (error) {
      console.error('POST /api/rooms failed:', error);
      res.status(500).json({ error: 'Could not create room. Please try again.' });
    }
  });

  // Validate room existence before joining (rate-limited against room code brute-forcing)
  app.get('/api/rooms/:code/info', async (req: Request, res: Response) => {
    try {
      const ip = getClientIp(req);
      const limit = roomLookupLimiter.consume(ip);
      if (!limit.allowed) {
        res.status(429).json({
          error: 'Too many room lookup attempts. Please wait before trying again.',
          retryAfterMs: limit.retryAfterMs,
        });
        return;
      }

      const codeCheck = validateRoomCode(String(req.params['code'] || ''));
      if (!codeCheck.valid) {
        res.status(400).json({ error: codeCheck.error });
        return;
      }

      const room = await getActiveRoomByCode(codeCheck.normalized);
      if (!room) {
        res.status(404).json({ error: 'Room not found. Double-check the 4-character code.' });
        return;
      }
      if (room.expired) {
        res.status(410).json({ error: 'This room has expired.' });
        return;
      }

      const participants = await getRoomParticipantsInDb(room.id);
      const onlineCount = participants.filter((p) => p.isOnline).length;
      const host = participants.find((p) => p.isHost);

      res.json({
        roomCode: room.roomCode,
        roomName: room.roomName,
        mediaSource: room.mediaSource,
        currentMediaTitle: room.currentMediaTitle,
        hostName: host?.displayName ?? 'Host',
        participantCount: onlineCount,
        expiresAt: room.expiresAt.toISOString(),
      });
    } catch (error) {
      console.error('GET /api/rooms/:code/info failed:', error);
      res.status(500).json({ error: 'Could not validate room code.' });
    }
  });

  // Join an existing room
  app.post('/api/rooms/:code/join', optionalAuth, async (req: AuthRequest, res: Response) => {
    try {
      const ip = getClientIp(req);
      const limit = roomLookupLimiter.consume(ip);
      if (!limit.allowed) {
        res.status(429).json({
          error: 'Too many join attempts. Please wait a moment before trying again.',
          retryAfterMs: limit.retryAfterMs,
        });
        return;
      }

      const codeCheck = validateRoomCode(String(req.params['code'] || ''));
      if (!codeCheck.valid) {
        res.status(400).json({ error: codeCheck.error });
        return;
      }

      const body = req.body as { displayName?: unknown; previousSessionToken?: unknown };
      const nameCheck = validateDisplayName(
        typeof body.displayName === 'string' ? body.displayName : '',
      );
      if (!nameCheck.valid) {
        res.status(400).json({ error: nameCheck.error });
        return;
      }

      let firebaseUserId: number | null = null;
      if (req.user) {
        const dbUser = await getOrCreateUser(
          req.user.uid,
          req.user.email ?? '',
          typeof req.user.name === 'string' ? req.user.name : nameCheck.sanitized,
        );
        firebaseUserId = dbUser.id;
      }

      const previousSessionToken =
        typeof body.previousSessionToken === 'string' && body.previousSessionToken.trim()
          ? body.previousSessionToken.trim()
          : null;

      const result = await joinRoomInDb({
        roomCode: codeCheck.normalized,
        displayName: nameCheck.sanitized,
        firebaseUserId,
        previousSessionToken,
      });

      if ('error' in result || !result.room) {
        res.status(('status' in result ? result.status : undefined) ?? 400).json({
          error: ('error' in result ? result.error : undefined) ?? 'Could not join room.',
        });
        return;
      }

      cancelEmptyRoomTimer(codeCheck.normalized);

      result.room.participants = enrichParticipantsWithQueueAccess(
        result.room.id,
        result.room.participants,
      );
      result.room.polls = roomPolls.get(result.room.id) ?? [];

      // If original room creator reclaimed host rights, sync live sockets immediately
      if (result.hostRestored) {
        cancelHostGraceTimer(codeCheck.normalized);
        const clients = roomSockets.get(codeCheck.normalized);
        if (clients) {
          for (const c of clients) {
            c.isHost = c.participantId === result.participantId;
          }
        }
        broadcastToRoom(codeCheck.normalized, {
          type: 'room:host_changed',
          newHostParticipantId: result.participantId,
          newHostName: result.displayName,
          reason: 'reclaimed',
          participants: result.room.participants,
        });
      } else {
        // Notify connected peers that a participant joined or reconnected
        broadcastToRoom(codeCheck.normalized, {
          type: 'participants:updated',
          participants: result.room.participants,
        });
      }

      res.status(200).json(result);
    } catch (error) {
      console.error('POST /api/rooms/:code/join failed:', error);
      res.status(500).json({ error: 'Could not join room. Please try again.' });
    }
  });

  // Authenticated room state fetch (for reconnect & direct session resumption)
  app.get('/api/rooms/:code/state', async (req: Request, res: Response) => {
    try {
      const codeCheck = validateRoomCode(String(req.params['code'] || ''));
      if (!codeCheck.valid) {
        res.status(400).json({ error: codeCheck.error });
        return;
      }

      const token = String(req.headers['x-session-token'] || '').trim();
      if (!token) {
        res.status(401).json({ error: 'Missing room session token.' });
        return;
      }

      const verified = await verifyParticipantSession(codeCheck.normalized, token);
      if (!verified) {
        res.status(401).json({ error: 'Session is invalid or the room has expired.' });
        return;
      }

      const grace = hostGraceTimers.get(codeCheck.normalized)?.endsAt ?? null;
      const snapshot = await getRoomSnapshotByCode(codeCheck.normalized, grace);
      if (!snapshot) {
        res.status(404).json({ error: 'Room is no longer active.' });
        return;
      }

      snapshot.participants = enrichParticipantsWithQueueAccess(
        snapshot.id,
        snapshot.participants,
      );
      snapshot.polls = roomPolls.get(snapshot.id) ?? [];

      res.json({
        room: snapshot,
        participantId: verified.participant.id,
        displayName: verified.participant.displayName,
        isHost: verified.participant.isHost,
        serverTime: Date.now(),
      });
    } catch (error) {
      console.error('GET /api/rooms/:code/state failed:', error);
      res.status(500).json({ error: 'Failed to load room state.' });
    }
  });

  // Safe official YouTube oEmbed metadata proxy
  app.get('/api/media/meta', async (req: Request, res: Response) => {
    try {
      const videoId = String(req.query['videoId'] || '').trim();
      if (!/^[A-Za-z0-9_-]{11}$/.test(videoId)) {
        res.status(400).json({ error: 'Invalid YouTube video ID.' });
        return;
      }
      const meta = await fetchYouTubeOEmbed(videoId);
      res.json(meta);
    } catch (error) {
      console.error('GET /api/media/meta failed:', error);
      res.status(500).json({ error: 'Could not resolve video metadata.' });
    }
  });

  // Safe same-origin YouTube thumbnail frame proxy for live canvas color extraction (zero SSRF)
  const ALLOWED_THUMB_SLOTS = new Set(['hqdefault', 'mqdefault', '1', '2', '3']);
  const thumbCache = new Map<string, { buf: Buffer; contentType: string; expiresAt: number }>();

  app.get('/api/media/thumb/:videoId/:slot', async (req: Request, res: Response) => {
    const videoId = String(req.params['videoId'] || '').trim();
    const slot = String(req.params['slot'] || '').trim();
    if (!/^[A-Za-z0-9_-]{11}$/.test(videoId) || !ALLOWED_THUMB_SLOTS.has(slot)) {
      res.status(400).end();
      return;
    }

    const cacheKey = `${videoId}:${slot}`;
    const now = Date.now();
    const cached = thumbCache.get(cacheKey);
    if (cached && cached.expiresAt > now) {
      res.setHeader('Content-Type', cached.contentType);
      res.setHeader('Cache-Control', 'public, max-age=3600');
      res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
      res.send(cached.buf);
      return;
    }

    try {
      const upstream = await fetch(`https://i.ytimg.com/vi/${videoId}/${slot}.jpg`, {
        signal: AbortSignal.timeout(4500),
      });
      if (!upstream.ok) {
        res.status(404).end();
        return;
      }
      const arr = await upstream.arrayBuffer();
      const buf = Buffer.from(arr);
      const contentType = upstream.headers.get('content-type') || 'image/jpeg';

      if (thumbCache.size >= 80) {
        const oldestKey = thumbCache.keys().next().value;
        if (oldestKey) thumbCache.delete(oldestKey);
      }
      thumbCache.set(cacheKey, { buf, contentType, expiresAt: now + 15 * 60 * 1000 });

      res.setHeader('Content-Type', contentType);
      res.setHeader('Cache-Control', 'public, max-age=3600');
      res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
      res.send(buf);
    } catch {
      res.status(502).end();
    }
  });

  // Host-only built-in YouTube & YouTube Music search endpoint (zero API keys, SSRF-safe)
  app.get('/api/media/search', async (req: Request, res: Response) => {
    try {
      const rl = searchLimiter.consume(getClientIp(req));
      if (!rl.allowed) {
        res.status(429).json({ error: 'Too many searches right now. Please wait a few seconds.' });
        return;
      }

      const codeCheck = validateRoomCode(String(req.query['roomCode'] || ''));
      if (!codeCheck.valid) {
        res.status(400).json({ error: 'Valid room code is required to search.' });
        return;
      }

      const token = String(req.headers['x-session-token'] || '').trim();
      if (!token) {
        res.status(401).json({ error: 'Missing room session token.' });
        return;
      }

      const verified = await verifyParticipantSession(codeCheck.normalized, token);
      if (!verified) {
        res.status(401).json({ error: 'Session is invalid or expired.' });
        return;
      }

      if (!verified.participant.isHost) {
        res.status(403).json({ error: 'In-app search is only available to the room host.' });
        return;
      }

      const query = String(req.query['q'] || '').trim().slice(0, 120);
      if (query.length < 2) {
        res.status(400).json({ error: 'Type at least 2 characters to search.' });
        return;
      }

      const source: MediaSource =
        req.query['source'] === 'youtube_music' ? 'youtube_music' : 'youtube';

      const results = await searchYouTubeVideos(query, source);
      res.json({ results });
    } catch (error) {
      console.error('GET /api/media/search failed:', error);
      res.status(502).json({ error: 'Could not reach YouTube search right now. Try pasting a direct link.' });
    }
  });

  // LRCLib synchronized lyrics proxy
  app.get('/api/lyrics', async (req: Request, res: Response) => {
    try {
      const track = String(req.query['track'] || '').trim().slice(0, 140);
      const artist = String(req.query['artist'] || '').trim().slice(0, 100);
      const durationNum = Number(req.query['duration']);
      const duration = Number.isFinite(durationNum) && durationNum > 0 ? durationNum : undefined;

      const payload = await lookupLyricsFromLrcLib({ track, artist, duration });
      res.json(payload);
    } catch (error) {
      console.error('GET /api/lyrics failed:', error);
      res.status(500).json({
        found: false,
        syncType: 'none',
        lines: [],
        source: 'LRCLib',
        message: 'Could not retrieve lyrics right now.',
      });
    }
  });

  // --- HTTP + WEBSOCKET SERVER ---
  const server = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (request, socket, head) => {
    try {
      const url = new URL(request.url || '/', `http://${request.headers.host || 'localhost'}`);
      if (url.pathname === '/ws') {
        wss.handleUpgrade(request, socket, head, (ws) => {
          wss.emit('connection', ws, request);
        });
        return;
      }
      // In production (no Vite HMR), reject unexpected upgrade paths cleanly
      if (process.env['NODE_ENV'] === 'production') {
        socket.destroy();
      }
    } catch {
      socket.destroy();
    }
  });

  // WebSocket heartbeat to detect silent network drops cleanly
  const wsHeartbeatInterval = setInterval(() => {
    for (const clients of roomSockets.values()) {
      for (const client of clients) {
        if (!client.isAlive) {
          client.ws.terminate();
          continue;
        }
        client.isAlive = false;
        client.ws.ping();
      }
    }
  }, 25_000);

  wss.on('close', () => clearInterval(wsHeartbeatInterval));

  wss.on('connection', (ws: WebSocket) => {
    let clientCtx: ConnectedClient | null = null;

    ws.on('pong', () => {
      if (clientCtx) clientCtx.isAlive = true;
    });

    ws.on('message', async (rawData) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(rawData.toString()) as Record<string, unknown>;
      } catch {
        sendJson(ws, { type: 'error', message: 'Malformed real-time payload.' });
        return;
      }

      const eventType = String(msg.type || '');

      // Clock synchronization ping (allowed immediately after connect)
      if (eventType === 'clock:ping') {
        sendJson(ws, {
          type: 'clock:pong',
          clientSentAt: typeof msg.clientSentAt === 'number' ? msg.clientSentAt : Date.now(),
          serverTime: Date.now(),
        });
        return;
      }

      // Authenticate and subscribe to room channel
      if (eventType === 'auth') {
        const codeCheck = validateRoomCode(String(msg.roomCode || ''));
        const sessionToken = String(msg.sessionToken || '').trim();
        if (!codeCheck.valid || !sessionToken) {
          sendJson(ws, { type: 'auth:error', message: 'Invalid room credentials.' });
          ws.close(4001, 'Unauthorized');
          return;
        }

        try {
          const verified = await verifyParticipantSession(codeCheck.normalized, sessionToken);
          if (!verified) {
            sendJson(ws, {
              type: 'auth:error',
              message: 'Session expired or you were removed from this room.',
            });
            ws.close(4001, 'Unauthorized');
            return;
          }

          await setParticipantOnlineStatus(verified.participant.id, true);

          clientCtx = {
            ws,
            roomCode: verified.room.roomCode,
            roomId: verified.room.id,
            participantId: verified.participant.id,
            sessionToken,
            displayName: verified.participant.displayName,
            isHost: verified.participant.isHost,
            isAlive: true,
          };

          let set = roomSockets.get(clientCtx.roomCode);
          if (!set) {
            set = new Set<ConnectedClient>();
            roomSockets.set(clientCtx.roomCode, set);
          }
          // Close any stale duplicate socket for the same participant
          for (const existing of set) {
            if (existing.participantId === clientCtx.participantId && existing.ws !== ws) {
              set.delete(existing);
              existing.ws.close(4000, 'Replaced by newer connection');
            }
          }
          set.add(clientCtx);
          cancelEmptyRoomTimer(clientCtx.roomCode);

          if (clientCtx.isHost) {
            cancelHostGraceTimer(clientCtx.roomCode);
          }

          const graceEndsAt = hostGraceTimers.get(clientCtx.roomCode)?.endsAt ?? null;
          const snapshot = await getRoomSnapshotByCode(clientCtx.roomCode, graceEndsAt);
          if (!snapshot) {
            sendJson(ws, { type: 'room:closed', reason: 'Room is no longer active.' });
            ws.close(4004, 'Room closed');
            return;
          }

          roomSettingsCache.set(clientCtx.roomId, snapshot.settings);
          snapshot.participants = enrichParticipantsWithQueueAccess(
            clientCtx.roomId,
            snapshot.participants,
          );
          snapshot.polls = roomPolls.get(clientCtx.roomId) ?? [];

          sendJson(ws, {
            type: 'room:snapshot',
            room: snapshot,
            selfParticipantId: clientCtx.participantId,
            serverTime: Date.now(),
          });

          broadcastToRoom(
            clientCtx.roomCode,
            {
              type: 'participants:updated',
              participants: snapshot.participants,
            },
            clientCtx.participantId,
          );
        } catch (err) {
          console.error('WS auth error:', err);
          sendJson(ws, { type: 'auth:error', message: 'Unable to connect to room right now.' });
        }
        return;
      }

      if (!clientCtx) {
        sendJson(ws, { type: 'error', message: 'Authenticate before sending room events.' });
        return;
      }

      // Fast-path transient emoji reactions without hitting PostgreSQL on every tap
      if (eventType === 'reaction:emit') {
        const rl = reactionLimiter.consume(clientCtx.participantId);
        if (!rl.allowed) return;
        const cachedSettings = roomSettingsCache.get(clientCtx.roomId);
        if (cachedSettings && !cachedSettings.allowReactions) {
          sendJson(ws, { type: 'error', message: 'Reactions are currently disabled in this room.' });
          return;
        }
        const emoji = String(msg.emoji || '');
        if (!ALLOWED_REACTION_EMOJIS.includes(emoji as (typeof ALLOWED_REACTION_EMOJIS)[number])) {
          return;
        }
        broadcastToRoom(clientCtx.roomCode, {
          type: 'reaction:broadcast',
          reaction: {
            id: crypto.randomUUID(),
            emoji,
            authorName: clientCtx.displayName,
            createdAt: Date.now(),
            xOffset: Math.floor(Math.random() * 76) + 12,
          },
        });
        return;
      }

      // Re-verify live DB permissions for persistent & privileged actions
      const verified = await verifyParticipantSession(clientCtx.roomCode, clientCtx.sessionToken);
      if (!verified) {
        sendJson(ws, { type: 'room:closed', reason: 'Room closed or session invalidated.' });
        ws.close(4001, 'Session invalid');
        return;
      }
      clientCtx.isHost = verified.participant.isHost;

      try {
        switch (eventType) {
          case 'playback:update': {
            if (!verified.participant.isHost) {
              sendJson(ws, {
                type: 'error',
                message: 'Only the room host can control shared playback.',
              });
              return;
            }

            const rl = playbackCommandLimiter.consume(clientCtx.participantId);
            if (!rl.allowed) return;

            const validStates: PlaybackStatus[] = ['idle', 'playing', 'paused', 'buffering', 'ended'];
            const nextState = validStates.includes(msg.state as PlaybackStatus)
              ? (msg.state as PlaybackStatus)
              : undefined;
            const nextSource: MediaSource | undefined =
              msg.mediaSource === 'youtube' || msg.mediaSource === 'youtube_music'
                ? msg.mediaSource
                : undefined;

            const rawVideoId = msg.videoId === null ? null : typeof msg.videoId === 'string' ? msg.videoId : undefined;
            if (rawVideoId && !/^[A-Za-z0-9_-]{11}$/.test(rawVideoId)) {
              sendJson(ws, { type: 'error', message: 'Invalid YouTube video ID.' });
              return;
            }

            const rawPlaylistId =
              msg.playlistId === null
                ? null
                : typeof msg.playlistId === 'string'
                  ? msg.playlistId
                  : undefined;
            if (rawPlaylistId && !/^[A-Za-z0-9_-]{10,80}$/.test(rawPlaylistId)) {
              sendJson(ws, { type: 'error', message: 'Invalid YouTube playlist ID.' });
              return;
            }

            const pos =
              typeof msg.position === 'number' && Number.isFinite(msg.position)
                ? Math.max(0, msg.position)
                : undefined;
            const rate =
              typeof msg.playbackRate === 'number' &&
              Number.isFinite(msg.playbackRate) &&
              msg.playbackRate >= 0.25 &&
              msg.playbackRate <= 2
                ? msg.playbackRate
                : undefined;
            const dur =
              typeof msg.duration === 'number' && Number.isFinite(msg.duration) && msg.duration >= 0
                ? msg.duration
                : msg.duration === null
                  ? null
                  : undefined;

            let playlist: PlaylistItem[] | undefined;
            if (Array.isArray(msg.playlist)) {
              playlist = msg.playlist.slice(0, 100).map((item) => {
                const it = item as Partial<PlaylistItem>;
                return {
                  id: typeof it.id === 'string' ? it.id : crypto.randomUUID(),
                  videoId: typeof it.videoId === 'string' ? it.videoId : '',
                  title: typeof it.title === 'string' ? it.title.slice(0, 140) : 'Untitled Video',
                  author: typeof it.author === 'string' ? it.author.slice(0, 80) : 'YouTube',
                  source: (it.source === 'youtube_music' ? 'youtube_music' : 'youtube') as MediaSource,
                  addedBy: typeof it.addedBy === 'string' ? it.addedBy.slice(0, 28) : clientCtx!.displayName,
                  duration: typeof it.duration === 'number' ? it.duration : null,
                };
              }).filter((it) => /^[A-Za-z0-9_-]{11}$/.test(it.videoId));
            }

            const playlistIndex =
              typeof msg.playlistIndex === 'number' && Number.isInteger(msg.playlistIndex) && msg.playlistIndex >= 0
                ? msg.playlistIndex
                : undefined;

            const updatedPlayback = await updateRoomPlaybackInDb(clientCtx.roomId, {
              mediaSource: nextSource,
              currentMediaId: rawVideoId,
              currentPlaylistId: rawPlaylistId,
              currentMediaTitle:
                msg.title === null
                  ? null
                  : typeof msg.title === 'string'
                    ? msg.title.slice(0, 160)
                    : undefined,
              currentMediaAuthor:
                msg.author === null
                  ? null
                  : typeof msg.author === 'string'
                    ? msg.author.slice(0, 100)
                    : undefined,
              currentMediaDuration: dur,
              currentPosition: pos,
              playbackState: nextState,
              playbackRate: rate,
              playlistData: playlist,
              playlistIndex,
            });

            if (updatedPlayback) {
              // If media videoId changed, also fetch persistent comments for that video in this room
              const mediaChanged =
                rawVideoId !== undefined && rawVideoId !== verified.room.currentMediaId;
              const mediaComments =
                mediaChanged && updatedPlayback.videoId
                  ? await getCommentsForMediaInDb(clientCtx.roomId, updatedPlayback.videoId)
                  : undefined;

              broadcastToRoom(clientCtx.roomCode, {
                type: 'playback:state',
                playback: updatedPlayback,
                ...(mediaComments !== undefined ? { comments: mediaComments } : {}),
              });
            }
            break;
          }

          case 'chat:send': {
            const rl = chatLimiter.consume(clientCtx.participantId);
            if (!rl.allowed) {
              sendJson(ws, { type: 'error', message: 'You are sending messages too fast.' });
              return;
            }
            if (verified.participant.isMuted) {
              sendJson(ws, { type: 'error', message: 'You have been muted by the room host.' });
              return;
            }

            const cachedSettings = roomSettingsCache.get(clientCtx.roomId);
            if (cachedSettings && !cachedSettings.allowChat && !verified.participant.isHost) {
              sendJson(ws, { type: 'error', message: 'Chat is currently disabled by the host.' });
              return;
            }

            const textCheck = validateMessageText(typeof msg.message === 'string' ? msg.message : '', 500);
            if (!textCheck.valid) {
              sendJson(ws, { type: 'error', message: textCheck.error });
              return;
            }

            const created = await insertChatMessageInDb({
              roomId: clientCtx.roomId,
              participantId: clientCtx.participantId,
              authorName: verified.participant.displayName,
              message: textCheck.sanitized,
              replyToId: typeof msg.replyToId === 'string' ? msg.replyToId.slice(0, 64) : null,
              replyToAuthor:
                typeof msg.replyToAuthor === 'string' ? msg.replyToAuthor.slice(0, 28) : null,
              replyToExcerpt:
                typeof msg.replyToExcerpt === 'string' ? msg.replyToExcerpt.slice(0, 100) : null,
            });

            broadcastToRoom(clientCtx.roomCode, {
              type: 'chat:message',
              message: created,
            });
            break;
          }

          case 'chat:clear': {
            if (!verified.participant.isHost) {
              sendJson(ws, { type: 'error', message: 'Only the host can clear room chat.' });
              return;
            }
            await clearRoomChatInDb(clientCtx.roomId);
            broadcastToRoom(clientCtx.roomCode, { type: 'chat:cleared' });
            break;
          }

          case 'comment:create': {
            const rl = commentLimiter.consume(clientCtx.participantId);
            if (!rl.allowed) {
              sendJson(ws, { type: 'error', message: 'Please wait before adding another video comment.' });
              return;
            }
            if (verified.participant.isMuted) {
              sendJson(ws, { type: 'error', message: 'You have been muted by the room host.' });
              return;
            }

            const mediaId =
              typeof msg.mediaId === 'string' && /^[A-Za-z0-9_-]{10,80}$/.test(msg.mediaId)
                ? msg.mediaId
                : verified.room.currentMediaId || verified.room.currentPlaylistId;
            if (!mediaId) {
              sendJson(ws, { type: 'error', message: 'Load a video or song before adding a timestamped message.' });
              return;
            }

            const videoTimestamp =
              typeof msg.videoTimestamp === 'number' && Number.isFinite(msg.videoTimestamp)
                ? Math.max(0, msg.videoTimestamp)
                : verified.room.currentPosition;

            const textCheck = validateMessageText(typeof msg.message === 'string' ? msg.message : '', 320);
            if (!textCheck.valid) {
              sendJson(ws, { type: 'error', message: textCheck.error });
              return;
            }

            const created = await insertVideoCommentInDb({
              roomId: clientCtx.roomId,
              participantId: clientCtx.participantId,
              authorName: verified.participant.displayName,
              mediaId,
              videoTimestamp,
              message: textCheck.sanitized,
            });

            broadcastToRoom(clientCtx.roomCode, {
              type: 'comment:created',
              comment: created,
            });
            break;
          }

          case 'request:host': {
            const cachedSettings = roomSettingsCache.get(clientCtx.roomId);
            if (cachedSettings && !cachedSettings.allowParticipantRequests) {
              sendJson(ws, { type: 'error', message: 'Host requests are disabled in room settings.' });
              return;
            }
            const reqType = msg.requestType;
            if (reqType !== 'seek' && reqType !== 'toggle_play' && reqType !== 'queue_add') return;

            let note = typeof msg.note === 'string' ? msg.note.slice(0, 120) : undefined;
            if (reqType === 'queue_add' && typeof msg.url === 'string') {
              const parsed = parseYouTubeUrl(
                msg.url,
                (verified.room.mediaSource as MediaSource) || 'youtube',
              );
              if (!parsed.valid) {
                sendJson(ws, { type: 'error', message: parsed.error || 'Unsupported link.' });
                return;
              }
              note = msg.url.slice(0, 160);
            }

            sendToHost(clientCtx.roomCode, {
              type: 'host:request',
              request: {
                id: crypto.randomUUID(),
                type: reqType,
                fromParticipantId: clientCtx.participantId,
                fromName: verified.participant.displayName,
                timestamp: typeof msg.timestamp === 'number' ? Math.max(0, msg.timestamp) : undefined,
                note,
                createdAt: Date.now(),
              },
            });
            sendJson(ws, { type: 'info', message: 'Request sent to the host.' });
            break;
          }

          case 'host:transfer': {
            if (!verified.participant.isHost) {
              sendJson(ws, { type: 'error', message: 'Only the current host can transfer host rights.' });
              return;
            }
            const targetId = String(msg.targetParticipantId || '');
            if (!targetId || targetId === clientCtx.participantId) return;

            const ok = await transferHostInDb(clientCtx.roomId, targetId);
            if (!ok) {
              sendJson(ws, { type: 'error', message: 'Target participant not found.' });
              return;
            }

            const clients = roomSockets.get(clientCtx.roomCode);
            let newHostName = 'Host';
            if (clients) {
              for (const c of clients) {
                c.isHost = c.participantId === targetId;
                if (c.isHost) newHostName = c.displayName;
              }
            }

            const participants = enrichParticipantsWithQueueAccess(
              clientCtx.roomId,
              await getRoomParticipantsInDb(clientCtx.roomId),
            );
            const foundTarget = participants.find((p) => p.id === targetId);
            if (foundTarget) newHostName = foundTarget.displayName;

            broadcastToRoom(clientCtx.roomCode, {
              type: 'room:host_changed',
              newHostParticipantId: targetId,
              newHostName,
              reason: 'manual',
              participants,
            });
            break;
          }

          case 'participant:queue_access': {
            if (!verified.participant.isHost) {
              sendJson(ws, {
                type: 'error',
                message: 'Only the host can grant or revoke queue editing access.',
              });
              return;
            }
            const targetId = String(msg.targetParticipantId || '');
            const allow = Boolean(msg.canEditQueue);
            if (!targetId || targetId === clientCtx.participantId) return;

            let editors = roomQueueEditors.get(clientCtx.roomId);
            if (!editors) {
              editors = new Set<string>();
              roomQueueEditors.set(clientCtx.roomId, editors);
            }
            if (allow) {
              editors.add(targetId);
            } else {
              editors.delete(targetId);
            }

            const participants = enrichParticipantsWithQueueAccess(
              clientCtx.roomId,
              await getRoomParticipantsInDb(clientCtx.roomId),
            );
            broadcastToRoom(clientCtx.roomCode, {
              type: 'participants:updated',
              participants,
            });
            const target = participants.find((p) => p.id === targetId);
            if (target) {
              broadcastToRoom(clientCtx.roomCode, {
                type: 'info',
                message: allow
                  ? `${target.displayName} can now add and manage the queue.`
                  : `Queue access removed for ${target.displayName}.`,
              });
            }
            break;
          }

          case 'queue:add': {
            if (!canEditRoomQueue(clientCtx.roomId, clientCtx.participantId, verified.participant.isHost)) {
              sendJson(ws, {
                type: 'error',
                message: 'Ask the host for queue access to add videos directly.',
              });
              return;
            }
            const rl = playbackCommandLimiter.consume(clientCtx.participantId);
            if (!rl.allowed) return;

            const rawUrl = typeof msg.url === 'string' ? msg.url.trim() : '';
            const rawVid = typeof msg.videoId === 'string' ? msg.videoId.trim() : '';
            const source: MediaSource =
              msg.source === 'youtube_music' ? 'youtube_music' : 'youtube';

            let videoId = '';
            let resolvedSource: MediaSource = source;
            if (/^[A-Za-z0-9_-]{11}$/.test(rawVid)) {
              videoId = rawVid;
            } else if (rawUrl) {
              const parsed = parseYouTubeUrl(rawUrl, source);
              if (!parsed.valid || !parsed.videoId) {
                sendJson(ws, {
                  type: 'error',
                  message: parsed.error || 'Please provide a valid YouTube video or song link.',
                });
                return;
              }
              videoId = parsed.videoId;
              resolvedSource = parsed.source;
            } else {
              sendJson(ws, { type: 'error', message: 'Invalid video link.' });
              return;
            }

            let title = typeof msg.title === 'string' && msg.title.trim() ? msg.title.trim().slice(0, 160) : '';
            let author = typeof msg.author === 'string' && msg.author.trim() ? msg.author.trim().slice(0, 100) : '';
            if (!title || !author) {
              try {
                const meta = await fetchYouTubeOEmbed(videoId);
                title = title || meta.title;
                author = author || meta.author;
              } catch {
                title = title || `YouTube Video (${videoId})`;
                author = author || (resolvedSource === 'youtube_music' ? 'YouTube Music' : 'YouTube');
              }
            }

            const existingQueue: PlaylistItem[] = Array.isArray(verified.room.playlistData)
              ? verified.room.playlistData
              : [];
            if (existingQueue.length >= 100) {
              sendJson(ws, { type: 'error', message: 'Queue limit reached (100 items max).' });
              return;
            }

            const newItem: PlaylistItem = {
              id: crypto.randomUUID(),
              videoId,
              title,
              author,
              source: resolvedSource,
              addedBy: verified.participant.displayName,
            };
            const nextQueue = [...existingQueue, newItem];
            const shouldAutoStart =
              !verified.room.currentMediaId && !verified.room.currentPlaylistId;

            const updated = await updateRoomPlaybackInDb(clientCtx.roomId, {
              playlistData: nextQueue,
              ...(shouldAutoStart
                ? {
                    mediaSource: resolvedSource,
                    currentMediaId: newItem.videoId,
                    currentPlaylistId: null,
                    currentMediaTitle: newItem.title,
                    currentMediaAuthor: newItem.author,
                    currentMediaDuration: null,
                    currentPosition: 0,
                    playbackState: 'playing',
                    playlistIndex: nextQueue.length - 1,
                  }
                : {}),
            });

            if (updated) {
              const comments = updated.videoId
                ? await getCommentsForMediaInDb(clientCtx.roomId, updated.videoId)
                : [];
              broadcastToRoom(clientCtx.roomCode, {
                type: 'playback:state',
                playback: updated,
                ...(shouldAutoStart ? { comments } : {}),
                serverTime: Date.now(),
              });
              broadcastToRoom(clientCtx.roomCode, {
                type: 'info',
                message: `${verified.participant.displayName} added "${newItem.title}" to the queue.`,
              });
            }
            break;
          }

          case 'queue:remove': {
            if (!canEditRoomQueue(clientCtx.roomId, clientCtx.participantId, verified.participant.isHost)) {
              sendJson(ws, {
                type: 'error',
                message: 'You do not have permission to edit the queue.',
              });
              return;
            }
            const itemId = String(msg.itemId || '').trim();
            if (!itemId) return;

            const existingQueue: PlaylistItem[] = Array.isArray(verified.room.playlistData)
              ? verified.room.playlistData
              : [];
            const idx = existingQueue.findIndex((i) => i.id === itemId);
            if (idx === -1) return;

            const curIdx = Math.max(0, Math.min(existingQueue.length - 1, verified.room.playlistIndex));
            const isRemovingCurrent =
              idx === curIdx && existingQueue[idx]?.videoId === verified.room.currentMediaId;
            const nextQueue = existingQueue.filter((i) => i.id !== itemId);

            let patch: Parameters<typeof updateRoomPlaybackInDb>[1];
            if (nextQueue.length === 0) {
              patch = {
                playlistData: [],
                playlistIndex: 0,
                ...(isRemovingCurrent
                  ? {
                      currentMediaId: null,
                      currentPlaylistId: null,
                      currentMediaTitle: null,
                      currentMediaAuthor: null,
                      currentMediaDuration: null,
                      currentPosition: 0,
                      playbackState: 'idle',
                    }
                  : {}),
              };
            } else if (isRemovingCurrent) {
              const nextIdx = Math.min(idx, nextQueue.length - 1);
              const nextItem = nextQueue[nextIdx];
              patch = {
                playlistData: nextQueue,
                playlistIndex: nextIdx,
                mediaSource: nextItem.source,
                currentMediaId: nextItem.videoId,
                currentPlaylistId: null,
                currentMediaTitle: nextItem.title,
                currentMediaAuthor: nextItem.author,
                currentMediaDuration: nextItem.duration ?? null,
                currentPosition: 0,
                playbackState: 'playing',
              };
            } else {
              const nextIndex = Math.max(
                0,
                Math.min(nextQueue.length - 1, idx < curIdx ? curIdx - 1 : curIdx),
              );
              patch = { playlistData: nextQueue, playlistIndex: nextIndex };
            }

            const updated = await updateRoomPlaybackInDb(clientCtx.roomId, patch);
            if (updated) {
              const comments = updated.videoId
                ? await getCommentsForMediaInDb(clientCtx.roomId, updated.videoId)
                : [];
              broadcastToRoom(clientCtx.roomCode, {
                type: 'playback:state',
                playback: updated,
                ...(isRemovingCurrent ? { comments } : {}),
                serverTime: Date.now(),
              });
            }
            break;
          }

          case 'queue:select': {
            if (!canEditRoomQueue(clientCtx.roomId, clientCtx.participantId, verified.participant.isHost)) {
              sendJson(ws, {
                type: 'error',
                message: 'You do not have permission to change the active queue track.',
              });
              return;
            }
            const index = typeof msg.index === 'number' ? Math.floor(msg.index) : -1;
            const existingQueue: PlaylistItem[] = Array.isArray(verified.room.playlistData)
              ? verified.room.playlistData
              : [];
            const item = existingQueue[index];
            if (!item) return;

            const updated = await updateRoomPlaybackInDb(clientCtx.roomId, {
              mediaSource: item.source,
              currentMediaId: item.videoId,
              currentPlaylistId: null,
              currentMediaTitle: item.title,
              currentMediaAuthor: item.author,
              currentMediaDuration: item.duration ?? null,
              currentPosition: 0,
              playbackState: 'playing',
              playlistIndex: index,
            });

            if (updated) {
              const comments = await getCommentsForMediaInDb(clientCtx.roomId, item.videoId);
              broadcastToRoom(clientCtx.roomCode, {
                type: 'playback:state',
                playback: updated,
                comments,
                serverTime: Date.now(),
              });
            }
            break;
          }

          case 'poll:create': {
            if (verified.participant.isMuted) {
              sendJson(ws, { type: 'error', message: 'You are muted by the room host.' });
              return;
            }
            const cachedSettings = roomSettingsCache.get(clientCtx.roomId);
            if (cachedSettings && !cachedSettings.allowChat && !verified.participant.isHost) {
              sendJson(ws, { type: 'error', message: 'Chat is disabled by the room host.' });
              return;
            }
            const rl = pollLimiter.consume(clientCtx.participantId);
            if (!rl.allowed) {
              sendJson(ws, { type: 'error', message: 'Please wait a moment before creating another poll.' });
              return;
            }

            const question = typeof msg.question === 'string' ? msg.question.replace(/\s+/g, ' ').trim().slice(0, 140) : '';
            const rawOptions = Array.isArray(msg.options) ? msg.options : [];
            const cleanedOptions: string[] = [];
            const seenOpt = new Set<string>();
            for (const opt of rawOptions) {
              if (typeof opt !== 'string') continue;
              const text = opt.replace(/\s+/g, ' ').trim().slice(0, 60);
              if (!text || seenOpt.has(text.toLowerCase())) continue;
              seenOpt.add(text.toLowerCase());
              cleanedOptions.push(text);
              if (cleanedOptions.length >= 5) break;
            }

            if (question.length < 2 || cleanedOptions.length < 2) {
              sendJson(ws, {
                type: 'error',
                message: 'A poll needs a question and at least 2 distinct options.',
              });
              return;
            }

            const poll: RoomPoll = {
              id: crypto.randomUUID(),
              roomCode: clientCtx.roomCode,
              creatorParticipantId: clientCtx.participantId,
              creatorName: verified.participant.displayName,
              question,
              options: cleanedOptions.map((label) => ({
                id: crypto.randomUUID(),
                label,
                voterIds: [],
              })),
              isClosed: false,
              createdAt: new Date().toISOString(),
            };

            const existingPolls = roomPolls.get(clientCtx.roomId) ?? [];
            const nextPolls = [...existingPolls.slice(-9), poll];
            roomPolls.set(clientCtx.roomId, nextPolls);

            broadcastToRoom(clientCtx.roomCode, {
              type: 'poll:created',
              poll,
            });
            break;
          }

          case 'poll:vote': {
            const pollId = String(msg.pollId || '').trim();
            const optionId = String(msg.optionId || '').trim();
            if (!pollId || !optionId) return;

            const polls = roomPolls.get(clientCtx.roomId);
            if (!polls) return;
            const poll = polls.find((p) => p.id === pollId);
            if (!poll || poll.isClosed) return;
            const targetOpt = poll.options.find((o) => o.id === optionId);
            if (!targetOpt) return;

            const voterId = clientCtx.participantId;
            const alreadyVotedThis = targetOpt.voterIds.includes(voterId);
            for (const opt of poll.options) {
              opt.voterIds = opt.voterIds.filter((id) => id !== voterId);
            }
            if (!alreadyVotedThis) {
              targetOpt.voterIds.push(voterId);
            }

            broadcastToRoom(clientCtx.roomCode, {
              type: 'poll:updated',
              poll,
            });
            break;
          }

          case 'poll:close': {
            const pollId = String(msg.pollId || '').trim();
            if (!pollId) return;
            const polls = roomPolls.get(clientCtx.roomId);
            if (!polls) return;
            const poll = polls.find((p) => p.id === pollId);
            if (!poll) return;

            if (!verified.participant.isHost && poll.creatorParticipantId !== clientCtx.participantId) {
              sendJson(ws, { type: 'error', message: 'Only the poll creator or host can close this poll.' });
              return;
            }
            poll.isClosed = true;
            broadcastToRoom(clientCtx.roomCode, {
              type: 'poll:updated',
              poll,
            });
            break;
          }

          case 'participant:mute': {
            if (!verified.participant.isHost) {
              sendJson(ws, { type: 'error', message: 'Only the host can mute participants.' });
              return;
            }
            const targetId = String(msg.targetParticipantId || '');
            const muted = Boolean(msg.isMuted);
            await setParticipantMutedInDb(clientCtx.roomId, targetId, muted);
            const participants = enrichParticipantsWithQueueAccess(
              clientCtx.roomId,
              await getRoomParticipantsInDb(clientCtx.roomId),
            );
            broadcastToRoom(clientCtx.roomCode, { type: 'participants:updated', participants });
            break;
          }

          case 'participant:kick': {
            if (!verified.participant.isHost) {
              sendJson(ws, { type: 'error', message: 'Only the host can remove participants.' });
              return;
            }
            const targetId = String(msg.targetParticipantId || '');
            const removed = await removeParticipantInDb(clientCtx.roomId, targetId);
            if (removed) {
              roomQueueEditors.get(clientCtx.roomId)?.delete(targetId);
              const clients = roomSockets.get(clientCtx.roomCode);
              if (clients) {
                for (const c of clients) {
                  if (c.participantId === targetId) {
                    sendJson(c.ws, {
                      type: 'participant:kicked',
                      message: 'You were removed from the room by the host.',
                    });
                    c.ws.close(4003, 'Removed by host');
                    clients.delete(c);
                  }
                }
              }
              const participants = enrichParticipantsWithQueueAccess(
                clientCtx.roomId,
                await getRoomParticipantsInDb(clientCtx.roomId),
              );
              broadcastToRoom(clientCtx.roomCode, { type: 'participants:updated', participants });
            }
            break;
          }

          case 'settings:update': {
            if (!verified.participant.isHost) {
              sendJson(ws, { type: 'error', message: 'Only the host can change room settings.' });
              return;
            }
            const patch: Record<string, unknown> = {};
            if (typeof msg.allowChat === 'boolean') patch.allowChat = msg.allowChat;
            if (typeof msg.allowReactions === 'boolean') patch.allowReactions = msg.allowReactions;
            if (typeof msg.allowParticipantRequests === 'boolean') {
              patch.allowParticipantRequests = msg.allowParticipantRequests;
            }
            if (typeof msg.lyricsEnabled === 'boolean') patch.lyricsEnabled = msg.lyricsEnabled;
            if (msg.defaultCaptionLang === null || msg.defaultCaptionLang === '') {
              patch.defaultCaptionLang = null;
            } else if (
              typeof msg.defaultCaptionLang === 'string' &&
              /^[a-zA-Z]{2,3}(-[a-zA-Z0-9]{2,8})*$/.test(msg.defaultCaptionLang.trim())
            ) {
              patch.defaultCaptionLang = msg.defaultCaptionLang.trim().slice(0, 16);
            }
            if (typeof msg.maxParticipants === 'number') {
              patch.maxParticipants = Math.round(msg.maxParticipants);
            }
            if (msg.roomVisibility === 'code_only' || msg.roomVisibility === 'unlisted') {
              patch.roomVisibility = msg.roomVisibility;
            }
            if (typeof msg.roomName === 'string' && msg.roomName.trim()) {
              patch.roomName = validateRoomName(msg.roomName);
            }

            const updated = await updateRoomSettingsInDb(clientCtx.roomId, patch);
            roomSettingsCache.set(clientCtx.roomId, updated.settings);
            broadcastToRoom(clientCtx.roomCode, {
              type: 'settings:updated',
              settings: updated.settings,
              ...(updated.roomName ? { roomName: updated.roomName } : {}),
            });
            break;
          }

          case 'room:close': {
            if (!verified.participant.isHost) {
              sendJson(ws, { type: 'error', message: 'Only the host can close the room.' });
              return;
            }
            cancelEmptyRoomTimer(clientCtx.roomCode);
            cancelHostGraceTimer(clientCtx.roomCode);
            cleanupRoomMemoryState(clientCtx.roomId);
            await closeRoomInDb(clientCtx.roomId);
            broadcastToRoom(clientCtx.roomCode, {
              type: 'room:closed',
              reason: 'The host ended this SyncRoom session.',
            });
            const clients = roomSockets.get(clientCtx.roomCode);
            if (clients) {
              for (const c of clients) {
                c.ws.close(4004, 'Room closed');
              }
              roomSockets.delete(clientCtx.roomCode);
            }
            break;
          }

          default:
            break;
        }
      } catch (error) {
        console.error(`WS handler error (${eventType}):`, error);
        sendJson(ws, { type: 'error', message: 'An error occurred processing that action.' });
      }
    });

    ws.on('close', async () => {
      if (!clientCtx) return;
      const { roomCode, roomId, participantId, isHost } = clientCtx;
      const set = roomSockets.get(roomCode);
      let remainingSockets = 0;
      if (set) {
        set.delete(clientCtx);
        remainingSockets = set.size;
        if (set.size === 0) {
          roomSockets.delete(roomCode);
          roomSettingsCache.delete(roomId);
          cancelHostGraceTimer(roomCode);
        }
      }

      await setParticipantOnlineStatus(participantId, false);
      try {
        if (remainingSockets === 0) {
          // Schedule automatic DB cleanup if nobody reconnects within 10 minutes
          scheduleEmptyRoomCleanup(roomCode, roomId);
          return;
        }
        const participants = enrichParticipantsWithQueueAccess(
          roomId,
          await getRoomParticipantsInDb(roomId),
        );
        broadcastToRoom(roomCode, { type: 'participants:updated', participants });

        if (isHost && roomSockets.has(roomCode) && (roomSockets.get(roomCode)?.size ?? 0) > 0) {
          scheduleHostGraceTimer(roomCode, roomId, participantId);
        }
      } catch {
        // Ignore if room was already closed/deleted
      }
    });
  });

  // --- VITE / STATIC FRONTEND SERVING ---
  if (process.env['NODE_ENV'] === 'production') {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const hmrDisabled = process.env['DISABLE_HMR'] === 'true';
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        ws: { server },
        hmr: hmrDisabled ? false : { server },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`SyncRoom server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
