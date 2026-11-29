/**
 * Meeting rooms for SkillSwap.
 *
 * Jitsi creates a room the moment somebody opens its URL, so no API key, no
 * account and no server call are needed: the room *is* the link. The suffix is
 * random so two requests never collide, and it is generated once and stored, so
 * both participants open the same room.
 */

const ROOM_PREFIX = 'https://meet.jit.si/skillswap';

function randomSuffix(length = 8): string {
  const alphabet = 'abcdefghijkmnpqrstuvwxyz23456789';
  let out = '';
  for (let i = 0; i < length; i += 1) {
    out += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  return out;
}

/** A room name that is unique per accepted request and safe inside a URL. */
export function buildJitsiRoomLink(requestId: number | string): string {
  const id = String(requestId).replace(/[^0-9]/g, '') || '0';
  return `${ROOM_PREFIX}-${id}-${randomSuffix()}`;
}

/** True when a string is a room link this app produced. */
export function isJitsiRoomLink(value?: string | null): boolean {
  return typeof value === 'string' && value.startsWith(`${ROOM_PREFIX}-`);
}
