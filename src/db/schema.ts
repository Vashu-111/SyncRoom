import { relations } from 'drizzle-orm';
import {
  bigint,
  boolean,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
  varchar,
} from 'drizzle-orm/pg-core';

export interface PlaylistItemRow {
  id: string;
  videoId: string;
  title: string;
  author: string;
  source: 'youtube' | 'youtube_music';
  addedBy: string;
  duration?: number | null;
}

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  displayName: text('display_name'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const rooms = pgTable(
  'rooms',
  {
    id: text('id').primaryKey(),
    roomCode: varchar('room_code', { length: 4 }).notNull(),
    hostUserId: integer('host_user_id').references(() => users.id, { onDelete: 'set null' }),
    hostParticipantId: text('host_participant_id'),
    roomName: text('room_name').notNull(),
    mediaSource: text('media_source').notNull().default('youtube'),
    currentMediaId: text('current_media_id'),
    currentPlaylistId: text('current_playlist_id'),
    currentMediaTitle: text('current_media_title'),
    currentMediaAuthor: text('current_media_author'),
    currentMediaDuration: doublePrecision('current_media_duration'),
    currentPosition: doublePrecision('current_position').notNull().default(0),
    playbackState: text('playback_state').notNull().default('idle'),
    playbackRate: doublePrecision('playback_rate').notNull().default(1),
    playbackRevision: integer('playback_revision').notNull().default(0),
    playbackUpdatedAt: bigint('playback_updated_at', { mode: 'number' }).notNull(),
    playlistData: jsonb('playlist_data').$type<PlaylistItemRow[]>().notNull().default([]),
    playlistIndex: integer('playlist_index').notNull().default(0),
    isClosed: boolean('is_closed').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
    expiresAt: timestamp('expires_at').notNull(),
  },
  (table) => [
    index('idx_rooms_code').on(table.roomCode),
    index('idx_rooms_expires').on(table.expiresAt),
  ],
);

export const roomParticipants = pgTable(
  'room_participants',
  {
    id: text('id').primaryKey(),
    roomId: text('room_id')
      .notNull()
      .references(() => rooms.id, { onDelete: 'cascade' }),
    sessionTokenHash: text('session_token_hash').notNull(),
    userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
    displayName: text('display_name').notNull(),
    isHost: boolean('is_host').notNull().default(false),
    isMuted: boolean('is_muted').notNull().default(false),
    isOnline: boolean('is_online').notNull().default(true),
    joinedAt: timestamp('joined_at').defaultNow().notNull(),
    lastSeenAt: timestamp('last_seen_at').defaultNow().notNull(),
  },
  (table) => [
    index('idx_participants_room').on(table.roomId),
    index('idx_participants_token').on(table.sessionTokenHash),
  ],
);

export const messages = pgTable(
  'messages',
  {
    id: text('id').primaryKey(),
    roomId: text('room_id')
      .notNull()
      .references(() => rooms.id, { onDelete: 'cascade' }),
    participantId: text('participant_id').references(() => roomParticipants.id, {
      onDelete: 'set null',
    }),
    authorName: text('author_name').notNull(),
    message: text('message').notNull(),
    replyToId: text('reply_to_id'),
    replyToAuthor: text('reply_to_author'),
    replyToExcerpt: text('reply_to_excerpt'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('idx_messages_room_created').on(table.roomId, table.createdAt)],
);

export const videoComments = pgTable(
  'video_comments',
  {
    id: text('id').primaryKey(),
    roomId: text('room_id')
      .notNull()
      .references(() => rooms.id, { onDelete: 'cascade' }),
    participantId: text('participant_id').references(() => roomParticipants.id, {
      onDelete: 'set null',
    }),
    authorName: text('author_name').notNull(),
    mediaId: text('media_id').notNull(),
    videoTimestamp: doublePrecision('video_timestamp').notNull(),
    message: text('message').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('idx_video_comments_room_media').on(table.roomId, table.mediaId, table.videoTimestamp),
  ],
);

export const roomSettings = pgTable('room_settings', {
  id: serial('id').primaryKey(),
  roomId: text('room_id')
    .notNull()
    .unique()
    .references(() => rooms.id, { onDelete: 'cascade' }),
  allowChat: boolean('allow_chat').notNull().default(true),
  allowReactions: boolean('allow_reactions').notNull().default(true),
  allowParticipantRequests: boolean('allow_participant_requests').notNull().default(true),
  maxParticipants: integer('max_participants').notNull().default(25),
  roomVisibility: text('room_visibility').notNull().default('code_only'),
  lyricsEnabled: boolean('lyrics_enabled').notNull().default(true),
  defaultCaptionLang: text('default_caption_lang'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const roomsRelations = relations(rooms, ({ many, one }) => ({
  participants: many(roomParticipants),
  messages: many(messages),
  comments: many(videoComments),
  settings: one(roomSettings, {
    fields: [rooms.id],
    references: [roomSettings.roomId],
  }),
}));

export const roomParticipantsRelations = relations(roomParticipants, ({ one }) => ({
  room: one(rooms, {
    fields: [roomParticipants.roomId],
    references: [rooms.id],
  }),
}));
