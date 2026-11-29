import { Session } from '@supabase/supabase-js';
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { supabase } from '../lib/supabase';

type AuthContextType = {
  userId: number | null; // Integer id (e.g., 1001) for your tables
  authId: string | null; // Supabase Auth UUID
  session: Session | null;
  loading: boolean;
  // Look up the signed-in user's profile row again (call after creating it).
  refreshUser: (authUuid?: string) => Promise<void>;
};

const AuthContext = createContext<AuthContextType>({
  userId: null,
  authId: null,
  session: null,
  loading: true,
  refreshUser: async () => {},
});

// Right after sign-up the profile row may not exist yet (the sign-up screen
// creates it a moment after the login is made), so try a few times.
const RETRY_COUNT = 6;
const RETRY_DELAY_MS = 500;

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [userId, setUserId] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const authUuidRef = useRef<string | undefined>(undefined);
  // Each lookup gets a number; only the newest one may update the state.
  const lookupRef = useRef(0);

  const fetchDbUserId = useCallback(async (authUuid: string | undefined) => {
    const lookup = ++lookupRef.current;
    authUuidRef.current = authUuid;

    if (!authUuid) {
      setUserId(null);
      setLoading(false);
      return;
    }

    setLoading(true);
    for (let attempt = 0; attempt < RETRY_COUNT; attempt++) {
      const { data } = await supabase
        .from('users')
        .select('id')
        .eq('auth_id', authUuid)
        .maybeSingle();

      if (lookup !== lookupRef.current) return; // a newer lookup took over

      if (data?.id) {
        setUserId(data.id);
        setLoading(false);
        return;
      }
      if (attempt < RETRY_COUNT - 1) await wait(RETRY_DELAY_MS);
      if (lookup !== lookupRef.current) return;
    }

    setUserId(null);
    setLoading(false);
  }, []);

  const refreshUser = useCallback(
    (authUuid?: string) => fetchDbUserId(authUuid ?? authUuidRef.current),
    [fetchDbUserId]
  );

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session);
      fetchDbUserId(session?.user.id);
    });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      setSession(session);
      fetchDbUserId(session?.user.id);
    });

    return () => subscription.unsubscribe();
  }, [fetchDbUserId]);

  return (
    <AuthContext.Provider
      value={{
        userId,
        authId: session?.user.id ?? null,
        session,
        loading,
        refreshUser,
      }}>
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);
