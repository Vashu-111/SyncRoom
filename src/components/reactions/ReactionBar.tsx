import { ALLOWED_REACTION_EMOJIS } from '../../utils/validators.ts';

interface ReactionBarProps {
  disabled: boolean;
  onReact: (emoji: string) => void;
}

export function ReactionBar({ disabled, onReact }: ReactionBarProps) {
  return (
    <div className="flex items-center gap-1.5 overflow-x-auto py-0.5">
      {ALLOWED_REACTION_EMOJIS.map((emoji) => (
        <button
          key={emoji}
          type="button"
          disabled={disabled}
          onClick={() => onReact(emoji)}
          title={disabled ? 'Reactions are disabled in this room' : `React with ${emoji}`}
          className="sr-btn-icon h-9 min-w-[40px] px-2 text-base flex items-center justify-center active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed shrink-0"
        >
          {emoji}
        </button>
      ))}
    </div>
  );
}
