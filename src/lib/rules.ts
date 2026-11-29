/**
 * Business rules for the SkillSwap exchange, kept in one place so they can be
 * tested without rendering a screen.
 *
 * Every function is pure: same input, same output, no network and no clock of
 * its own (the current time is passed in where it matters). That is what makes
 * them testable in Jest without a device or a database.
 */

export type RequestStatus =
  | 'PENDING'
  | 'ACCEPTED'
  | 'DECLINED'
  | 'CANCELLED'
  | 'COMPLETED';

export type SessionStatus = 'SCHEDULED' | 'COMPLETED' | 'CANCELLED';

const normalise = (value?: string | null): string =>
  (value ?? '').trim().toUpperCase();

/** A request can be answered only while it is still pending. */
export function canRespondToRequest(status?: string | null): boolean {
  return normalise(status) === 'PENDING';
}

export const canAccept = canRespondToRequest;
export const canDecline = canRespondToRequest;

/** Only a scheduled session may be marked complete; a cancelled one may not. */
export function canComplete(status?: string | null): boolean {
  return normalise(status) === 'SCHEDULED';
}

/** Only a scheduled session may be cancelled. */
export function canCancel(status?: string | null): boolean {
  return normalise(status) === 'SCHEDULED';
}

/** A review belongs to a completed session that has not been reviewed yet. */
export function canReview(
  sessionStatus?: string | null,
  hasReview?: boolean | null
): boolean {
  return normalise(sessionStatus) === 'COMPLETED' && hasReview !== true;
}

/**
 * A lesson must be booked for a time in the future. The boundary is inclusive:
 * a slot equal to the current instant counts as past, because by the time the
 * request is written the time has already arrived.
 */
export function isFuture(date?: Date | null, now: Date = new Date()): boolean {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return false;
  return date.getTime() > now.getTime();
}

/**
 * A coin price is a whole, non-negative number. Rejects empty input, negatives,
 * decimals and anything that is not a number.
 */
export function parseCoins(text?: string | null): number | null {
  const raw = (text ?? '').trim();
  if (!/^\d+$/.test(raw)) return null;
  const value = Number(raw);
  return Number.isSafeInteger(value) && value >= 0 ? value : null;
}

/**
 * A skill name is the catalogue key. Outer whitespace and runs of inner
 * whitespace are collapsed so "React   Native" and "React Native" resolve to
 * the same row. Case is preserved for display; comparison is case-insensitive.
 */
export function normaliseSkillName(name?: string | null): string {
  return (name ?? '').trim().replace(/\s+/g, ' ');
}

export function skillNameKey(name?: string | null): string {
  return normaliseSkillName(name).toLowerCase();
}
