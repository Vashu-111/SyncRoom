import { authFetch, getOptionalFirebaseToken } from '../lib/firebase.ts';
import type {
  LyricsPayload,
  MediaSource,
  RoomSnapshot,
  SearchResultItem,
} from '../types/syncroom.ts';

export interface CreateRoomResponse {
  room: RoomSnapshot;
  participantId: string;
  sessionToken: string;
}

export interface JoinRoomResponse {
  room: RoomSnapshot;
  participantId: string;
  displayName: string;
  sessionToken: string;
  hostRestored?: boolean;
}

export interface RoomSessionStateResponse {
  room: RoomSnapshot;
  participantId: string;
  displayName: string;
  isHost: boolean;
  serverTime: number;
}

export interface RoomPreviewInfo {
  roomCode: string;
  roomName: string;
  mediaSource: MediaSource;
  currentMediaTitle: string | null;
  hostName: string;
  participantCount: number;
  expiresAt: string;
}

export interface HostedRoomSummary {
  id: string;
  roomCode: string;
  roomName: string;
  mediaSource: MediaSource;
  currentMediaTitle: string | null;
  createdAt: string;
  expiresAt: string;
}

export interface YouTubeMetaResponse {
  videoId: string;
  title: string;
  author: string;
  thumbnailUrl: string;
}

async function parseJsonOrThrow<T>(res: Response): Promise<T> {
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const message =
      typeof data.error === 'string' && data.error
        ? data.error
        : `Request failed with status ${res.status}.`;
    throw new Error(message);
  }
  return data as T;
}

export async function createRoom(params: {
  roomName: string;
  displayName: string;
  mediaSource: MediaSource;
}): Promise<CreateRoomResponse> {
  const token = await getOptionalFirebaseToken();
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) headers['Authorization'] = `Bearer ${token}`;

  const res = await fetch('/api/rooms', {
    method: 'POST',
    headers,
    body: JSON.stringify(params),
  });
  return parseJsonOrThrow<CreateRoomResponse>(res);
}

export async function fetchRoomInfo(roomCode: string): Promise<RoomPreviewInfo> {
  const res = await fetch(`/api/rooms/${encodeURIComponent(roomCode)}/info`);
  return parseJsonOrThrow<RoomPreviewInfo>(res);
}

export async function joinRoom(params: {
  roomCode: string;
  displayName: string;
  previousSessionToken?: string | null;
}): Promise<JoinRoomResponse> {
  const token = await getOptionalFirebaseToken();
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) headers['Authorization'] = `Bearer ${token}`;

  const res = await fetch(`/api/rooms/${encodeURIComponent(params.roomCode)}/join`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      displayName: params.displayName,
      ...(params.previousSessionToken ? { previousSessionToken: params.previousSessionToken } : {}),
    }),
  });
  return parseJsonOrThrow<JoinRoomResponse>(res);
}

export async function fetchRoomSessionState(
  roomCode: string,
  sessionToken: string,
): Promise<RoomSessionStateResponse> {
  const res = await fetch(`/api/rooms/${encodeURIComponent(roomCode)}/state`, {
    headers: {
      'x-session-token': sessionToken,
    },
  });
  return parseJsonOrThrow<RoomSessionStateResponse>(res);
}

export async function fetchMyHostedRooms(): Promise<HostedRoomSummary[]> {
  const res = await authFetch('/api/me/rooms');
  const data = await parseJsonOrThrow<{ rooms: HostedRoomSummary[] }>(res);
  return data.rooms;
}

export async function closeHostedRoom(roomCode: string): Promise<void> {
  const res = await authFetch(`/api/rooms/${encodeURIComponent(roomCode)}`, {
    method: 'DELETE',
  });
  await parseJsonOrThrow<{ closed: boolean }>(res);
}

export async function fetchVideoMetadata(videoId: string): Promise<YouTubeMetaResponse> {
  const res = await fetch(`/api/media/meta?videoId=${encodeURIComponent(videoId)}`);
  return parseJsonOrThrow<YouTubeMetaResponse>(res);
}

export async function searchYouTubeMedia(params: {
  roomCode: string;
  sessionToken: string;
  query: string;
  source: MediaSource;
}): Promise<SearchResultItem[]> {
  const qs = new URLSearchParams({
    roomCode: params.roomCode,
    q: params.query,
    source: params.source,
  });
  const res = await fetch(`/api/media/search?${qs.toString()}`, {
    headers: {
      'x-session-token': params.sessionToken,
    },
  });
  const data = await parseJsonOrThrow<{ results: SearchResultItem[] }>(res);
  return data.results;
}

export async function fetchLyrics(params: {
  track: string;
  artist?: string;
  duration?: number | null;
}): Promise<LyricsPayload> {
  const qs = new URLSearchParams();
  qs.set('track', params.track);
  if (params.artist) qs.set('artist', params.artist);
  if (params.duration && params.duration > 0) {
    qs.set('duration', String(Math.round(params.duration)));
  }
  const res = await fetch(`/api/lyrics?${qs.toString()}`);
  return parseJsonOrThrow<LyricsPayload>(res);
}
