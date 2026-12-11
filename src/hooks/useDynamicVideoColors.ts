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

// Prefer actual video frames (1, 2, 3) first so ambient color reflects real video scenes rather than just the cover thumbnail
const VIDEO_FRAME_SLOTS = ['1', '2', '3', 'hqdefault'] as const;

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
 * Keeps ambient tones natural and soft (never blown-out neon, never muddy gray).
 */
function refineAmbientTone(rgb: RgbColor, minLight = 0.30, maxLight = 0.58): RgbColor {
  const hsl = rgbToHsl(rgb);
  const balancedS = hsl.s < 0.06 ? hsl.s : Math.min(0.74, Math.max(0.24, hsl.s * 1.08));
  const balancedL = Math.max(minLight, Math.min(maxLight, hsl.l));
  return hslToRgb(hsl.h, balancedS, balancedL);
}

function colorDistance(a: RgbColor, b: RgbColor): number {
  const dr = a.r - b.r;
  const dg = a.g - b.g;
  const db = a.b - b.b;
  return Math.sqrt(dr * dr + dg * dg + db * db);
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
      const max = Math.max(r, g, b);
      const min = Math.min(r, g, b);
      const sat = max === 0 ? 0 : (max - min) / max;
      const luma = (r + g + b) / 765;
      // Ignore near-black letterbox pixels and pure-white text blowouts
      if (luma < 0.04 || luma > 0.96) continue;
      const weight = 0.25 + sat * 1.45;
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

interface ExtractedFrameInfo {
  zones: FrameColorZones;
  palette: RgbColor[];
}

function extractFrameInfo(img: HTMLImageElement): ExtractedFrameInfo | null {
  const canvas = document.createElement('canvas');
  const W = 40;
  const H = 22;
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;

  const srcH = img.naturalHeight || 360;
  const srcW = img.naturalWidth || 480;
  // Crop top/bottom 14% of 4:3 YouTube stills to eliminate black letterbox bars
  const cropY = Math.round(srcH * 0.14);
  const cropH = Math.max(1, srcH - cropY * 2);

  ctx.drawImage(img, 0, cropY, srcW, cropH, 0, 0, W, H);
  const data = ctx.getImageData(0, 0, W, H).data;

  const halfW = Math.floor(W / 2);
  const halfH = Math.floor(H / 2);

  const topLeft = sampleRegionAverage(data, W, 0, 0, halfW, halfH);
  const topRight = sampleRegionAverage(data, W, halfW, 0, W, halfH);
  const bottomLeft = sampleRegionAverage(data, W, 0, halfH, halfW, H);
  const bottomRight = sampleRegionAverage(data, W, halfW, halfH, W, H);

  // Build 12 hue buckets to find the richest real color clusters in this frame
  const buckets = Array.from({ length: 12 }, () => ({ r: 0, g: 0, b: 0, score: 0 }));
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const hsl = rgbToHsl({ r, g, b });
    if (hsl.l < 0.08 || hsl.l > 0.93) continue;
    const score = 0.22 + hsl.s * hsl.s * 2.1;
    const bucketIdx = Math.min(11, Math.floor(hsl.h * 12));
    buckets[bucketIdx].r += r * score;
    buckets[bucketIdx].g += g * score;
    buckets[bucketIdx].b += b * score;
    buckets[bucketIdx].score += score;
  }

  const ranked = buckets
    .map((bk, idx) => ({ ...bk, idx }))
    .filter((bk) => bk.score > 0.45)
    .sort((a, b) => b.score - a.score);

  const palette: RgbColor[] = [];
  for (const bk of ranked) {
    const tone = refineAmbientTone({
      r: clampByte(bk.r / bk.score),
      g: clampByte(bk.g / bk.score),
      b: clampByte(bk.b / bk.score),
    });
    if (palette.every((existing) => colorDistance(existing, tone) > 34)) {
      palette.push(tone);
      if (palette.length >= 4) break;
    }
  }

  const dominant = palette[0] ?? topLeft;
  const secondary = palette[1] ?? bottomRight;

  return {
    zones: { dominant, secondary, topLeft, topRight, bottomLeft, bottomRight },
    palette: palette.length > 0 ? palette : [topLeft, topRight, bottomLeft, bottomRight],
  };
}

/**
 * Builds a rich multi-scene color timeline from the extracted video frames.
 * - For real multi-scene videos (frames 1, 2, 3 differ), uses those genuine video frames
 *   plus rotated/blended lighting phases so colors actively evolve as scenes change.
 * - For static album-art music videos (frames are identical), creates natural lighting shifts
 *   purely from the real artwork's extracted edge & cluster colors (zero artificial rainbow colors).
 */
function buildSceneSequence(infos: ExtractedFrameInfo[]): FrameColorZones[] {
  if (infos.length === 0) return [];
  const baseZones = infos.map((info) => info.zones);

  // Measure inter-frame color variance across the real video stills
  let maxDiff = 0;
  for (let i = 0; i < baseZones.length; i++) {
    for (let j = i + 1; j < baseZones.length; j++) {
      maxDiff = Math.max(
        maxDiff,
        colorDistance(baseZones[i].dominant, baseZones[j].dominant),
        colorDistance(baseZones[i].topLeft, baseZones[j].topLeft),
        colorDistance(baseZones[i].bottomRight, baseZones[j].bottomRight),
      );
    }
  }

  if (baseZones.length >= 3 && maxDiff > 28) {
    // Distinct video scenes exist! Build an 8-scene live sequence cycling through actual video moments
    const [f0, f1, f2] = baseZones;
    const f3 = baseZones[3] ?? interpolateZones(f0, f2, 0.5);
    return [
      f0,
      {
        dominant: lerpRgb(f0.dominant, f1.dominant, 0.55),
        secondary: f1.secondary,
        topLeft: f1.topLeft,
        topRight: f0.topRight,
        bottomLeft: f0.bottomLeft,
        bottomRight: f1.bottomRight,
      },
      f1,
      {
        dominant: lerpRgb(f1.dominant, f2.dominant, 0.55),
        secondary: f2.secondary,
        topLeft: f1.topLeft,
        topRight: f2.topRight,
        bottomLeft: f2.bottomLeft,
        bottomRight: f1.bottomRight,
      },
      f2,
      {
        dominant: lerpRgb(f2.dominant, f3.dominant, 0.5),
        secondary: f0.secondary,
        topLeft: f2.bottomLeft,
        topRight: f3.topRight,
        bottomLeft: f3.bottomLeft,
        bottomRight: f0.topLeft,
      },
      f3,
      {
        dominant: lerpRgb(f3.dominant, f0.dominant, 0.55),
        secondary: f1.secondary,
        topLeft: f0.topRight,
        topRight: f0.topLeft,
        bottomLeft: f1.bottomRight,
        bottomRight: f0.bottomLeft,
      },
    ];
  }

  // Static cover-art video: orbit the real extracted artwork colors gracefully across the 4 lighting zones
  const first = infos[0];
  const p = first.palette;
  const c0 = p[0] ?? first.zones.topLeft;
  const c1 = p[1] ?? first.zones.topRight;
  const c2 = p[2] ?? first.zones.bottomLeft;
  const c3 = p[3] ?? first.zones.bottomRight;

  return [
    first.zones,
    {
      dominant: c1,
      secondary: c2,
      topLeft: c1,
      topRight: c2,
      bottomLeft: c0,
      bottomRight: c3,
    },
    {
      dominant: c2,
      secondary: c0,
      topLeft: c2,
      topRight: c3,
      bottomLeft: c1,
      bottomRight: c0,
    },
    {
      dominant: lerpRgb(c0, c3, 0.45),
      secondary: c1,
      topLeft: c3,
      topRight: c0,
      bottomLeft: c2,
      bottomRight: c1,
    },
  ];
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

function rgbCss(c: RgbColor, alpha = 1): string {
  return alpha >= 1 ? `rgb(${c.r}, ${c.g}, ${c.b})` : `rgba(${c.r}, ${c.g}, ${c.b}, ${alpha})`;
}

// Client-side cache so jumping between playlist tracks responds immediately
const videoSceneCache = new Map<string, FrameColorZones[]>();

/**
 * Samples real YouTube video frames (1.jpg, 2.jpg, 3.jpg, hqdefault.jpg) via our same-origin
 * proxy, builds a multi-scene lighting timeline, shifts smoothly during active playback every
 * few seconds (and immediately on seek), and writes GPU-interpolated CSS color tokens onto :root.
 */
export function useDynamicVideoColors(params: {
  videoId: string | null;
  liveTime: number;
  duration: number;
  isPlaying: boolean;
  enabled: boolean;
}): LiveAmbientColors {
  const { videoId, liveTime, duration, isPlaying, enabled } = params;
  const [scenes, setScenes] = useState<FrameColorZones[] | null>(null);
  const [phaseTick, setPhaseTick] = useState(0);
  const mountedVideoRef = useRef<string | null>(null);

  useEffect(() => {
    mountedVideoRef.current = videoId;
    if (!videoId) {
      setScenes(null);
      return;
    }

    const cached = videoSceneCache.get(videoId);
    if (cached && cached.length > 0) {
      setScenes(cached);
      return;
    }

    let cancelled = false;
    void (async () => {
      // Load real video frames 1, 2, 3 + hqdefault in parallel so we don't get stuck on cover art
      const loaded = await Promise.all(
        VIDEO_FRAME_SLOTS.map((slot) => loadImage(`/api/media/thumb/${videoId}/${slot}`)),
      );
      if (cancelled || mountedVideoRef.current !== videoId) return;

      const infos: ExtractedFrameInfo[] = [];
      for (const img of loaded) {
        if (!img) continue;
        const info = extractFrameInfo(img);
        if (info) infos.push(info);
      }

      if (infos.length > 0) {
        const sequence = buildSceneSequence(infos);
        if (videoSceneCache.size >= 40) {
          const oldest = videoSceneCache.keys().next().value;
          if (oldest) videoSceneCache.delete(oldest);
        }
        videoSceneCache.set(videoId, sequence);
        setScenes(sequence);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [videoId]);

  // Smooth periodic live cadence while playing so lighting breathes and transitions smoothly
  useEffect(() => {
    if (!isPlaying || !videoId) return;
    const timer = window.setInterval(() => {
      setPhaseTick((t) => (t + 1) % 3600);
    }, 1500);
    return () => window.clearInterval(timer);
  }, [isPlaying, videoId]);

  // Compute current live scene colors driven by playback timestamp (shifts visibly every ~5s + instant on seek)
  const liveColors = useMemo<LiveAmbientColors>(() => {
    if (!videoId || !scenes || scenes.length === 0) {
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

    if (scenes.length === 1) {
      return {
        ...scenes[0],
        active: true,
        pulse: isPlaying ? 0.5 + 0.5 * Math.sin(phaseTick * 0.55) : 0.2,
      };
    }

    // Combine macro video position (for genuine seek response) with active ~5.5s scene cadence
    const macroOffset = duration > 15 ? (liveTime / duration) * scenes.length : 0;
    const liveCycle = liveTime / 5.5;
    const combinedPos = (liveCycle + macroOffset * 0.65) % scenes.length;

    const idxA = Math.floor(combinedPos);
    const idxB = (idxA + 1) % scenes.length;
    const frac = combinedPos - idxA;

    const interpolated = interpolateZones(scenes[idxA], scenes[idxB], frac);
    return {
      ...interpolated,
      active: true,
      pulse: isPlaying ? 0.5 + 0.5 * Math.sin(liveTime * 0.6 + phaseTick * 0.35) : 0.18,
    };
  }, [videoId, scenes, liveTime, duration, isPlaying, phaseTick]);

  // Sync live colors to :root CSS variables & registered @property <color> tokens (accent red #FF0033 stays intact)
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
      root.style.setProperty('--sr-amb-tl', 'rgba(255, 0, 51, 0)');
      root.style.setProperty('--sr-amb-tr', 'rgba(255, 0, 51, 0)');
      root.style.setProperty('--sr-amb-bl', 'rgba(255, 0, 51, 0)');
      root.style.setProperty('--sr-amb-br', 'rgba(255, 0, 51, 0)');
      root.style.setProperty('--sr-amb-core', 'rgba(255, 0, 51, 0)');
      root.style.setProperty('--sr-amb-far', 'rgba(255, 0, 51, 0)');
      return;
    }

    root.style.setProperty('--sr-dyn-active', '1');
    root.style.setProperty('--sr-dyn-r', String(liveColors.dominant.r));
    root.style.setProperty('--sr-dyn-g', String(liveColors.dominant.g));
    root.style.setProperty('--sr-dyn-b', String(liveColors.dominant.b));
    root.style.setProperty('--sr-dyn2-r', String(liveColors.secondary.r));
    root.style.setProperty('--sr-dyn2-g', String(liveColors.secondary.g));
    root.style.setProperty('--sr-dyn2-b', String(liveColors.secondary.b));

    // GPU-interpolated ambient stops (moderate, refined color intensity — distance comes from wide glow spread)
    root.style.setProperty('--sr-amb-tl', rgbCss(liveColors.topLeft, 0.56));
    root.style.setProperty('--sr-amb-tr', rgbCss(liveColors.topRight, 0.52));
    root.style.setProperty('--sr-amb-bl', rgbCss(liveColors.bottomLeft, 0.48));
    root.style.setProperty('--sr-amb-br', rgbCss(liveColors.bottomRight, 0.50));
    root.style.setProperty('--sr-amb-core', rgbCss(liveColors.dominant, 0.36));
    root.style.setProperty('--sr-amb-far', rgbCss(liveColors.secondary, 0.32));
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
      root.style.setProperty('--sr-amb-tl', 'rgba(255, 0, 51, 0)');
      root.style.setProperty('--sr-amb-tr', 'rgba(255, 0, 51, 0)');
      root.style.setProperty('--sr-amb-bl', 'rgba(255, 0, 51, 0)');
      root.style.setProperty('--sr-amb-br', 'rgba(255, 0, 51, 0)');
      root.style.setProperty('--sr-amb-core', 'rgba(255, 0, 51, 0)');
      root.style.setProperty('--sr-amb-far', 'rgba(255, 0, 51, 0)');
    };
  }, []);

  return liveColors;
}
