import { useEffect, useMemo, useRef, useState } from 'react';

export interface RgbColor {
  r: number;
  g: number;
  b: number;
}

export interface FrameColorZones {
  dominant: RgbColor;
  secondary: RgbColor;
  topLeft: RgbColor;
  topRight: RgbColor;
  bottomLeft: RgbColor;
  bottomRight: RgbColor;
}

export interface LiveAmbientColors extends FrameColorZones {
  active: boolean;
  /** Subtle animated pulse factor [0..1] that responds smoothly during playback */
  pulse: number;
}

const FRAME_SLOTS = ['hqdefault', '1', '2', '3'] as const;

const NEUTRAL_RGB: RgbColor = { r: 255, g: 0, b: 51 };

function clampByte(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)));
}

function rgbToHsl({ r, g, b }: RgbColor): { h: number; s: number; l: number } {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  if (max === min) return { h: 0, s: 0, l };
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0);
  else if (max === gn) h = (bn - rn) / d + 2;
  else h = (rn - gn) / d + 4;
  return { h: h / 6, s, l };
}

function hslToRgb(h: number, s: number, l: number): RgbColor {
  if (s === 0) {
    const v = clampByte(l * 255);
    return { r: v, g: v, b: v };
  }
  const hue2rgb = (p: number, q: number, t: number) => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  return {
    r: clampByte(hue2rgb(p, q, h + 1 / 3) * 255),
    g: clampByte(hue2rgb(p, q, h) * 255),
    b: clampByte(hue2rgb(p, q, h - 1 / 3) * 255),
  };
}

/**
 * Ensures extracted ambient colors stay rich and luminous rather than muddy gray or pure black.
 */
function refineAmbientTone(rgb: RgbColor, minLight = 0.34, maxLight = 0.64): RgbColor {
  const hsl = rgbToHsl(rgb);
  const boostedS = hsl.s < 0.08 ? hsl.s : Math.min(0.86, Math.max(0.32, hsl.s * 1.28));
  const balancedL = Math.max(minLight, Math.min(maxLight, hsl.l));
  return hslToRgb(hsl.h, boostedS, balancedL);
}

function lerpRgb(a: RgbColor, b: RgbColor, t: number): RgbColor {
  const k = Math.max(0, Math.min(1, t));
  return {
    r: clampByte(a.r + (b.r - a.r) * k),
    g: clampByte(a.g + (b.g - a.g) * k),
    b: clampByte(a.b + (b.b - a.b) * k),
  };
}

function interpolateZones(a: FrameColorZones, b: FrameColorZones, t: number): FrameColorZones {
  return {
    dominant: lerpRgb(a.dominant, b.dominant, t),
    secondary: lerpRgb(a.secondary, b.secondary, t),
    topLeft: lerpRgb(a.topLeft, b.topLeft, t),
    topRight: lerpRgb(a.topRight, b.topRight, t),
    bottomLeft: lerpRgb(a.bottomLeft, b.bottomLeft, t),
    bottomRight: lerpRgb(a.bottomRight, b.bottomRight, t),
  };
}

function sampleRegionAverage(
  data: Uint8ClampedArray,
  width: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
): RgbColor {
  let rSum = 0;
  let gSum = 0;
  let bSum = 0;
  let wSum = 0;

  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const idx = (y * width + x) * 4;
      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];
      // Prefer chromatic pixels over pure black/white letterbox pixels
      const max = Math.max(r, g, b);
      const min = Math.min(r, g, b);
      const sat = max === 0 ? 0 : (max - min) / max;
      const weight = 0.25 + sat * 1.6;
      rSum += r * weight;
      gSum += g * weight;
      bSum += b * weight;
      wSum += weight;
    }
  }

  if (wSum === 0) return NEUTRAL_RGB;
  return refineAmbientTone({
    r: clampByte(rSum / wSum),
    g: clampByte(gSum / wSum),
    b: clampByte(bSum / wSum),
  });
}

function extractZonesFromImage(img: HTMLImageElement): FrameColorZones | null {
  const canvas = document.createElement('canvas');
  const W = 32;
  const H = 18;
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;

  // Crop top/bottom 12% of 4:3 YouTube thumbnails to ignore black letterbox bars
  const srcH = img.naturalHeight || 360;
  const srcW = img.naturalWidth || 480;
  const cropY = Math.round(srcH * 0.13);
  const cropH = Math.max(1, srcH - cropY * 2);

  ctx.drawImage(img, 0, cropY, srcW, cropH, 0, 0, W, H);
  const data = ctx.getImageData(0, 0, W, H).data;

  const halfW = Math.floor(W / 2);
  const halfH = Math.floor(H / 2);

  const topLeft = sampleRegionAverage(data, W, 0, 0, halfW, halfH);
  const topRight = sampleRegionAverage(data, W, halfW, 0, W, halfH);
  const bottomLeft = sampleRegionAverage(data, W, 0, halfH, halfW, H);
  const bottomRight = sampleRegionAverage(data, W, halfW, halfH, W, H);

  // Build 12 hue buckets to pick the richest dominant + distinct secondary color
  const buckets = Array.from({ length: 12 }, () => ({ r: 0, g: 0, b: 0, score: 0 }));
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const hsl = rgbToHsl({ r, g, b });
    if (hsl.l < 0.08 || hsl.l > 0.94) continue;
    const score = 0.2 + hsl.s * hsl.s * 2.4;
    const bucketIdx = Math.min(11, Math.floor(hsl.h * 12));
    buckets[bucketIdx].r += r * score;
    buckets[bucketIdx].g += g * score;
    buckets[bucketIdx].b += b * score;
    buckets[bucketIdx].score += score;
  }

  const ranked = buckets
    .map((bk, idx) => ({ ...bk, idx }))
    .filter((bk) => bk.score > 0.5)
    .sort((a, b) => b.score - a.score);

  const dominant =
    ranked.length > 0
      ? refineAmbientTone({
          r: clampByte(ranked[0].r / ranked[0].score),
          g: clampByte(ranked[0].g / ranked[0].score),
          b: clampByte(ranked[0].b / ranked[0].score),
        })
      : topLeft;

  // Pick a secondary hue that's at least 2 hue buckets away from dominant for tasteful contrast
  const distinctSecondary = ranked.find((bk) => {
    const dist = Math.min(
      Math.abs(bk.idx - ranked[0].idx),
      12 - Math.abs(bk.idx - ranked[0].idx),
    );
    return dist >= 2;
  });

  const secondary = distinctSecondary
    ? refineAmbientTone(
        {
          r: clampByte(distinctSecondary.r / distinctSecondary.score),
          g: clampByte(distinctSecondary.g / distinctSecondary.score),
          b: clampByte(distinctSecondary.b / distinctSecondary.score),
        },
        0.32,
        0.58,
      )
    : bottomRight;

  return { dominant, secondary, topLeft, topRight, bottomLeft, bottomRight };
}

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

// In-memory client cache so switching back to a track in a playlist is instant
const videoFramesCache = new Map<string, FrameColorZones[]>();

/**
 * Samples all 4 official YouTube video frames via our same-origin proxy, interpolates
 * them live against the current playback timeline (liveTime / duration), and writes
 * smooth dynamic CSS color tokens onto :root while keeping --brand-accent (#FF0033) intact.
 */
export function useDynamicVideoColors(params: {
  videoId: string | null;
  liveTime: number;
  duration: number;
  isPlaying: boolean;
  enabled: boolean;
}): LiveAmbientColors {
  const { videoId, liveTime, duration, isPlaying, enabled } = params;
  const [frames, setFrames] = useState<FrameColorZones[] | null>(null);
  const [phaseTick, setPhaseTick] = useState(0);
  const mountedVideoRef = useRef<string | null>(null);

  useEffect(() => {
    mountedVideoRef.current = videoId;
    if (!videoId) {
      setFrames(null);
      return;
    }

    const cached = videoFramesCache.get(videoId);
    if (cached && cached.length > 0) {
      setFrames(cached);
      return;
    }

    let cancelled = false;
    void (async () => {
      // Load hqdefault first for immediate color lock, then frames 1, 2, 3 for timeline reactivity
      const firstImg = await loadImage(`/api/media/thumb/${videoId}/${FRAME_SLOTS[0]}`);
      if (cancelled || mountedVideoRef.current !== videoId) return;
      const firstZone = firstImg ? extractZonesFromImage(firstImg) : null;
      if (firstZone) {
        setFrames([firstZone]);
      }

      const restImgs = await Promise.all(
        FRAME_SLOTS.slice(1).map((slot) => loadImage(`/api/media/thumb/${videoId}/${slot}`)),
      );
      if (cancelled || mountedVideoRef.current !== videoId) return;

      const allZones: FrameColorZones[] = [];
      if (firstZone) allZones.push(firstZone);
      for (const img of restImgs) {
        if (!img) continue;
        const z = extractZonesFromImage(img);
        if (z) allZones.push(z);
      }

      if (allZones.length > 0) {
        if (videoFramesCache.size >= 40) {
          const oldest = videoFramesCache.keys().next().value;
          if (oldest) videoFramesCache.delete(oldest);
        }
        videoFramesCache.set(videoId, allZones);
        setFrames(allZones);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [videoId]);

  // Smooth live rhythmic drift while video is actively playing so ambient mode feels alive
  useEffect(() => {
    if (!isPlaying || !videoId) return;
    const timer = window.setInterval(() => {
      setPhaseTick((t) => (t + 1) % 3600);
    }, 1200);
    return () => window.clearInterval(timer);
  }, [isPlaying, videoId]);

  // Compute current timeline-interpolated 4-corner + dominant/secondary color zones
  const liveColors = useMemo<LiveAmbientColors>(() => {
    if (!videoId || !frames || frames.length === 0) {
      return {
        active: false,
        pulse: 0,
        dominant: NEUTRAL_RGB,
        secondary: NEUTRAL_RGB,
        topLeft: NEUTRAL_RGB,
        topRight: NEUTRAL_RGB,
        bottomLeft: NEUTRAL_RGB,
        bottomRight: NEUTRAL_RGB,
      };
    }

    if (frames.length === 1) {
      return {
        ...frames[0],
        active: true,
        pulse: isPlaying ? 0.5 + 0.5 * Math.sin(phaseTick * 0.65) : 0.2,
      };
    }

    // Map playback progress smoothly across all extracted video frames (0 -> 1 -> 2 -> 3)
    const rawProgress =
      duration > 5
        ? Math.max(0, Math.min(0.999, liveTime / duration))
        : ((phaseTick * 0.04) % 1);

    // Subtle live micro-oscillation when playing so colors gently breathe around the current moment
    const microShift = isPlaying ? Math.sin(liveTime * 0.35 + phaseTick * 0.4) * 0.06 : 0;
    const clampedProgress = Math.max(0, Math.min(0.999, rawProgress + microShift));

    const scaled = clampedProgress * (frames.length - 1);
    const idxA = Math.floor(scaled);
    const idxB = Math.min(frames.length - 1, idxA + 1);
    const frac = scaled - idxA;

    const interpolated = interpolateZones(frames[idxA], frames[idxB], frac);
    return {
      ...interpolated,
      active: true,
      pulse: isPlaying ? 0.5 + 0.5 * Math.sin(liveTime * 0.9 + phaseTick * 0.5) : 0.15,
    };
  }, [videoId, frames, liveTime, duration, isPlaying, phaseTick]);

  // Sync live dynamic video colors into CSS custom properties on :root (preserving --brand-accent #FF0033!)
  useEffect(() => {
    const root = document.documentElement;
    if (!liveColors.active || !enabled) {
      root.style.setProperty('--sr-dyn-active', '0');
      root.style.removeProperty('--sr-dyn-r');
      root.style.removeProperty('--sr-dyn-g');
      root.style.removeProperty('--sr-dyn-b');
      root.style.removeProperty('--sr-dyn2-r');
      root.style.removeProperty('--sr-dyn2-g');
      root.style.removeProperty('--sr-dyn2-b');
      return;
    }

    root.style.setProperty('--sr-dyn-active', '1');
    root.style.setProperty('--sr-dyn-r', String(liveColors.dominant.r));
    root.style.setProperty('--sr-dyn-g', String(liveColors.dominant.g));
    root.style.setProperty('--sr-dyn-b', String(liveColors.dominant.b));
    root.style.setProperty('--sr-dyn2-r', String(liveColors.secondary.r));
    root.style.setProperty('--sr-dyn2-g', String(liveColors.secondary.g));
    root.style.setProperty('--sr-dyn2-b', String(liveColors.secondary.b));
  }, [liveColors, enabled]);

  // Clean up dynamic CSS variables when leaving the Watch Room
  useEffect(() => {
    return () => {
      const root = document.documentElement;
      root.style.setProperty('--sr-dyn-active', '0');
      root.style.removeProperty('--sr-dyn-r');
      root.style.removeProperty('--sr-dyn-g');
      root.style.removeProperty('--sr-dyn-b');
      root.style.removeProperty('--sr-dyn2-r');
      root.style.removeProperty('--sr-dyn2-g');
      root.style.removeProperty('--sr-dyn2-b');
    };
  }, []);

  return liveColors;
}
