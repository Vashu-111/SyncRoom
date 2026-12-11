import { ALLOWED_REACTION_EMOJIS } from '../../utils/validators.ts';

interface ReactionBarProps {
  disabled: boolean;
  onReact: (emoji: string) => void;
}

export function ReactionBar({ disabled, onReact }: ReactionBarProps) {
  return (
    <div className="flex items-center gap-1 overflow-x-auto">
      {ALLOWED_REACTION_EMOJIS.map((emoji) => (
        <button
          key={emoji}
          type="button"
          disabled={disabled}
          onClick={() => onReact(emoji)}
          title={disabled ? 'Reactions are disabled in this room' : `React with ${emoji}`}
          aria-label={`React with ${emoji}`}
          className="sr-btn-ghost h-9 min-w-[38px] px-2 text-base flex items-center justify-center hover:scale-110 active:scale-95 transition-transform disabled:opacity-40 disabled:cursor-not-allowed shrink-0"
        >
          {emoji}
        </button>
      ))}
    </div>
  );
}
