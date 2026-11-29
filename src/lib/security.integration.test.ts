/**
 * Security probes against the live project, using nothing but the anonymous key
 * that ships inside the app.
 *
 * Each test states the behaviour OBSERVED on 29 November 2026. Where a test
 * records a weakness, the comment says what the fixed version should assert
 * instead: when the policy is corrected these tests go red, which is the point —
 * the failure tells you the finding is closed and that the report needs updating.
 *
 * Run with `npm run test:integration`.
 */
import { createClient } from '@supabase/supabase-js';
import { SUPABASE_ANON_KEY, SUPABASE_URL } from './config';

const anon = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

jest.setTimeout(20000);

describe('what the anonymous key can reach', () => {
  it('SC-01 all profile rows are readable without signing in', async () => {
    const { data, error } = await anon.from('users').select('id, full_name, email').limit(5);
    expect(error).toBeNull();
    // Observed: every profile is public to an anonymous caller, not only to
    // signed-in users. Fixed version: expect(data).toHaveLength(0) or an error.
    expect((data ?? []).length).toBeGreaterThan(0);
  });

  it('SC-06 the users table exposes a password column', async () => {
    const { data, error } = await anon.from('users').select('id, password_hash').limit(1);
    expect(error).toBeNull();
    expect(data?.[0]).toHaveProperty('password_hash');
    // Observed: the column exists and returns a value to an anonymous caller.
    // Supabase Auth hashes passwords; this column does not belong in the app
    // schema at all. Fixed version: the column is dropped and this query errors.
    expect(typeof data?.[0]?.password_hash).toBe('string');
  });

  it('SC-03 ledger entries are readable without signing in', async () => {
    const { data, error } = await anon.from('wallet_transactions').select('id, user_id, amount, status').limit(5);
    expect(error).toBeNull();
    // Observed: ledger rows are visible to an anonymous caller, so the policy in
    // Appendix B (read your own rows) is not in force on the live project.
    expect((data ?? []).length).toBeGreaterThan(0);
  });

  it('SC-07 session rows and their meeting links are readable without signing in', async () => {
    const { data, error } = await anon.from('sessions').select('id, status, meeting_link').limit(5);
    expect(error).toBeNull();
    // Observed: a caller with no session can read every meeting link, including
    // links for sessions that have not happened yet, so the room is not private.
    // Fixed version: expect(data).toHaveLength(0) for a foreign session.
    expect((data ?? []).length).toBeGreaterThan(0);
  });
});
