import type { Session, SupabaseClient } from '@supabase/supabase-js';

/** The splash screen never waits longer than this to know who is signed in. */
export const LOAD_TIMEOUT_MS = 10_000;

export interface WatchSessionOptions {
  auth: Pick<SupabaseClient['auth'], 'getSession' | 'onAuthStateChange'>;
  /** The session on this device, expired or not. */
  readStoredSession: () => Promise<Session | null>;
  onSession: (session: Session | null) => void;
  /** It's known who is signed in (or it takes too long). Can be called more than once. */
  onLoaded: () => void;
  /** Nobody was signed in when the app started. */
  onNobody: () => void;
  /** The person signed out, or Supabase Auth refused their session. */
  onSignedOut: () => void;
  /** There is a new token, or someone signed in. */
  onToken: () => void;
}

/**
 * Follows who is signed in. The app opens with the session stored on this device, also when its
 * token has expired and while offline: supabase-js refreshes it meanwhile, and requests wait for
 * that. Only signing out, or Supabase Auth refusing the session, ends it; a refresh that can't get
 * through doesn't. Returns a function that stops following.
 */
export function watchSession(options: WatchSessionOptions): () => void {
  const { auth, readStoredSession, onSession, onLoaded } = options;
  let active = true;
  // Set once supabase-js has said who is signed in: the stored session is out of date by then.
  let known = false;

  const opened = readStoredSession()
    .catch(() => null)
    .then((stored) => {
      if (!active || known || !stored) return;
      onSession(stored);
      onLoaded();
    });

  auth
    .getSession()
    .then(async ({ data, error }) => {
      await opened;
      // An error only means it couldn't be checked. A refused session is a SIGNED_OUT event.
      if (!active || known || error) return;
      onSession(data.session);
      if (!data.session) options.onNobody();
    })
    .catch(() => undefined)
    .finally(() => {
      if (active) onLoaded();
    });
  // A stored session that can't be read here has to wait for supabase-js, but not forever.
  const timer = setTimeout(onLoaded, LOAD_TIMEOUT_MS);

  // Don't call other supabase.auth methods inside this callback (it can deadlock).
  const { data: listener } = auth.onAuthStateChange((event, session) => {
    // Says "nobody" when it couldn't be checked, so it's no use here; getSession above is.
    if (event === 'INITIAL_SESSION') return;
    known = true;
    onSession(session);
    onLoaded();
    if (event === 'SIGNED_OUT') options.onSignedOut();
    else options.onToken();
  });

  return () => {
    active = false;
    clearTimeout(timer);
    listener.subscription.unsubscribe();
  };
}
