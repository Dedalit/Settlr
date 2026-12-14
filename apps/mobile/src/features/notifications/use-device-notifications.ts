import { useEffect } from 'react';
import { AppState } from 'react-native';

import { useNotifications } from '@/features/activity/hooks';
import { useAuth } from '@/features/auth/auth-provider';

import { deviceNotifications } from './device';
import { clearDelivered, setBadge } from './native';
import { useNotificationPermission } from './permission';
import { useAskForNotifications } from './use-ask-for-notifications';

/** While signed in (used in the tabs' layout): push notifications on this device and the icon's badge. */
export function useDeviceNotifications(): void {
  const { session } = useAuth();
  const userId = session?.user.id;
  const permission = useNotificationPermission();
  // Undefined until loaded, so the badge isn't cleared for a moment at every start.
  const unread = useNotifications().data?.unread;

  useEffect(() => {
    if (userId) void deviceNotifications.signedIn(userId);
  }, [userId]);

  useEffect(() => {
    if (unread !== undefined && permission === 'on') void setBadge(Math.max(0, unread));
  }, [unread, permission]);

  useAskForNotifications();
}

/** While you look at your activity, the same notifications needn't wait in the notification list. */
export function useClearDeliveredWhileViewing(viewing: boolean): void {
  useEffect(() => {
    if (!viewing) return;
    void clearDelivered();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void clearDelivered();
    });
    return () => subscription.remove();
  }, [viewing]);
}
