import { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged, type User as FirebaseUser } from 'firebase/auth';
import { auth, logOut, signInWithGoogle } from './lib/firebase.ts';
import {
  fetchMyHostedRooms,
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

const PREFS_STORAGE_KEY = 'syncroom_ui_prefs_v1';

const DEFAULT_PREFS: UserPreferences = {
  displayName: '',
  defaultSource: 'youtube',
  lyricsOffsetMs: 0,
  lyricsFontSize: 'md',
  lyricsAutoScroll: true,
  showFloatingReactions: true,
  autoSyncDrift: true,
};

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
  // Session token stays strictly in React memory (never persisted to localStorage)
  const [session, setSession] = useState<ActiveSession | null>(null);
  const [preferences, setPreferences] = useState<UserPreferences>(loadSavedPreferences);
  const [authUser, setAuthUser] = useState<FirebaseUser | null>(null);
  const [hostedRooms, setHostedRooms] = useState<HostedRoomSummary[]>([]);
  const [showUserSettings, setShowUserSettings] = useState(false);
  const [showAppearance, setShowAppearance] = useState(false);
  const [exitNotice, setExitNotice] = useState<string | null>(null);

  const navigate = useCallback((nextPath: string, nextRoute: RouteState) => {
    if (window.location.pathname !== nextPath) {
      window.history.pushState(null, '', nextPath);
    }
    setRoute(nextRoute);
  }, []);

  useEffect(() => {
    const onPopState = () => {
      setRoute(parseRouteFromPath(window.location.pathname));
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      setAuthUser(user);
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
      setSession({
        roomCode: created.room.roomCode,
        sessionToken: created.sessionToken,
        participantId: created.participantId,
        initialRoom: created.room,
      });
      const host = created.room.participants.find((p) => p.id === created.participantId);
      if (host?.displayName) {
        handleSavePreferences({ ...preferences, displayName: host.displayName });
      }
      navigate(`/room/${created.room.roomCode}`, {
        view: 'room',
        code: created.room.roomCode,
      });
    },
    [handleSavePreferences, navigate, preferences],
  );

  const handleJoinedRoom = useCallback(
    (joined: JoinRoomResponse) => {
      setExitNotice(null);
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

  const handleLeaveRoom = useCallback(
    (reason?: string) => {
      setSession(null);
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
    [navigate],
  );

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
        return (
          <JoinRoomPage
            initialCode={route.code}
            defaultDisplayName={preferences.displayName || authUser?.displayName || ''}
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
