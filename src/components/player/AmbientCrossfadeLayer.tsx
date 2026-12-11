import { useEffect, useRef, useState, type CSSProperties } from 'react';

interface AmbientCrossfadeLayerProps {
  gradient: string | null;
  opacity: number;
  className?: string;
  style?: CSSProperties;
}

/**
 * Zero-blur, GPU-composited two-slot cross-fading ambient layer.
 * Paints a new soft multi-stop radial gradient into the hidden slot and transitions
 * ONLY `opacity` on the compositor thread — zero filter:blur() fill-rate stalls,
 * zero @property per-frame gradient repaints, and zero mobile SurfaceView flicker.
 */
export function AmbientCrossfadeLayer({
  gradient,
  opacity,
  className = '',
  style,
}: AmbientCrossfadeLayerProps) {
  const [slots, setSlots] = useState<[string | null, string | null]>([gradient, null]);
  const [activeSlot, setActiveSlot] = useState<0 | 1>(0);
  const lastGradientRef = useRef<string | null>(gradient);
  const activeSlotRef = useRef<0 | 1>(0);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    if (gradient === lastGradientRef.current) return;
    lastGradientRef.current = gradient;

    if (!gradient) {
      setSlots([null, null]);
      return;
    }

    const nextSlot: 0 | 1 = activeSlotRef.current === 0 ? 1 : 0;
    setSlots((prev) => (nextSlot === 0 ? [gradient, prev[1]] : [prev[0], gradient]));

    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
    }
    // Wait one frame so the browser commits the hidden layer's static gradient before fading opacity
    rafRef.current = window.requestAnimationFrame(() => {
      rafRef.current = window.requestAnimationFrame(() => {
        activeSlotRef.current = nextSlot;
        setActiveSlot(nextSlot);
        rafRef.current = null;
      });
    });

    return () => {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [gradient]);

  const layerBaseStyle: CSSProperties = {
    transform: 'translate3d(0, 0, 0)',
    backfaceVisibility: 'hidden',
    WebkitBackfaceVisibility: 'hidden',
    willChange: 'opacity',
    contain: 'strict',
    transition: 'opacity 2200ms cubic-bezier(0.4, 0, 0.2, 1)',
  };

  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none select-none ${className}`}
      style={{
        ...style,
        transform: 'translate3d(0, 0, 0)',
        contain: 'layout style paint',
      }}
    >
      <div
        className="absolute inset-0"
        style={{
          ...layerBaseStyle,
          backgroundImage: slots[0] ?? 'none',
          opacity: activeSlot === 0 && slots[0] ? opacity : 0,
        }}
      />
      <div
        className="absolute inset-0"
        style={{
          ...layerBaseStyle,
          backgroundImage: slots[1] ?? 'none',
          opacity: activeSlot === 1 && slots[1] ? opacity : 0,
        }}
      />
    </div>
  );
}
