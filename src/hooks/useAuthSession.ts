import { useCallback, useEffect, useRef, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { isSupabaseConfigured } from '../lib/supabase.ts';
import {
  ensureAnonymousSession,
  subscribeToAuthChanges,
} from '../services/authService.ts';
import type { AuthStatus } from '../types/game.ts';

interface UseAuthSessionResult {
  session: Session | null;
  userId: string | null;
  status: AuthStatus;
  error: unknown;
  retry: () => Promise<Session | null>;
}

export function useAuthSession(): UseAuthSessionResult {
  const [session, setSession] = useState<Session | null>(null);
  const [status, setStatus] = useState<AuthStatus>(
    isSupabaseConfigured ? 'loading' : 'unconfigured'
  );
  const [error, setError] = useState<unknown>(null);
  const mountedRef = useRef(true);

  const bootstrap = useCallback(async (): Promise<Session | null> => {
    if (!isSupabaseConfigured) {
      if (mountedRef.current) setStatus('unconfigured');
      return null;
    }

    if (mountedRef.current) {
      setStatus('loading');
      setError(null);
    }

    try {
      const activeSession = await ensureAnonymousSession();
      if (mountedRef.current) {
        setSession(activeSession);
        setStatus('ready');
      }
      return activeSession;
    } catch (err) {
      if (mountedRef.current) {
        setError(err);
        setStatus('error');
      }
      return null;
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    if (!isSupabaseConfigured) {
      return () => {
        mountedRef.current = false;
      };
    }

    void bootstrap();
    const unsubscribe = subscribeToAuthChanges((nextSession) => {
      if (!mountedRef.current) return;
      setSession(nextSession);
      if (nextSession) {
        setStatus('ready');
        setError(null);
      }
    });

    return () => {
      mountedRef.current = false;
      unsubscribe();
    };
  }, [bootstrap]);

  return {
    session,
    userId: session?.user?.id ?? null,
    status,
    error,
    retry: bootstrap,
  };
}
