import {
  canAccept,
  canCancel,
  canComplete,
  canDecline,
  canRespondToRequest,
  canReview,
  isFuture,
  normaliseSkillName,
  parseCoins,
  skillNameKey,
} from './rules';

describe('canRespondToRequest / canAccept / canDecline', () => {
  it('UT-01 accepts a pending request', () => {
    expect(canAccept('PENDING')).toBe(true);
    expect(canDecline('PENDING')).toBe(true);
  });

  it('UT-02 refuses every request that is no longer pending', () => {
    for (const status of ['ACCEPTED', 'DECLINED', 'CANCELLED', 'COMPLETED']) {
      expect(canAccept(status)).toBe(false);
      expect(canDecline(status)).toBe(false);
    }
  });

  it('is not fooled by case or stray whitespace', () => {
    expect(canRespondToRequest(' pending ')).toBe(true);
  });

  it('refuses a missing status rather than guessing', () => {
    expect(canRespondToRequest(undefined)).toBe(false);
    expect(canRespondToRequest(null)).toBe(false);
    expect(canRespondToRequest('')).toBe(false);
  });
});

describe('canComplete', () => {
  it('UT-03 allows a scheduled session', () => {
    expect(canComplete('SCHEDULED')).toBe(true);
  });

  it('UT-04 refuses a cancelled or already completed session', () => {
    expect(canComplete('CANCELLED')).toBe(false);
    expect(canComplete('COMPLETED')).toBe(false);
  });
});

describe('canCancel', () => {
  it('allows only a scheduled session', () => {
    expect(canCancel('SCHEDULED')).toBe(true);
    expect(canCancel('COMPLETED')).toBe(false);
    expect(canCancel('CANCELLED')).toBe(false);
  });
});

describe('canReview', () => {
  it('UT-05 allows a completed session that has no review', () => {
    expect(canReview('COMPLETED', false)).toBe(true);
    expect(canReview('COMPLETED', null)).toBe(true);
  });

  it('UT-06 refuses a session that has not completed', () => {
    expect(canReview('SCHEDULED', false)).toBe(false);
  });

  it('refuses a second review of the same session', () => {
    expect(canReview('COMPLETED', true)).toBe(false);
  });
});

describe('isFuture', () => {
  const now = new Date('2026-11-29T10:00:00.000Z');

  it('UT-07 accepts a time one minute ahead', () => {
    expect(isFuture(new Date('2026-11-29T10:01:00.000Z'), now)).toBe(true);
  });

  it('UT-08 refuses one minute before, and the current instant', () => {
    expect(isFuture(new Date('2026-11-29T09:59:00.000Z'), now)).toBe(false);
    expect(isFuture(new Date(now.getTime()), now)).toBe(false);
  });

  it('refuses a missing or unparseable date', () => {
    expect(isFuture(null, now)).toBe(false);
    expect(isFuture(undefined, now)).toBe(false);
    expect(isFuture(new Date('not a date'), now)).toBe(false);
  });
});

describe('parseCoins', () => {
  it('UT-09 accepts a whole price', () => {
    expect(parseCoins('25')).toBe(25);
    expect(parseCoins(' 10 ')).toBe(10);
    expect(parseCoins('0')).toBe(0);
  });

  it('UT-10 rejects zero-length, negative, decimal and word input', () => {
    expect(parseCoins('')).toBeNull();
    expect(parseCoins('   ')).toBeNull();
    expect(parseCoins('-5')).toBeNull();
    expect(parseCoins('-0.5')).toBeNull();
    expect(parseCoins('2.5')).toBeNull();
    expect(parseCoins('abc')).toBeNull();
    expect(parseCoins(undefined)).toBeNull();
  });
});

describe('normaliseSkillName / skillNameKey', () => {
  it('trims and collapses whitespace', () => {
    expect(normaliseSkillName('  React   Native ')).toBe('React Native');
  });

  it('UT-11 gives one key to names that differ only in case or spacing', () => {
    expect(skillNameKey(' React  Native ')).toBe(skillNameKey('react native'));
  });

  it('UT-12 keeps different skills apart', () => {
    expect(skillNameKey('React')).not.toBe(skillNameKey('React Native'));
  });

  it('returns an empty key for empty input', () => {
    expect(skillNameKey('   ')).toBe('');
  });
});
