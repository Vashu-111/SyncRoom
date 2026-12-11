import crypto from 'crypto';
import { and, asc, desc, eq, gt, lt, or } from 'drizzle-orm';
import { db } from './index.ts';
import {
  messages,
  roomParticipants,
  rooms,
  roomSettings,
  users,
  videoComments,
  type PlaylistItemRow,
} from './schema.ts';
import type {
  ChatMessage,
  MediaSource,
  Participant,
  PlaybackState,
  PlaybackStatus,
  RoomSettings,
  RoomSnapshot,
  VideoComment,
} from '../types/syncroom.ts';

// Safe alphanumeric alphabet omitting visually ambiguous characters (0, O, 1, I)
const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ROOM_TTL_MS = 4 * 60 * 60 * 1000; // 4 hours max inactivity TTL
const ABANDONED_EMPTY_ROOM_MS = 15 * 60 * 1000; // 15 minutes with 0 online participants

export function hashSessionToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export function generateSessionToken(): string {
  return crypto.randomBytes(32).toString('hex');
}

export function generateSecureRoomCode(): string {
  const bytes = crypto.randomBytes(4);
  let code = '';
  for (let i = 0; i < 4; i++) {
    code += ROOM_CODE_ALPHABET[bytes[i] % ROOM_CODE_ALPHABET.length];
  }
  return code;
}

export async function getOrCreateUser(uid: string, email: string, displayName?: string | null) {
  try {
    const result = await db
      .insert(users)
      .values({
        uid,
        email,
        displayName: displayName ?? null,
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          email,
          ...(displayName ? { displayName } : {}),
        },
      })
      .returning();
    return result[0];
  } catch (error) {
    console.error('Database user upsert failed:', error);
    throw new Error('Failed to synchronize user account.', { cause: error });
  }
}

export async function cleanupExpiredRooms(): Promise<number> {
  try {
    const now = new Date();
    // 1. Delete expired or already-closed rooms immediately (cascades participants, chat, comments, settings)
    const deletedExpiredOrClosed = await db
      .delete(rooms)
      .where(or(lt(rooms.expiresAt, now), eq(rooms.isClosed, true)))
      .returning({ id: rooms.id });

    // 2. Delete abandoned rooms that have been idle for >15 min with zero online participants
    const staleCutoff = new Date(now.getTime() - ABANDONED_EMPTY_ROOM_MS);
    const candidateRooms = await db
      .select({ id: rooms.id })
      .from(rooms)
      .where(lt(rooms.updatedAt, staleCutoff));

    let deletedAbandoned = 0;
    for (const candidate of candidateRooms) {
      const onlineRows = await db
        .select({ id: roomParticipants.id })
        .from(roomParticipants)
        .where(and(eq(roomParticipants.roomId, candidate.id), eq(roomParticipants.isOnline, true)))
        .limit(1);

      if (onlineRows.length === 0) {
        await db.delete(rooms).where(eq(rooms.id, candidate.id));
        deletedAbandoned++;
      }
    }

    return deletedExpiredOrClosed.length + deletedAbandoned;
  } catch (error) {
    console.error('Expired rooms cleanup error:', error);
    return 0;
  }
}

export async function deleteRoomInDb(roomId: string): Promise<void> {
  try {
    await db.delete(rooms).where(eq(rooms.id, roomId));
  } catch (error) {
    console.error('Database deleteRoom failed:', error);
  }
}

export async function deleteRoomIfEmptyInDb(roomId: string): Promise<boolean> {
  try {
    const onlineRows = await db
      .select({ id: roomParticipants.id })
      .from(roomParticipants)
      .where(and(eq(roomParticipants.roomId, roomId), eq(roomParticipants.isOnline, true)))
      .limit(1);

    if (onlineRows.length > 0) return false;

    const deleted = await db.delete(rooms).where(eq(rooms.id, roomId)).returning({ id: rooms.id });
    return deleted.length > 0;
  } catch (error) {
    console.error('Database deleteRoomIfEmpty failed:', error);
    return false;
  }
}

async function allocateUniqueRoomCode(): Promise<string> {
  const now = new Date();
  for (let attempt = 0; attempt < 25; attempt++) {
    const candidate = generateSecureRoomCode();
    const existing = await db
      .select({ id: rooms.id })
      .from(rooms)
      .where(and(eq(rooms.roomCode, candidate), eq(rooms.isClosed, false), gt(rooms.expiresAt, now)))
      .limit(1);

    if (existing.length === 0) {
      return candidate;
    }
  }
  throw new Error('Could not allocate a unique room code. Please try again.');
}

export async function createRoomInDb(params: {
  roomName: string;
  displayName: string;
  mediaSource: MediaSource;
  firebaseUserId?: number | null;
}) {
  try {
    const roomId = crypto.randomUUID();
    const participantId = crypto.randomUUID();
    const rawSessionToken = generateSessionToken();
    const sessionTokenHash = hashSessionToken(rawSessionToken);
    const roomCode = await allocateUniqueRoomCode();
    const now = new Date();
    const expiresAt = new Date(now.getTime() + ROOM_TTL_MS);

    await db.insert(rooms).values({
      id: roomId,
      roomCode,
      hostUserId: params.firebaseUserId ?? null,
      hostParticipantId: participantId,
      roomName: params.roomName,
      mediaSource: params.mediaSource,
      currentPosition: 0,
      playbackState: 'idle',
      playbackRate: 1,
      playbackRevision: 1,
      playbackUpdatedAt: Date.now(),
      playlistData: [],
      playlistIndex: 0,
      isClosed: false,
      expiresAt,
    });

    await db.insert(roomSettings).values({
      roomId,
      allowChat: true,
      allowReactions: true,
      allowParticipantRequests: true,
      maxParticipants: 25,
      roomVisibility: 'code_only',
      lyricsEnabled: true,
      defaultCaptionLang: null,
    });

    await db.insert(roomParticipants).values({
      id: participantId,
      roomId,
      sessionTokenHash,
      userId: params.firebaseUserId ?? null,
      displayName: params.displayName,
      isHost: true,
      isMuted: false,
      isOnline: true,
    });

    const snapshot = await getRoomSnapshotByCode(roomCode);
    if (!snapshot) {
      throw new Error('Created room could not be loaded.');
    }

    return {
      room: snapshot,
      participantId,
      sessionToken: rawSessionToken,
    };
  } catch (error) {
    console.error('Database createRoom failed:', error);
    throw new Error('Could not create room right now. Please try again.', { cause: error });
  }
}

export async function getActiveRoomByCode(roomCode: string) {
  try {
    const rows = await db
      .select()
      .from(rooms)
      .where(and(eq(rooms.roomCode, roomCode), eq(rooms.isClosed, false)))
      .orderBy(desc(rooms.createdAt))
      .limit(1);

    const room = rows[0];
    if (!room) return null;
    if (room.expiresAt.getTime() <= Date.now()) {
      return { ...room, expired: true as const };
    }
    return { ...room, expired: false as const };
  } catch (error) {
    console.error('Database getActiveRoomByCode failed:', error);
    throw new Error('Could not look up room.', { cause: error });
  }
}

export async function joinRoomInDb(params: {
  roomCode: string;
  displayName: string;
  firebaseUserId?: number | null;
  previousSessionToken?: string | null;
}) {
  try {
    const room = await getActiveRoomByCode(params.roomCode);
    if (!room) {
      return { error: 'Room not found. Double-check the 4-character code.', status: 404 as const };
    }
    if (room.expired) {
      return { error: 'This room has expired. Ask the host to create a new room.', status: 410 as const };
    }

    const [settingsRows, existingParticipants] = await Promise.all([
      db.select().from(roomSettings).where(eq(roomSettings.roomId, room.id)).limit(1),
      db.select().from(roomParticipants).where(eq(roomParticipants.roomId, room.id)),
    ]);

    const settings = settingsRows[0];
    const maxParticipants = settings?.maxParticipants ?? 25;

    // 1. Reclaim existing participant by same-device session token OR signed-in Firebase account
    let reclaimTarget = null as (typeof existingParticipants)[number] | null;
    if (params.previousSessionToken) {
      const prevHash = hashSessionToken(params.previousSessionToken);
      reclaimTarget = existingParticipants.find((p) => p.sessionTokenHash === prevHash) ?? null;
    }
    if (!reclaimTarget && params.firebaseUserId) {
      const userMatches = existingParticipants.filter((p) => p.userId === params.firebaseUserId);
      reclaimTarget = userMatches.find((p) => p.isHost) ?? userMatches[0] ?? null;
    }

    const isOriginalRoomOwner = Boolean(
      params.firebaseUserId && room.hostUserId && room.hostUserId === params.firebaseUserId,
    );

    if (reclaimTarget) {
      const rawSessionToken = generateSessionToken();
      const sessionTokenHash = hashSessionToken(rawSessionToken);
      const shouldBeHost = reclaimTarget.isHost || isOriginalRoomOwner;
      let hostRestored = false;

      if (shouldBeHost && !reclaimTarget.isHost) {
        await db
          .update(roomParticipants)
          .set({ isHost: false })
          .where(eq(roomParticipants.roomId, room.id));
        await db
          .update(rooms)
          .set({ hostParticipantId: reclaimTarget.id, updatedAt: new Date() })
          .where(eq(rooms.id, room.id));
        hostRestored = true;
      }

      // Clean up any duplicate offline rows belonging to the exact same Firebase user in this room
      if (params.firebaseUserId) {
        const duplicateRows = existingParticipants.filter(
          (p) => p.userId === params.firebaseUserId && p.id !== reclaimTarget!.id && !p.isOnline,
        );
        for (const dup of duplicateRows) {
          await db.delete(roomParticipants).where(eq(roomParticipants.id, dup.id));
        }
      }

      await db
        .update(roomParticipants)
        .set({
          sessionTokenHash,
          userId: params.firebaseUserId ?? reclaimTarget.userId,
          isHost: shouldBeHost,
          isOnline: true,
          lastSeenAt: new Date(),
        })
        .where(eq(roomParticipants.id, reclaimTarget.id));

      await db
        .update(rooms)
        .set({ updatedAt: new Date(), expiresAt: new Date(Date.now() + ROOM_TTL_MS) })
        .where(eq(rooms.id, room.id));

      const snapshot = await getRoomSnapshotByCode(room.roomCode);
      if (!snapshot) {
        return { error: 'Unable to load room state after rejoining.', status: 500 as const };
      }

      return {
        room: snapshot,
        participantId: reclaimTarget.id,
        displayName: reclaimTarget.displayName,
        sessionToken: rawSessionToken,
        hostRestored,
      };
    }

    const onlineCount = existingParticipants.filter((p) => p.isOnline).length;
    if (onlineCount >= maxParticipants && !isOriginalRoomOwner) {
      return { error: `This room is full (${maxParticipants} participants max).`, status: 403 as const };
    }

    // Prevent exact duplicate / host impersonation display names by disambiguating cleanly
    let finalName = params.displayName;
    const lowerNames = new Set(existingParticipants.map((p) => p.displayName.toLowerCase()));
    if (lowerNames.has(finalName.toLowerCase())) {
      let suffix = 2;
      while (lowerNames.has(`${finalName} (${suffix})`.toLowerCase()) && suffix < 99) {
        suffix++;
      }
      finalName = `${finalName} (${suffix})`.slice(0, 28);
    }

    const participantId = crypto.randomUUID();
    const rawSessionToken = generateSessionToken();
    const sessionTokenHash = hashSessionToken(rawSessionToken);

    if (isOriginalRoomOwner) {
      await db
        .update(roomParticipants)
        .set({ isHost: false })
        .where(eq(roomParticipants.roomId, room.id));
    }

    await db.insert(roomParticipants).values({
      id: participantId,
      roomId: room.id,
      sessionTokenHash,
      userId: params.firebaseUserId ?? null,
      displayName: finalName,
      isHost: isOriginalRoomOwner,
      isMuted: false,
      isOnline: true,
    });

    await db
      .update(rooms)
      .set({
        ...(isOriginalRoomOwner ? { hostParticipantId: participantId } : {}),
        updatedAt: new Date(),
        expiresAt: new Date(Date.now() + ROOM_TTL_MS),
      })
      .where(eq(rooms.id, room.id));

    const snapshot = await getRoomSnapshotByCode(room.roomCode);
    if (!snapshot) {
      return { error: 'Unable to load room state after joining.', status: 500 as const };
    }

    return {
      room: snapshot,
      participantId,
      displayName: finalName,
      sessionToken: rawSessionToken,
      hostRestored: isOriginalRoomOwner,
    };
  } catch (error) {
    console.error('Database joinRoom failed:', error);
    throw new Error('Could not join room right now.', { cause: error });
  }
}

export async function verifyParticipantSession(roomCode: string, rawSessionToken: string) {
  try {
    const room = await getActiveRoomByCode(roomCode);
    if (!room || room.expired) return null;

    const tokenHash = hashSessionToken(rawSessionToken);
    const rows = await db
      .select()
      .from(roomParticipants)
      .where(
        and(
          eq(roomParticipants.roomId, room.id),
          eq(roomParticipants.sessionTokenHash, tokenHash),
        ),
      )
      .limit(1);

    const participant = rows[0];
    if (!participant) return null;

    return { room, participant };
  } catch (error) {
    console.error('Database verifyParticipantSession failed:', error);
    throw new Error('Session verification failed.', { cause: error });
  }
}

export async function getRoomSnapshotByCode(
  roomCode: string,
  hostGraceEndsAt: number | null = null,
): Promise<RoomSnapshot | null> {
  try {
    const room = await getActiveRoomByCode(roomCode);
    if (!room || room.expired) return null;

    const [settingsRows, participantRows, messageRows, commentRows] = await Promise.all([
      db.select().from(roomSettings).where(eq(roomSettings.roomId, room.id)).limit(1),
      db
        .select()
        .from(roomParticipants)
        .where(eq(roomParticipants.roomId, room.id))
        .orderBy(asc(roomParticipants.joinedAt)),
      db
        .select()
        .from(messages)
        .where(eq(messages.roomId, room.id))
        .orderBy(desc(messages.createdAt))
        .limit(120),
      room.currentMediaId
        ? db
            .select()
            .from(videoComments)
            .where(
              and(
                eq(videoComments.roomId, room.id),
                eq(videoComments.mediaId, room.currentMediaId),
              ),
            )
            .orderBy(asc(videoComments.videoTimestamp))
            .limit(200)
        : Promise.resolve([]),
    ]);

    const s = settingsRows[0];
    const settings: RoomSettings = {
      allowChat: s?.allowChat ?? true,
      allowReactions: s?.allowReactions ?? true,
      allowParticipantRequests: s?.allowParticipantRequests ?? true,
      maxParticipants: s?.maxParticipants ?? 25,
      roomVisibility: (s?.roomVisibility as 'code_only' | 'unlisted') ?? 'code_only',
      lyricsEnabled: s?.lyricsEnabled ?? true,
      defaultCaptionLang: s?.defaultCaptionLang ?? null,
    };

    const playback: PlaybackState = {
      roomCode: room.roomCode,
      mediaSource: (room.mediaSource as MediaSource) || 'youtube',
      videoId: room.currentMediaId,
      playlistId: room.currentPlaylistId,
      title: room.currentMediaTitle,
      author: room.currentMediaAuthor,
      duration: room.currentMediaDuration,
      state: (room.playbackState as PlaybackStatus) || 'idle',
      position: room.currentPosition,
      serverTimestamp: room.playbackUpdatedAt,
      playbackRate: room.playbackRate,
      revision: room.playbackRevision,
      playlist: Array.isArray(room.playlistData) ? room.playlistData : [],
      playlistIndex: room.playlistIndex,
    };

    const participants: Participant[] = participantRows.map((p) => ({
      id: p.id,
      displayName: p.displayName,
      isHost: p.isHost,
      isMuted: p.isMuted,
      isOnline: p.isOnline,
      joinedAt: p.joinedAt.toISOString(),
      lastSeenAt: p.lastSeenAt.toISOString(),
    }));

    const chatMessages: ChatMessage[] = messageRows.reverse().map((m) => ({
      id: m.id,
      roomId: m.roomId,
      participantId: m.participantId,
      authorName: m.authorName,
      message: m.message,
      replyToId: m.replyToId,
      replyToAuthor: m.replyToAuthor,
      replyToExcerpt: m.replyToExcerpt,
      createdAt: m.createdAt.toISOString(),
    }));

    const comments: VideoComment[] = commentRows.map((c) => ({
      id: c.id,
      roomId: c.roomId,
      participantId: c.participantId,
      authorName: c.authorName,
      mediaId: c.mediaId,
      videoTimestamp: c.videoTimestamp,
      message: c.message,
      createdAt: c.createdAt.toISOString(),
    }));

    return {
      id: room.id,
      roomCode: room.roomCode,
      roomName: room.roomName,
      hostParticipantId: room.hostParticipantId,
      isClosed: room.isClosed,
      createdAt: room.createdAt.toISOString(),
      expiresAt: room.expiresAt.toISOString(),
      playback,
      settings,
      participants,
      messages: chatMessages,
      comments,
      hostGraceEndsAt,
    };
  } catch (error) {
    console.error('Database getRoomSnapshotByCode failed:', error);
    throw new Error('Could not load room snapshot.', { cause: error });
  }
}

export async function updateRoomPlaybackInDb(
  roomId: string,
  patch: {
    mediaSource?: MediaSource;
    currentMediaId?: string | null;
    currentPlaylistId?: string | null;
    currentMediaTitle?: string | null;
    currentMediaAuthor?: string | null;
    currentMediaDuration?: number | null;
    currentPosition?: number;
    playbackState?: PlaybackStatus;
    playbackRate?: number;
    playlistData?: PlaylistItemRow[];
    playlistIndex?: number;
  },
): Promise<PlaybackState | null> {
  try {
    const existingRows = await db.select().from(rooms).where(eq(rooms.id, roomId)).limit(1);
    const current = existingRows[0];
    if (!current || current.isClosed) return null;

    const nextRevision = current.playbackRevision + 1;
    const serverTimestamp = Date.now();
    const nextExpiresAt = new Date(serverTimestamp + ROOM_TTL_MS);

    const updatedRows = await db
      .update(rooms)
      .set({
        mediaSource: patch.mediaSource ?? current.mediaSource,
        currentMediaId:
          patch.currentMediaId !== undefined ? patch.currentMediaId : current.currentMediaId,
        currentPlaylistId:
          patch.currentPlaylistId !== undefined
            ? patch.currentPlaylistId
            : current.currentPlaylistId,
        currentMediaTitle:
          patch.currentMediaTitle !== undefined
            ? patch.currentMediaTitle
            : current.currentMediaTitle,
        currentMediaAuthor:
          patch.currentMediaAuthor !== undefined
            ? patch.currentMediaAuthor
            : current.currentMediaAuthor,
        currentMediaDuration:
          patch.currentMediaDuration !== undefined
            ? patch.currentMediaDuration
            : current.currentMediaDuration,
        currentPosition:
          patch.currentPosition !== undefined
            ? Math.max(0, patch.currentPosition)
            : current.currentPosition,
        playbackState: patch.playbackState ?? current.playbackState,
        playbackRate: patch.playbackRate ?? current.playbackRate,
        playlistData: patch.playlistData ?? current.playlistData,
        playlistIndex: patch.playlistIndex ?? current.playlistIndex,
        playbackRevision: nextRevision,
        playbackUpdatedAt: serverTimestamp,
        updatedAt: new Date(serverTimestamp),
        expiresAt: nextExpiresAt,
      })
      .where(eq(rooms.id, roomId))
      .returning();

    const u = updatedRows[0];
    if (!u) return null;

    return {
      roomCode: u.roomCode,
      mediaSource: (u.mediaSource as MediaSource) || 'youtube',
      videoId: u.currentMediaId,
      playlistId: u.currentPlaylistId,
      title: u.currentMediaTitle,
      author: u.currentMediaAuthor,
      duration: u.currentMediaDuration,
      state: (u.playbackState as PlaybackStatus) || 'idle',
      position: u.currentPosition,
      serverTimestamp: u.playbackUpdatedAt,
      playbackRate: u.playbackRate,
      revision: u.playbackRevision,
      playlist: Array.isArray(u.playlistData) ? u.playlistData : [],
      playlistIndex: u.playlistIndex,
    };
  } catch (error) {
    console.error('Database updateRoomPlayback failed:', error);
    throw new Error('Could not update playback state.', { cause: error });
  }
}

export async function insertChatMessageInDb(params: {
  roomId: string;
  participantId: string;
  authorName: string;
  message: string;
  replyToId?: string | null;
  replyToAuthor?: string | null;
  replyToExcerpt?: string | null;
}): Promise<ChatMessage> {
  try {
    const id = crypto.randomUUID();
    const rows = await db
      .insert(messages)
      .values({
        id,
        roomId: params.roomId,
        participantId: params.participantId,
        authorName: params.authorName,
        message: params.message,
        replyToId: params.replyToId ?? null,
        replyToAuthor: params.replyToAuthor ?? null,
        replyToExcerpt: params.replyToExcerpt ?? null,
      })
      .returning();

    const m = rows[0];
    return {
      id: m.id,
      roomId: m.roomId,
      participantId: m.participantId,
      authorName: m.authorName,
      message: m.message,
      replyToId: m.replyToId,
      replyToAuthor: m.replyToAuthor,
      replyToExcerpt: m.replyToExcerpt,
      createdAt: m.createdAt.toISOString(),
    };
  } catch (error) {
    console.error('Database insertChatMessage failed:', error);
    throw new Error('Could not send message.', { cause: error });
  }
}

export async function clearRoomChatInDb(roomId: string): Promise<void> {
  try {
    await db.delete(messages).where(eq(messages.roomId, roomId));
  } catch (error) {
    console.error('Database clearRoomChat failed:', error);
    throw new Error('Could not clear room chat.', { cause: error });
  }
}

export async function insertVideoCommentInDb(params: {
  roomId: string;
  participantId: string;
  authorName: string;
  mediaId: string;
  videoTimestamp: number;
  message: string;
}): Promise<VideoComment> {
  try {
    const id = crypto.randomUUID();
    const rows = await db
      .insert(videoComments)
      .values({
        id,
        roomId: params.roomId,
        participantId: params.participantId,
        authorName: params.authorName,
        mediaId: params.mediaId,
        videoTimestamp: Math.max(0, params.videoTimestamp),
        message: params.message,
      })
      .returning();

    const c = rows[0];
    return {
      id: c.id,
      roomId: c.roomId,
      participantId: c.participantId,
      authorName: c.authorName,
      mediaId: c.mediaId,
      videoTimestamp: c.videoTimestamp,
      message: c.message,
      createdAt: c.createdAt.toISOString(),
    };
  } catch (error) {
    console.error('Database insertVideoComment failed:', error);
    throw new Error('Could not save video comment.', { cause: error });
  }
}

export async function getCommentsForMediaInDb(
  roomId: string,
  mediaId: string,
): Promise<VideoComment[]> {
  try {
    const rows = await db
      .select()
      .from(videoComments)
      .where(and(eq(videoComments.roomId, roomId), eq(videoComments.mediaId, mediaId)))
      .orderBy(asc(videoComments.videoTimestamp))
      .limit(200);

    return rows.map((c) => ({
      id: c.id,
      roomId: c.roomId,
      participantId: c.participantId,
      authorName: c.authorName,
      mediaId: c.mediaId,
      videoTimestamp: c.videoTimestamp,
      message: c.message,
      createdAt: c.createdAt.toISOString(),
    }));
  } catch (error) {
    console.error('Database getCommentsForMedia failed:', error);
    throw new Error('Could not fetch video comments.', { cause: error });
  }
}

export async function setParticipantOnlineStatus(participantId: string, isOnline: boolean) {
  try {
    await db
      .update(roomParticipants)
      .set({ isOnline, lastSeenAt: new Date() })
      .where(eq(roomParticipants.id, participantId));
  } catch (error) {
    console.error('Database setParticipantOnlineStatus failed:', error);
  }
}

export async function getRoomParticipantsInDb(roomId: string): Promise<Participant[]> {
  try {
    const rows = await db
      .select()
      .from(roomParticipants)
      .where(eq(roomParticipants.roomId, roomId))
      .orderBy(asc(roomParticipants.joinedAt));

    return rows.map((p) => ({
      id: p.id,
      displayName: p.displayName,
      isHost: p.isHost,
      isMuted: p.isMuted,
      isOnline: p.isOnline,
      joinedAt: p.joinedAt.toISOString(),
      lastSeenAt: p.lastSeenAt.toISOString(),
    }));
  } catch (error) {
    console.error('Database getRoomParticipants failed:', error);
    throw new Error('Could not fetch participants.', { cause: error });
  }
}

export async function transferHostInDb(roomId: string, newHostParticipantId: string): Promise<boolean> {
  try {
    const targetRows = await db
      .select()
      .from(roomParticipants)
      .where(and(eq(roomParticipants.roomId, roomId), eq(roomParticipants.id, newHostParticipantId)))
      .limit(1);

    if (targetRows.length === 0) return false;

    await db
      .update(roomParticipants)
      .set({ isHost: false })
      .where(eq(roomParticipants.roomId, roomId));

    await db
      .update(roomParticipants)
      .set({ isHost: true })
      .where(eq(roomParticipants.id, newHostParticipantId));

    await db
      .update(rooms)
      .set({ hostParticipantId: newHostParticipantId, updatedAt: new Date() })
      .where(eq(rooms.id, roomId));

    return true;
  } catch (error) {
    console.error('Database transferHost failed:', error);
    throw new Error('Could not transfer host permissions.', { cause: error });
  }
}

export async function setParticipantMutedInDb(
  roomId: string,
  targetParticipantId: string,
  isMuted: boolean,
): Promise<boolean> {
  try {
    const updated = await db
      .update(roomParticipants)
      .set({ isMuted })
      .where(
        and(
          eq(roomParticipants.roomId, roomId),
          eq(roomParticipants.id, targetParticipantId),
          eq(roomParticipants.isHost, false),
        ),
      )
      .returning();
    return updated.length > 0;
  } catch (error) {
    console.error('Database setParticipantMuted failed:', error);
    throw new Error('Could not update participant permissions.', { cause: error });
  }
}

export async function removeParticipantInDb(
  roomId: string,
  targetParticipantId: string,
): Promise<boolean> {
  try {
    const deleted = await db
      .delete(roomParticipants)
      .where(
        and(
          eq(roomParticipants.roomId, roomId),
          eq(roomParticipants.id, targetParticipantId),
          eq(roomParticipants.isHost, false),
        ),
      )
      .returning();
    return deleted.length > 0;
  } catch (error) {
    console.error('Database removeParticipant failed:', error);
    throw new Error('Could not remove participant.', { cause: error });
  }
}

export async function updateRoomSettingsInDb(
  roomId: string,
  patch: Partial<RoomSettings> & { roomName?: string },
): Promise<{ settings: RoomSettings; roomName?: string }> {
  try {
    if (patch.roomName) {
      await db
        .update(rooms)
        .set({ roomName: patch.roomName, updatedAt: new Date() })
        .where(eq(rooms.id, roomId));
    }

    const existing = await db
      .select()
      .from(roomSettings)
      .where(eq(roomSettings.roomId, roomId))
      .limit(1);

    const cur = existing[0];
    const nextValues = {
      allowChat: patch.allowChat ?? cur?.allowChat ?? true,
      allowReactions: patch.allowReactions ?? cur?.allowReactions ?? true,
      allowParticipantRequests:
        patch.allowParticipantRequests ?? cur?.allowParticipantRequests ?? true,
      maxParticipants: Math.min(50, Math.max(2, patch.maxParticipants ?? cur?.maxParticipants ?? 25)),
      roomVisibility: patch.roomVisibility ?? cur?.roomVisibility ?? 'code_only',
      lyricsEnabled: patch.lyricsEnabled ?? cur?.lyricsEnabled ?? true,
      defaultCaptionLang:
        patch.defaultCaptionLang !== undefined
          ? patch.defaultCaptionLang
          : (cur?.defaultCaptionLang ?? null),
    };

    if (cur) {
      await db.update(roomSettings).set(nextValues).where(eq(roomSettings.roomId, roomId));
    } else {
      await db.insert(roomSettings).values({ roomId, ...nextValues });
    }

    return {
      settings: nextValues as RoomSettings,
      roomName: patch.roomName,
    };
  } catch (error) {
    console.error('Database updateRoomSettings failed:', error);
    throw new Error('Could not update room settings.', { cause: error });
  }
}

export async function closeRoomInDb(roomId: string): Promise<void> {
  try {
    // Delete closed rooms immediately so old sessions do not accumulate in DB or "Your active rooms"
    await db.delete(rooms).where(eq(rooms.id, roomId));
  } catch (error) {
    console.error('Database closeRoom failed:', error);
    throw new Error('Could not close room.', { cause: error });
  }
}

export async function closeUserHostedRoomInDb(
  roomCode: string,
  firebaseUid: string,
): Promise<{ closed: boolean; roomId?: string }> {
  try {
    const rows = await db
      .select({ id: rooms.id })
      .from(rooms)
      .innerJoin(users, eq(rooms.hostUserId, users.id))
      .where(and(eq(rooms.roomCode, roomCode), eq(users.uid, firebaseUid)))
      .limit(1);

    const target = rows[0];
    if (!target) return { closed: false };

    await db.delete(rooms).where(eq(rooms.id, target.id));
    return { closed: true, roomId: target.id };
  } catch (error) {
    console.error('Database closeUserHostedRoom failed:', error);
    throw new Error('Could not close hosted room.', { cause: error });
  }
}

export async function getUserHostedRoomsInDb(firebaseUid: string) {
  try {
    const now = new Date();
    const rows = await db
      .select({
        id: rooms.id,
        roomCode: rooms.roomCode,
        roomName: rooms.roomName,
        mediaSource: rooms.mediaSource,
        currentMediaTitle: rooms.currentMediaTitle,
        createdAt: rooms.createdAt,
        expiresAt: rooms.expiresAt,
      })
      .from(rooms)
      .innerJoin(users, eq(rooms.hostUserId, users.id))
      .where(and(eq(users.uid, firebaseUid), eq(rooms.isClosed, false), gt(rooms.expiresAt, now)))
      .orderBy(desc(rooms.updatedAt))
      .limit(10);

    return rows.map((r) => ({
      ...r,
      createdAt: r.createdAt.toISOString(),
      expiresAt: r.expiresAt.toISOString(),
    }));
  } catch (error) {
    console.error('Database getUserHostedRooms failed:', error);
    throw new Error('Could not fetch your active rooms.', { cause: error });
  }
}
