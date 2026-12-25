import type { Session } from '@supabase/supabase-js';
import { onlineManager } from '@tanstack/react-query';
import { createContext, use, useEffect, useMemo, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';

import { deviceNotifications } from '@/features/notifications/device';
import { queryClient } from '@/features/query/query-client';
import { balanceWidget } from '@/features/widget/balance-widget';

import { clearEncryptedStorage } from './encrypted-storage';
import { endLocalSession } from './end-session';
import { accessTokens, authFetch, readStoredSession, supabase } from './supabase';
import { watchSession } from './watch-session';

export type AuthStatus = 'loading' | 'signedOut' | 'signedIn';

export interface SignUpInput {
  fullName: string;
  email: string;
  password: string;
  username?: string;
}

interface AuthContextValue {
  status: AuthStatus;
  session: Session | null;
  /** Signed in with a password-reset code; the app stays closed until a new password is set. */
  recoveryPending: boolean;
  signIn(email: string, password: string): Promise<void>;
  /** Returns true when the account still needs its email confirmed with a code. */
  signUp(input: SignUpInput): Promise<boolean>;
  verifySignUpCode(email: string, code: string): Promise<void>;
  resendSignUpCode(email: string): Promise<void>;
  requestPasswordReset(email: string): Promise<void>;
  verifyRecoveryCode(email: string, code: string): Promise<void>;
  setNewPassword(password: string): Promise<void>;
  signOut(): Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [recoveryPending, setRecoveryPending] = useState(false);

  useEffect(
    () =>
      watchSession({
        auth: supabase.auth,
        readStoredSession,
        onSession: setSession,
        onLoaded: () => setLoaded(true),
        onNobody: () => void deviceNotifications.sessionEnded(),
        onSignedOut: () => {
          void deviceNotifications.sessionEnded();
          balanceWidget.setPerson(null);
          queryClient.clear();
          setRecoveryPending(false);
        },
        onToken: () => {
          // Loads again what failed because there was no token. Only that: with a wrong clock on the
          // device every request refreshes the session, and refetching each time would never stop.
          if (!accessTokens.takeMissed()) return;
          void queryClient.invalidateQueries({
            predicate: ({ state }) => state.status === 'error' || state.fetchFailureCount > 0,
          });
          void balanceWidget.refreshIfOld();
        },
      }),
    [],
  );

  // Tokens refresh only while the app is in the foreground. A refresh that couldn't get through is
  // sent again right away when the app or the connection comes back.
  useEffect(() => {
    if (AppState.currentState === 'active') supabase.auth.startAutoRefresh();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        authFetch.retryNow();
        supabase.auth.startAutoRefresh();
      } else supabase.auth.stopAutoRefresh();
    });
    const unsubscribe = onlineManager.subscribe((online) => {
      if (online) authFetch.retryNow();
    });
    return () => {
      subscription.remove();
      unsubscribe();
      supabase.auth.stopAutoRefresh();
    };
  }, []);

  const value = useMemo<AuthContextValue>(() => {
    const signOut = async () => {
      // First, so the balances disappear from the home screen whatever happens next.
      balanceWidget.setPerson(null);
      // While the API still knows who this is: this device stops getting their notifications.
      await deviceNotifications.signOut();
      await queryClient.cancelQueries();
      await authFetch.whileSigningOut(() => endLocalSession(supabase.auth));
      // Clean up even if the server couldn't be reached (offline sign-out).
      await clearEncryptedStorage().catch(() => undefined);
      queryClient.clear();
      setRecoveryPending(false);
      setSession(null);
    };

    return {
      status: !loaded ? 'loading' : session ? 'signedIn' : 'signedOut',
      session,
      recoveryPending,

      async signIn(email, password) {
        const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
        if (error) throw error;
      },

      async signUp({ fullName, email, password, username }) {
        const { data, error } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: {
            data: {
              full_name: fullName.trim(),
              ...(username?.trim() ? { username: username.trim() } : {}),
            },
          },
        });
        if (error) throw error;
        // With email confirmation on there is no session yet: the user enters the emailed code.
        return !data.session;
      },

      async verifySignUpCode(email, code) {
        const { error } = await supabase.auth.verifyOtp({ email: email.trim(), token: code, type: 'signup' });
        if (error) throw error;
      },

      async resendSignUpCode(email) {
        const { error } = await supabase.auth.resend({ type: 'signup', email: email.trim() });
        if (error) throw error;
      },

      async requestPasswordReset(email) {
        const { error } = await supabase.auth.resetPasswordForEmail(email.trim());
        if (error) throw error;
      },

      async verifyRecoveryCode(email, code) {
        // Set first, so the app doesn't open before the new password is chosen.
        setRecoveryPending(true);
        const { error } = await supabase.auth.verifyOtp({ email: email.trim(), token: code, type: 'recovery' });
        if (error) {
          setRecoveryPending(false);
          throw error;
        }
      },

      async setNewPassword(password) {
        const { error } = await supabase.auth.updateUser({ password });
        if (error) throw error;
        setRecoveryPending(false);
      },

      signOut,
    };
  }, [loaded, session, recoveryPending]);

  return <AuthContext value={value}>{children}</AuthContext>;
}

export function useAuth(): AuthContextValue {
  const context = use(AuthContext);
  if (!context) throw new Error('useAuth must be used inside AuthProvider');
  return context;
}
