import { buildJitsiRoomLink, isJitsiRoomLink } from './video';

describe('buildJitsiRoomLink', () => {
  it('produces a Jitsi URL carrying the request id', () => {
    const link = buildJitsiRoomLink(42);
    expect(link).toMatch(/^https:\/\/meet\.jit\.si\/skillswap-42-[a-z0-9]{8}$/);
  });

  it('accepts an id that arrives as a string', () => {
    expect(buildJitsiRoomLink('1007')).toContain('skillswap-1007-');
  });

  it('gives two accepted requests two different rooms', () => {
    const a = buildJitsiRoomLink(1);
    const b = buildJitsiRoomLink(1);
    expect(a).not.toBe(b);
  });

  it('never puts a character in the URL that needs escaping', () => {
    expect(buildJitsiRoomLink(9)).not.toMatch(/[^a-z0-9:/.-]/);
  });

  it('recognises its own links and rejects others', () => {
    expect(isJitsiRoomLink(buildJitsiRoomLink(3))).toBe(true);
    expect(isJitsiRoomLink('https://meet.google.com/abc-defg-hij')).toBe(false);
    expect(isJitsiRoomLink(null)).toBe(false);
  });
});
