import { AnimatePresence, motion } from 'motion/react';
import type { FloatingReaction } from '../../types/syncroom.ts';

interface FloatingReactionsOverlayProps {
  reactions: FloatingReaction[];
  enabled: boolean;
}

/**
 * Renders subtle transient real-time reactions in a narrow non-interactive strip along the right
 * edge of the player stage so neither video content nor native YouTube controls are obstructed.
 */
export function FloatingReactionsOverlay({ reactions, enabled }: FloatingReactionsOverlayProps) {
  if (!enabled || reactions.length === 0) return null;

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute top-2 right-2 bottom-16 w-36 overflow-hidden z-10"
    >
      <AnimatePresence>
        {reactions.map((r) => (
          <motion.div
            key={r.id}
            initial={{ opacity: 0, y: 96, scale: 0.78 }}
            animate={{ opacity: [0, 0.95, 0.95, 0], y: -16, scale: [0.9, 1.08, 1] }}
            exit={{ opacity: 0 }}
            transition={{ duration: 2.2, ease: 'easeOut' }}
            style={{ right: `${Math.min(64, Math.max(4, r.xOffset * 0.6))}%` }}
            className="absolute bottom-2 flex flex-col items-center select-none"
          >
            <span className="text-xl drop-shadow leading-none">{r.emoji}</span>
            <span className="mt-0.5 text-[10px] font-medium text-white/90 bg-black/60 px-1.5 py-0.5 rounded truncate max-w-[78px]">
              {r.authorName}
            </span>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}
