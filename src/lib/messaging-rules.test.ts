import { countUnread, formatMessageTime, groupMessagesByPartner } from './messaging-rules';

const ME = 1001;

function msg(id: number, sender: number, receiver: number, created: string) {
  return { id, sender_id: sender, receiver_id: receiver, created_at: created };
}

describe('groupMessagesByPartner', () => {
  it('files a message under the other person, not the sender', () => {
    const grouped = groupMessagesByPartner([msg(1, ME, 1003, '2026-11-01T10:00:00Z')], ME);
    expect(Object.keys(grouped)).toEqual(['1003']);
  });

  it('keeps two conversations apart', () => {
    const grouped = groupMessagesByPartner(
      [
        msg(1, ME, 1003, '2026-11-01T10:00:00Z'),
        msg(2, 1004, ME, '2026-11-01T11:00:00Z'),
      ],
      ME
    );
    expect(grouped[1003]).toHaveLength(1);
    expect(grouped[1004]).toHaveLength(1);
  });

  it('orders a thread oldest first even when the rows arrive shuffled', () => {
    const grouped = groupMessagesByPartner(
      [
        msg(3, ME, 1003, '2026-11-01T12:00:00Z'),
        msg(1, ME, 1003, '2026-11-01T10:00:00Z'),
        msg(2, 1003, ME, '2026-11-01T11:00:00Z'),
      ],
      ME
    );
    expect(grouped[1003].map((m) => m.id)).toEqual([1, 2, 3]);
  });

  it('returns nothing for no messages', () => {
    expect(groupMessagesByPartner([], ME)).toEqual({});
  });
});

describe('countUnread', () => {
  it('counts only what this person received and has not read', () => {
    const rows = [
      { receiver_id: ME, is_read: false },
      { receiver_id: ME, is_read: true },
      { receiver_id: 1003, is_read: false },
      { receiver_id: ME, is_read: null },
    ];
    expect(countUnread(rows, ME)).toBe(2);
  });
});

describe('formatMessageTime', () => {
  const now = new Date('2026-11-29T15:00:00');

  it('shows a clock time for today', () => {
    expect(formatMessageTime('2026-11-29T09:30:00', now)).toMatch(/\d/);
  });

  it('shows a date for an earlier day', () => {
    const label = formatMessageTime('2026-11-02T09:30:00', now);
    expect(label).not.toBe('');
    expect(label.length).toBeGreaterThan(3);
  });

  it('returns an empty string for an unreadable timestamp', () => {
    expect(formatMessageTime('not a date', now)).toBe('');
  });
});
