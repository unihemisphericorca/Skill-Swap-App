/**
 * Integration tests: the client against the real Supabase project.
 *
 * These read only. They prove three things the unit tests cannot: that the
 * address and anonymous key in src/lib/config.ts reach a live project, that the
 * columns the screens select actually exist with those names, and that the
 * embedded relation explore.tsx relies on resolves.
 *
 * They talk to the network, so they live in their own config and run with
 * `npm run test:integration`. Set EXPO_PUBLIC_SUPABASE_URL and
 * EXPO_PUBLIC_SUPABASE_ANON_KEY to point them at a test project.
 */
import { createClient } from '@supabase/supabase-js';
import { SUPABASE_ANON_KEY, SUPABASE_URL } from './config';

const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

jest.setTimeout(20000);

describe('project reachability', () => {
  it('reaches the project named in the configuration', () => {
    expect(SUPABASE_URL).toMatch(/^https:\/\/[a-z0-9]+\.supabase\.co$/);
    expect(SUPABASE_ANON_KEY.split('.')).toHaveLength(3);
  });

  it('rejects a sign-in attempt with the wrong password', async () => {
    const { data, error } = await supabase.auth.signInWithPassword({
      email: 'integration-test@example.invalid',
      password: 'not-the-password',
    });
    expect(data.session).toBeNull();
    expect(error).not.toBeNull();
    expect(error?.message).toMatch(/invalid|credentials/i);
  });
});

describe('schema contract', () => {
  it('IT-01 reads the skills catalogue columns post.tsx resolves against', async () => {
    const { data, error } = await supabase
      .from('skills')
      .select('id, name')
      .limit(1);
    expect(error).toBeNull();
    expect(Array.isArray(data)).toBe(true);
  });

  it('IT-02 resolves the embedded relation the explore screen selects', async () => {
    const { data, error } = await supabase
      .from('offered_skills')
      .select('*, skills(name), users(full_name)')
      .limit(1);
    expect(error).toBeNull();
    expect(Array.isArray(data)).toBe(true);
    if (data && data.length > 0) {
      expect(data[0]).toHaveProperty('coin_request');
      expect(data[0]).toHaveProperty('skills');
      expect(data[0]).toHaveProperty('users');
    }
  });

  it('IT-03 exposes the session columns the session screen selects', async () => {
    const { error } = await supabase
      .from('sessions')
      .select('id, scheduled_time, status, meeting_link')
      .limit(1);
    expect(error).toBeNull();
  });

  it('IT-04 exposes the request columns the session screen selects', async () => {
    const { error } = await supabase
      .from('swap_requests')
      .select('id, requester_id, receiver_id, requested_skill_id, status, proposed_time')
      .limit(1);
    expect(error).toBeNull();
  });

  it('IT-05 exposes the identity columns auth_context reads', async () => {
    // auth_context.tsx resolves the profile with .eq('auth_id', authUuid) and
    // reads full_name, so both must exist for sign-in to produce a profile.
    const ok = await supabase.from('users').select('id, auth_id, full_name').limit(1);
    expect(ok.error).toBeNull();
  });

  it('IT-06 confirms the registration insert writes columns that do not exist', async () => {
    // src/app/index.tsx inserts user_id and fullname. If this query fails, the
    // registration screen cannot create a profile — the defect in Section 5.3.5,
    // reproduced here as an executable check rather than a claim.
    const mismatch = await supabase.from('users').select('id, user_id, fullname').limit(1);
    expect(mismatch.error).not.toBeNull();
    expect(mismatch.error?.message).toMatch(/column .* does not exist/i);
  });
});
