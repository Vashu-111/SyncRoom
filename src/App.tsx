import { useCallback, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, type User as FirebaseUser } from 'firebase/auth';
import { Loader2 } from 'lucide-react';
import { auth, consumePendingRedirectSignIn, logOut, signInWithGoogle } from './lib/firebase.ts';
import {
  closeHostedRoom,
  fetchMyHostedRooms,
  joinRoom,
  type CreateRoomResponse,
  type HostedRoomSummary,
  type JoinRoomResponse,
} from './services/roomService.ts';
import { LandingPage } from './pages/LandingPage.tsx';
import { CreateRoomPage } from './pages/CreateRoomPage.tsx';
import { JoinRoomPage } from './pages/JoinRoomPage.tsx';
import { WatchRoomPage } from './pages/WatchRoomPage.tsx';
import { AppearanceModal } from './components/room/AppearanceModal.tsx';
import { UserSettingsModal } from './components/room/UserSettingsModal.tsx';
import { normalizeRoomCode } from './utils/validators.ts';
import type { RoomSnapshot, UserPreferences } from './types/syncroom.ts';

type RouteState =
  | { view: 'landing' }
  | { view: 'create' }
  | { view: 'join'; code?: string }
  | { view: 'room'; code: string };

interface ActiveSession {
  roomCode: string;
  sessionToken: string;
  participantId: string;
  initialRoom: RoomSnapshot | null;
}

interface SavedDeviceSession {
  sessionToken: string;
  participantId: string;
  displayName: string;
  savedAt: number;
}

const PREFS_STORAGE_KEY = 'syncroom_ui_prefs_v1';
const DEVICE_SESSIONS_KEY = 'syncroom_device_sessions_v1';
const DEVICE_SESSION_TTL_MS = 24 * 60 * 60 * 1000;

const DEFAULT_PREFS: UserPreferences = {
  displayName: '',
  defaultSource: 'youtube',
  lyricsOffsetMs: 0,
  lyricsFontSize: 'md',
  lyricsAutoScroll: true,
  showFloatingReactions: true,
  autoSyncDrift: true,
  ambientLighting: true,
};

function readDeviceSessions(): Record<string, SavedDeviceSession> {
  try {
    const raw = window.localStorage.getItem(DEVICE_SESSIONS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, SavedDeviceSession>;
    const now = Date.now();
    const cleaned: Record<string, SavedDeviceSession> = {};
    let mutated = false;
    for (const [code, entry] of Object.entries(parsed)) {
      if (
        entry &&
        typeof entry.sessionToken === 'string' &&
        typeof entry.participantId === 'string' &&
        typeof entry.savedAt === 'number' &&
        now - entry.savedAt < DEVICE_SESSION_TTL_MS
      ) {
        cleaned[code] = entry;
      } else {
        mutated = true;
      }
    }
    if (mutated) {
      window.localStorage.setItem(DEVICE_SESSIONS_KEY, JSON.stringify(cleaned));
    }
    return cleaned;
  } catch {
    return {};
  }
}

function getSavedDeviceSession(roomCode: string): SavedDeviceSession | null {
  const normalized = normalizeRoomCode(roomCode);
  if (!normalized) return null;
  const all = readDeviceSessions();
  return all[normalized] ?? null;
}

function saveDeviceSession(roomCode: string, entry: Omit<SavedDeviceSession, 'savedAt'>) {
  const normalized = normalizeRoomCode(roomCode);
  if (!normalized) return;
  try {
    const all = readDeviceSessions();
    all[normalized] = { ...entry, savedAt: Date.now() };
    window.localStorage.setItem(DEVICE_SESSIONS_KEY, JSON.stringify(all));
  } catch {
    // Ignore storage quota errors
  }
}

function clearDeviceSession(roomCode: string) {
  const normalized = normalizeRoomCode(roomCode);
  if (!normalized) return;
  try {
    const all = readDeviceSessions();
    if (normalized in all) {
      delete all[normalized];
      window.localStorage.setItem(DEVICE_SESSIONS_KEY, JSON.stringify(all));
    }
  } catch {
    // Ignore storage errors
  }
}

function loadSavedPreferences(): UserPreferences {
  try {
    const raw = window.localStorage.getItem(PREFS_STORAGE_KEY);
    if (!raw) return DEFAULT_PREFS;
    const parsed = JSON.parse(raw) as Partial<UserPreferences>;
    return {
      displayName: typeof parsed.displayName === 'string' ? parsed.displayName.slice(0, 28) : '',
      defaultSource: parsed.defaultSource === 'youtube_music' ? 'youtube_music' : 'youtube',
      lyricsOffsetMs:
        typeof parsed.lyricsOffsetMs === 'number'
          ? Math.max(-2500, Math.min(2500, parsed.lyricsOffsetMs))
          : 0,
      lyricsFontSize:
        parsed.lyricsFontSize === 'sm' || parsed.lyricsFontSize === 'lg'
          ? parsed.lyricsFontSize
          : 'md',
      lyricsAutoScroll:
        typeof parsed.lyricsAutoScroll === 'boolean' ? parsed.lyricsAutoScroll : true,
      showFloatingReactions:
        typeof parsed.showFloatingReactions === 'boolean' ? parsed.showFloatingReactions : true,
      autoSyncDrift: typeof parsed.autoSyncDrift === 'boolean' ? parsed.autoSyncDrift : true,
      ambientLighting:
        typeof parsed.ambientLighting === 'boolean' ? parsed.ambientLighting : true,
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

function parseRouteFromPath(pathname: string): RouteState {
  const clean = pathname.replace(/\/+$/, '') || '/';
  if (clean === '/create') return { view: 'create' };
  if (clean === '/join') return { view: 'join' };
  const roomMatch = clean.match(/^\/room\/([A-Za-z0-9]{4})$/i);
  if (roomMatch) {
    return { view: 'room', code: normalizeRoomCode(roomMatch[1]) };
  }
  return { view: 'landing' };
}

export default function App() {
  const [route, setRoute] = useState<RouteState>(() =>
    parseRouteFromPath(window.location.pathname),
  );
  const [session, setSession] = useState<ActiveSession | null>(null);
  const [preferences, setPreferences] = useState<UserPreferences>(loadSavedPreferences);
  const [authUser, setAuthUser] = useState<FirebaseUser | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [hostedRooms, setHostedRooms] = useState<HostedRoomSummary[]>([]);
  const [resumingCode, setResumingCode] = useState<string | null>(null);
  const [showUserSettings, setShowUserSettings] = useState(false);
  const [showAppearance, setShowAppearance] = useState(false);
  const [exitNotice, setExitNotice] = useState<string | null>(null);

  const attemptedResumeRef = useRef<Set<string>>(new Set());

  const navigate = useCallback((nextPath: string, nextRoute: RouteState) => {
    if (window.location.pathname !== nextPath) {
      window.history.pushState(null, '', nextPath);
    }
    if (nextRoute.view !== 'room') {
      attemptedResumeRef.current.clear();
    }
    setRoute(nextRoute);
  }, []);

  useEffect(() => {
    const onPopState = () => {
      const next = parseRouteFromPath(window.location.pathname);
      if (next.view !== 'room') {
        attemptedResumeRef.current.clear();
      }
      setRoute(next);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    void consumePendingRedirectSignIn();
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      setAuthUser(user);
      setAuthReady(true);
      if (user) {
        if (user.displayName && !preferences.displayName) {
          setPreferences((prev) => ({
            ...prev,
            displayName: prev.displayName || user.displayName?.slice(0, 28) || '',
          }));
        }
        void fetchMyHostedRooms()
          .then(setHostedRooms)
          .catch(() => setHostedRooms([]));
      } else {
        setHostedRooms([]);
      }
    });
    return () => unsubscribe();
  }, [preferences.displayName]);

  const handleSavePreferences = useCallback((next: UserPreferences) => {
    setPreferences(next);
    try {
      window.localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota errors
    }
  }, []);

  const handleEnterCreatedRoom = useCallback(
    (created: CreateRoomResponse) => {
      setExitNotice(null);
      const host = created.room.participants.find((p) => p.id === created.participantId);
      const hostName = host?.displayName || preferences.displayName || authUser?.displayName || 'Host';
      saveDeviceSession(created.room.roomCode, {
        sessionToken: created.sessionToken,
        participantId: created.participantId,
        displayName: hostName,
      });
      setSession({
        roomCode: created.room.roomCode,
        sessionToken: created.sessionToken,
        participantId: created.participantId,
        initialRoom: created.room,
      });
      if (host?.displayName) {
        handleSavePreferences({ ...preferences, displayName: host.displayName });
      }
      navigate(`/room/${created.room.roomCode}`, {
        view: 'room',
        code: created.room.roomCode,
      });
    },
    [authUser?.displayName, handleSavePreferences, navigate, preferences],
  );

  const handleJoinedRoom = useCallback(
    (joined: JoinRoomResponse) => {
      setExitNotice(null);
      saveDeviceSession(joined.room.roomCode, {
        sessionToken: joined.sessionToken,
        participantId: joined.participantId,
        displayName: joined.displayName,
      });
      setSession({
        roomCode: joined.room.roomCode,
        sessionToken: joined.sessionToken,
        participantId: joined.participantId,
        initialRoom: joined.room,
      });
      if (joined.displayName) {
        handleSavePreferences({ ...preferences, displayName: joined.displayName });
      }
      navigate(`/room/${joined.room.roomCode}`, {
        view: 'room',
        code: joined.room.roomCode,
      });
    },
    [handleSavePreferences, navigate, preferences],
  );

  // Seamless same-device & signed-in host reclaim when opening /room/:code directly
  useEffect(() => {
    if (route.view !== 'room' || !authReady) return;
    if (session && session.roomCode === route.code) {
      setResumingCode(null);
      return;
    }

    const code = route.code;
    const saved = getSavedDeviceSession(code);
    const isSignedInHostedRoom = Boolean(
      authUser && hostedRooms.some((r) => r.roomCode === code),
    );

    if (!saved && !isSignedInHostedRoom) {
      setResumingCode(null);
      return;
    }

    const attemptKey = `${code}::${authUser?.uid ?? 'anon'}::${saved?.sessionToken ?? 'hosted'}`;
    if (attemptedResumeRef.current.has(attemptKey)) return;
    attemptedResumeRef.current.add(attemptKey);

    let cancelled = false;
    setResumingCode(code);

    const displayName =
      saved?.displayName ||
      preferences.displayName ||
      authUser?.displayName ||
      'Host';

    void joinRoom({
      roomCode: code,
      displayName: displayName.slice(0, 28),
      previousSessionToken: saved?.sessionToken ?? undefined,
    })
      .then((res) => {
        if (cancelled) return;
        saveDeviceSession(res.room.roomCode, {
          sessionToken: res.sessionToken,
          participantId: res.participantId,
          displayName: res.displayName,
        });
        setSession({
          roomCode: res.room.roomCode,
          sessionToken: res.sessionToken,
          participantId: res.participantId,
          initialRoom: res.room,
        });
      })
      .catch(() => {
        if (cancelled) return;
        // Room likely expired or was closed; drop stale local token so JoinRoomPage shows fresh info
        clearDeviceSession(code);
      })
      .finally(() => {
        if (!cancelled) {
          setResumingCode((prev) => (prev === code ? null : prev));
        }
      });

    return () => {
      cancelled = true;
    };
  }, [route, authReady, authUser, hostedRooms, preferences.displayName, session]);

  const handleLeaveRoom = useCallback(
    (reason?: string) => {
      const leavingCode = session?.roomCode;
      setSession(null);
      if (reason && leavingCode) {
        // Only clear saved device token when the room was ended, expired, or the user was kicked
        const lower = reason.toLowerCase();
        if (
          lower.includes('ended') ||
          lower.includes('closed') ||
          lower.includes('expired') ||
          lower.includes('removed') ||
          lower.includes('kicked')
        ) {
          clearDeviceSession(leavingCode);
        }
      }
      if (reason) {
        setExitNotice(reason);
      }
      navigate('/', { view: 'landing' });
      if (auth.currentUser) {
        void fetchMyHostedRooms()
          .then(setHostedRooms)
          .catch(() => {});
      }
    },
    [navigate, session?.roomCode],
  );

  const handleCloseHostedRoom = useCallback(
    async (roomCode: string) => {
      await closeHostedRoom(roomCode);
      clearDeviceSession(roomCode);
      setHostedRooms((prev) => prev.filter((r) => r.roomCode !== roomCode));
      if (session?.roomCode === roomCode) {
        setSession(null);
      }
    },
    [session?.roomCode],
  );

  const getSavedSessionToken = useCallback((roomCode: string): string | null => {
    return getSavedDeviceSession(roomCode)?.sessionToken ?? null;
  }, []);

  const handleGoogleSignIn = async () => {
    await signInWithGoogle();
  };

  const handleGoogleSignOut = async () => {
    await logOut();
    setHostedRooms([]);
  };

  const renderPage = () => {
    if (route.view === 'room') {
      if (!session || session.roomCode !== route.code) {
        if (resumingCode === route.code) {
          return (
            <div className="sr-page min-h-screen flex items-center justify-center px-4">
              <div className="sr-card px-6 py-5 flex items-center gap-3 text-sm text-[var(--sr-text)]">
                <Loader2 className="w-4 h-4 animate-spin text-[var(--brand-accent)]" />
                <span>Reconnecting to room {route.code}...</span>
              </div>
            </div>
          );
        }

        return (
          <JoinRoomPage
            initialCode={route.code}
            defaultDisplayName={preferences.displayName || authUser?.displayName || ''}
            getSavedSessionToken={getSavedSessionToken}
            onBack={() => navigate('/', { view: 'landing' })}
            onOpenAppearance={() => setShowAppearance(true)}
            onJoined={handleJoinedRoom}
          />
        );
      }

      return (
        <WatchRoomPage
          roomCode={session.roomCode}
          sessionToken={session.sessionToken}
          initialRoom={session.initialRoom}
          initialParticipantId={session.participantId}
          preferences={preferences}
          onUpdatePreferences={handleSavePreferences}
          onOpenAppearance={() => setShowAppearance(true)}
          onOpenUserSettings={() => setShowUserSettings(true)}
          onLeaveRoom={handleLeaveRoom}
        />
      );
    }

    if (route.view === 'create') {
      return (
        <CreateRoomPage
          defaultDisplayName={preferences.displayName || authUser?.displayName || ''}
          defaultSource={preferences.defaultSource}
          onBack={() => navigate('/', { view: 'landing' })}
          onOpenAppearance={() => setShowAppearance(true)}
          onEnterRoom={handleEnterCreatedRoom}
        />
      );
    }

    if (route.view === 'join') {
      return (
        <JoinRoomPage
          initialCode={route.code}
          defaultDisplayName={preferences.displayName || authUser?.displayName || ''}
          getSavedSessionToken={getSavedSessionToken}
          onBack={() => navigate('/', { view: 'landing' })}
          onOpenAppearance={() => setShowAppearance(true)}
          onJoined={handleJoinedRoom}
        />
      );
    }

    return (
      <>
        {exitNotice && (
          <div
            className="px-4 py-2.5 text-center text-xs font-medium flex items-center justify-center gap-3 border-b"
            style={{
              backgroundColor: 'var(--brand-accent-soft)',
              borderColor: 'var(--brand-accent-border)',
              color: 'var(--sr-text)',
            }}
          >
            <span>{exitNotice}</span>
            <button
              type="button"
              onClick={() => setExitNotice(null)}
              className="underline font-semibold"
            >
              Dismiss
            </button>
          </div>
        )}
        <LandingPage
          hostedRooms={hostedRooms}
          onNavigateCreate={() => navigate('/create', { view: 'create' })}
          onNavigateJoin={(code) =>
            code
              ? navigate(`/room/${code}`, { view: 'room', code })
              : navigate('/join', { view: 'join' })
          }
          onCloseHostedRoom={authUser ? handleCloseHostedRoom : undefined}
          onOpenAppearance={() => setShowAppearance(true)}
          onOpenUserSettings={() => setShowUserSettings(true)}
        />
      </>
    );
  };

  return (
    <>
      {renderPage()}
      <AppearanceModal open={showAppearance} onClose={() => setShowAppearance(false)} />
      <UserSettingsModal
        open={showUserSettings}
        preferences={preferences}
        authUser={authUser}
        onClose={() => setShowUserSettings(false)}
        onSave={handleSavePreferences}
        onOpenAppearance={() => setShowAppearance(true)}
        onSignIn={handleGoogleSignIn}
        onSignOut={handleGoogleSignOut}
      />
    </>
  );
}
