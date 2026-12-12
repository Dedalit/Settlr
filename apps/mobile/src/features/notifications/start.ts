import AsyncStorage from '@react-native-async-storage/async-storage';
import type { NotificationResponse } from 'expo-notifications';

import { openLink } from '@/features/navigation/pending-link';
import { queryClient } from '@/features/query/query-client';

import { deviceNotifications } from './device';
import { createChannels, logQuietly, notificationsModule } from './native';
import { watchPermission } from './permission';
import { refreshAfterNotification } from './refresh';
import { createTapHandler, notificationType } from './taps';

const LAST_TAP_KEY = 'settlr.notifications.last-tap.v1';

let started = false;

/** Once, when the app starts. Whatever goes wrong in here, the app starts anyway. */
export function startNotifications(): void {
  if (started) return;
  started = true;
  const module = notificationsModule();
  if (!module) return;

  const step = (what: string, run: () => void) => {
    try {
      run();
    } catch (error) {
      logQuietly(`${what} failed`, error);
    }
  };

  step('Showing notifications in the app', () =>
    module.setNotificationHandler({
      handleNotification: async () => ({
        shouldShowBanner: true,
        shouldShowList: true,
        // Android shows no banner without a sound.
        shouldPlaySound: true,
        // The badge is the unread count (useDeviceNotifications).
        shouldSetBadge: false,
      }),
    }),
  );

  step('Listening for taps', () => {
    const handle = createTapHandler({
      loadLast: () => AsyncStorage.getItem(LAST_TAP_KEY),
      saveLast: (id) => AsyncStorage.setItem(LAST_TAP_KEY, id),
      open: (target, type) => {
        openLink(target);
        refreshAfterNotification(queryClient, type);
      },
    });
    const onTap = ({ actionIdentifier, notification }: NotificationResponse) => {
      step('Clearing the tap', () => module.clearLastNotificationResponse());
      void handle({
        id: notification.request.identifier,
        opensApp: actionIdentifier === module.DEFAULT_ACTION_IDENTIFIER,
        data: notification.request.content.data,
      });
    };
    module.addNotificationResponseReceivedListener(onTap);
    // The tap that started the app came before anything could listen.
    const first = module.getLastNotificationResponse();
    if (first) onTap(first);
  });

  step('Listening for notifications', () => {
    module.addNotificationReceivedListener((notification) =>
      refreshAfterNotification(queryClient, notificationType(notification.request.content.data)),
    );
  });

  step('Watching the permission', watchPermission);
  step('Watching the token', deviceNotifications.watch);
  void createChannels();
}
