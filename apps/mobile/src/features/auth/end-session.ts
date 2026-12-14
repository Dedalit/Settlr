import type { SupabaseClient } from '@supabase/supabase-js';

type Auth = Pick<SupabaseClient['auth'], 'onAuthStateChange' | 'signOut'>;

/**
 * Signs out this device only, not the person's other devices or the web. Done as soon as the
 * session is gone from the device. Supabase tells the server after that, which can take a minute on
 * a bad connection: someone may have signed in again by then, so nothing should wait for it.
 */
export function endLocalSession(auth: Auth): Promise<void> {
  return new Promise((resolve) => {
    const { data } = auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_OUT') finish();
    });
    function finish() {
      data.subscription.unsubscribe();
      resolve();
    }
    auth.signOut({ scope: 'local' }).then(finish, finish);
  });
}
