import { useEffect } from 'react';
import { AppState } from 'react-native';

import { useAuth } from '@/features/auth/auth-provider';

import { balanceWidget } from './balance-widget';

/**
 * Keeps the home screen widget showing the signed-in person's balances: when the app starts, opens
 * and closes, and when someone signs in or out. (Changes to balances refresh it through
 * `invalidateBalances`.)
 */
export function useBalanceWidget(): void {
  const { status, session, recoveryPending } = useAuth();
  // Signed in with a reset code, the app stays closed until there is a new password: so does the widget.
  const person = status === 'loading' ? undefined : recoveryPending ? null : (session?.user.id ?? null);

  useEffect(() => {
    if (person !== undefined) balanceWidget.setPerson(person);
  }, [person]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active' || state === 'background') void balanceWidget.refreshIfOld();
    });
    return () => subscription.remove();
  }, []);
}
