import type { Session } from '@supabase/supabase-js';
import { getSupabaseClient, isSupabaseConfigured } from '../lib/supabase.ts';

let pendingSessionPromise: Promise<Session> | null = null;

function syncRealtimeAuth(session: Session | null): void {
  if (!isSupabaseConfigured || !session?.access_token) return;
  const client = getSupabaseClient();
  void client.realtime.setAuth(session.access_token);
}

export async function getCurrentSession(): Promise<Session | null> {
  if (!isSupabaseConfigured) return null;
  const client = getSupabaseClient();
  const { data, error } = await client.auth.getSession();
  if (error) throw error;
  syncRealtimeAuth(data.session);
  return data.session;
}

export async function ensureAnonymousSession(): Promise<Session> {
  if (pendingSessionPromise) {
    return pendingSessionPromise;
  }

  pendingSessionPromise = (async () => {
    const client = getSupabaseClient();

    const { data: existing, error: getError } = await client.auth.getSession();
    if (getError) throw getError;
    if (existing.session) {
      syncRealtimeAuth(existing.session);
      return existing.session;
    }

    const { data: anonData, error: signInError } = await client.auth.signInAnonymously();
    if (signInError) throw signInError;
    if (!anonData.session) {
      throw new Error('Could not establish an anonymous player session.');
    }

    syncRealtimeAuth(anonData.session);
    return anonData.session;
  })().finally(() => {
    pendingSessionPromise = null;
  });

  return pendingSessionPromise;
}

export function subscribeToAuthChanges(
  callback: (session: Session | null) => void
): () => void {
  if (!isSupabaseConfigured) return () => {};
  const client = getSupabaseClient();
  const { data } = client.auth.onAuthStateChange((_event, session) => {
    syncRealtimeAuth(session);
    callback(session);
  });
  return () => data.subscription.unsubscribe();
}
