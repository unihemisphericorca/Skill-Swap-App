/**
 * Configuration the client needs at launch.
 *
 * The anonymous key is public by design: it ships inside the app bundle and
 * every request it makes is still filtered by row-level security in the
 * database. The service-role key must never appear here.
 *
 * Both values can be overridden at build time so a test project and a live
 * project can share one codebase.
 */

export const SUPABASE_URL =
  process.env.EXPO_PUBLIC_SUPABASE_URL ??
  'https://dashxujeipsyqjizjqup.supabase.co';

export const SUPABASE_ANON_KEY =
  process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ??
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImRhc2h4dWplaXBzeXFqaXpqcXVwIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTE1NDg2NzQsImV4cCI6MjEwNzEyNDY3NH0.Dqb95mpIWdhC5JXbk3be9LwCJzE9VhALHQOH555sEeU';
