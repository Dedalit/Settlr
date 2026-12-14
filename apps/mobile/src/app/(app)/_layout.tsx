import { NativeTabs } from 'expo-router/native-tabs';

import { useUnreadCount } from '@/features/activity/hooks';
import { useOpenLinks } from '@/features/navigation/use-open-links';
import { useDeviceNotifications } from '@/features/notifications/use-device-notifications';
import { useTheme } from '@/theme';

// The four tabs. On iPad the tab bar can become a sidebar (sidebarAdaptable).
// Each tab is a native stack; see (home,groups,friends,activity)/_layout.tsx.
export default function AppTabsLayout() {
  const { colors } = useTheme();
  // Unread notifications; cleared when the Activity tab is viewed.
  const unread = useUnreadCount();
  useDeviceNotifications();
  useOpenLinks();
  return (
    <NativeTabs tintColor={colors.tint} sidebarAdaptable>
      <NativeTabs.Trigger name="(home)">
        <NativeTabs.Trigger.Label>Home</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf={{ default: 'house', selected: 'house.fill' }} md="home" />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="(groups)">
        <NativeTabs.Trigger.Label>Groups</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf={{ default: 'person.3', selected: 'person.3.fill' }} md="groups" />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="(friends)">
        <NativeTabs.Trigger.Label>Friends</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf={{ default: 'person.2', selected: 'person.2.fill' }} md="group" />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="(activity)">
        <NativeTabs.Trigger.Label>Activity</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf={{ default: 'bell', selected: 'bell.fill' }} md="notifications" />
        {/* Without a value the badge is hidden (`hidden` is ignored when there's a value). */}
        <NativeTabs.Trigger.Badge hidden={unread === 0}>
          {unread === 0 ? undefined : unread > 99 ? '99+' : String(unread)}
        </NativeTabs.Trigger.Badge>
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}
