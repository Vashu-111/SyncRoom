export const ROOM_CODE_REGEX = /^[A-HJ-NP-Z2-9]{4}$/;
export const LOOSE_ROOM_CODE_REGEX = /^[A-Z0-9]{4}$/;

export const ALLOWED_REACTION_EMOJIS = ['😂', '❤️', '🔥', '💀', '👏', '😭', '🎵', '🤯'] as const;

export function normalizeRoomCode(input: string): string {
  return input.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
}

export function validateRoomCode(code: string): { valid: boolean; normalized: string; error?: string } {
  const normalized = normalizeRoomCode(code);
  if (normalized.length !== 4 || !LOOSE_ROOM_CODE_REGEX.test(normalized)) {
    return {
      valid: false,
      normalized,
      error: 'Room code must be 4 letters or numbers (e.g. A7K9).',
    };
  }
  return { valid: true, normalized };
}

export function validateDisplayName(name: string): { valid: boolean; sanitized: string; error?: string } {
  const sanitized = name.replace(/[\u0000-\u001F\u007F]/g, '').replace(/\s+/g, ' ').trim();
  if (sanitized.length < 2) {
    return {
      valid: false,
      sanitized,
      error: 'Display name must be at least 2 characters.',
    };
  }
  if (sanitized.length > 28) {
    return {
      valid: false,
      sanitized: sanitized.slice(0, 28),
      error: 'Display name must be 28 characters or fewer.',
    };
  }
  return { valid: true, sanitized };
}

export function validateRoomName(name: string): string {
  const cleaned = name.replace(/[\u0000-\u001F\u007F]/g, '').replace(/\s+/g, ' ').trim();
  if (!cleaned) return 'Watch Party';
  return cleaned.slice(0, 48);
}

export function validateMessageText(text: string, maxLength = 500): { valid: boolean; sanitized: string; error?: string } {
  const sanitized = text.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim();
  if (!sanitized) {
    return { valid: false, sanitized: '', error: 'Message cannot be empty.' };
  }
  if (sanitized.length > maxLength) {
    return {
      valid: false,
      sanitized: sanitized.slice(0, maxLength),
      error: `Message cannot exceed ${maxLength} characters.`,
    };
  }
  return { valid: true, sanitized };
}
