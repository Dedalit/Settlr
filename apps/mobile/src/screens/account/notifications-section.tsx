import { useRouter } from 'expo-router';
import { Linking } from 'react-native';

import { ListRow, Section } from '@/components/section';
import type { PermissionState } from '@/features/notifications/ask-policy';
import { useNotificationPermission } from '@/features/notifications/permission';

const FOOTERS: Record<PermissionState, string | undefined> = {
  unknown: undefined,
  askable: 'Get told about new expenses, friend requests and invites.',
  on: 'For new expenses, friend requests and invites. You can turn them off in the settings.',
  blocked: 'Notifications are off for Settlr. You can turn them on in the settings.',
};

/** Whether notifications are on, and the way to change that. */
export function NotificationsSection() {
  const router = useRouter();
  const permission = useNotificationPermission();

  function open() {
    if (permission === 'askable') router.push('/turn-on-notifications');
    else void Linking.openSettings().catch(() => undefined);
  }

  return (
    <Section footer={FOOTERS[permission]}>
      <ListRow
        title="Notifications"
        value={permission === 'unknown' ? '…' : permission === 'on' ? 'On' : 'Off'}
        onPress={open}
        disabled={permission === 'unknown'}
        accessibilityHint={
          permission === 'askable' ? "Shows what you'd be told about" : "Opens Settlr's page in the settings"
        }
        testID="account-notifications"
      />
    </Section>
  );
}
