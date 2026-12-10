export interface YTPlayerInstance {
  playVideo: () => void;
  pauseVideo: () => void;
  stopVideo: () => void;
  seekTo: (seconds: number, allowSeekAhead?: boolean) => void;
  loadVideoById: (
    options:
      | string
      | {
          videoId: string;
          startSeconds?: number;
        },
  ) => void;
  cueVideoById: (
    options:
      | string
      | {
          videoId: string;
          startSeconds?: number;
        },
  ) => void;
  loadPlaylist: (options: {
    list: string;
    listType?: 'playlist';
    index?: number;
    startSeconds?: number;
  }) => void;
  cuePlaylist: (options: {
    list: string;
    listType?: 'playlist';
    index?: number;
    startSeconds?: number;
  }) => void;
  nextVideo: () => void;
  previousVideo: () => void;
  playVideoAt: (index: number) => void;
  getPlaylist: () => string[] | null;
  getPlaylistIndex: () => number;
  getPlayerState: () => number;
  getCurrentTime: () => number;
  getDuration: () => number;
  getPlaybackRate: () => number;
  setPlaybackRate: (rate: number) => void;
  getAvailablePlaybackRates: () => number[];
  getVideoData: () => { video_id?: string; title?: string; author?: string } | undefined;
  mute: () => void;
  unMute: () => void;
  isMuted: () => boolean;
  loadModule?: (moduleName: string) => void;
  unloadModule?: (moduleName: string) => void;
  getOptions?: (moduleName?: string) => string[];
  getOption?: (moduleName: string, option: string) => unknown;
  setOption?: (moduleName: string, option: string, value: unknown) => void;
  destroy: () => void;
}

export interface YTPlayerEvents {
  onReady?: (event: { target: YTPlayerInstance }) => void;
  onStateChange?: (event: { target: YTPlayerInstance; data: number }) => void;
  onPlaybackRateChange?: (event: { target: YTPlayerInstance; data: number }) => void;
  onApiChange?: (event: { target: YTPlayerInstance }) => void;
  onError?: (event: { target: YTPlayerInstance; data: number }) => void;
}

export interface YTGlobal {
  Player: new (
    element: HTMLElement | string,
    config: {
      width?: string | number;
      height?: string | number;
      videoId?: string;
      playerVars?: Record<string, string | number>;
      events?: YTPlayerEvents;
    },
  ) => YTPlayerInstance;
  PlayerState: {
    UNSTARTED: -1;
    ENDED: 0;
    PLAYING: 1;
    PAUSED: 2;
    BUFFERING: 3;
    CUED: 5;
  };
}

declare global {
  interface Window {
    YT?: YTGlobal;
    onYouTubeIframeAPIReady?: () => void;
  }
}

export const YT_STATE = {
  UNSTARTED: -1,
  ENDED: 0,
  PLAYING: 1,
  PAUSED: 2,
  BUFFERING: 3,
  CUED: 5,
} as const;

let apiPromise: Promise<YTGlobal> | null = null;

/**
 * Loads the official YouTube IFrame Player API once per browser session.
 */
export function loadYouTubeIframeAPI(): Promise<YTGlobal> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('YouTube IFrame API requires a browser environment.'));
  }

  if (window.YT && typeof window.YT.Player === 'function') {
    return Promise.resolve(window.YT);
  }

  if (apiPromise) {
    return apiPromise;
  }

  apiPromise = new Promise<YTGlobal>((resolve, reject) => {
    const timeout = window.setTimeout(() => {
      apiPromise = null;
      reject(new Error('YouTube Player API timed out while loading. Check your connection or ad blocker.'));
    }, 15_000);

    const prevReady = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      window.clearTimeout(timeout);
      if (prevReady) prevReady();
      if (window.YT && typeof window.YT.Player === 'function') {
        resolve(window.YT);
      } else {
        apiPromise = null;
        reject(new Error('YouTube Player API loaded unexpectedly without YT.Player.'));
      }
    };

    const existingScript = document.querySelector<HTMLScriptElement>(
      'script[src="https://www.youtube.com/iframe_api"]',
    );
    if (!existingScript) {
      const script = document.createElement('script');
      script.src = 'https://www.youtube.com/iframe_api';
      script.async = true;
      script.onerror = () => {
        window.clearTimeout(timeout);
        apiPromise = null;
        reject(new Error('Failed to load the official YouTube IFrame Player API script.'));
      };
      document.head.appendChild(script);
    }
  });

  return apiPromise;
}

export function describeYouTubeError(code: number): {
  title: string;
  detail: string;
} {
  switch (code) {
    case 2:
      return {
        title: 'Invalid media identifier',
        detail: 'The YouTube video or playlist ID appears malformed. Try pasting a fresh YouTube link.',
      };
    case 5:
      return {
        title: 'HTML5 player playback error',
        detail: 'This video encountered a browser playback issue. Try reloading the track or switching videos.',
      };
    case 100:
      return {
        title: 'Video unavailable or private',
        detail: 'This video was removed, made private, or is unavailable in your region.',
      };
    case 101:
    case 150:
      return {
        title: 'Embedding disabled by rights holder',
        detail:
          'The uploader or label disabled playback inside embedded YouTube players. Some YouTube Music tracks require choosing an alternate official upload or video.',
      };
    default:
      return {
        title: `YouTube player error (${code})`,
        detail: 'Unable to play this video in the embedded YouTube player.',
      };
  }
}
