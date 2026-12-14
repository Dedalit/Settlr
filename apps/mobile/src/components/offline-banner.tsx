import { StyleSheet, View } from 'react-native';

import { useIsOnline } from '@/features/query/query-client';
import { radii, spacing, useTheme } from '@/theme';

import { Icon } from './icon';
import { Text } from './text';

/** Shown at the top of every screen while offline. */
export function OfflineBanner() {
  const online = useIsOnline();
  const { colors } = useTheme();
  if (online) return null;
  return (
    <View
      style={[styles.banner, { backgroundColor: colors.warningFill }]}
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
    >
      <Icon ios="wifi.slash" android="wifi_off" size={18} color={colors.onWarningFill} />
      <Text variant="footnote" style={[styles.text, { color: colors.onWarningFill }]}>
        {"You're offline. You can look at saved data, but changes are off until you reconnect."}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radii.field,
  },
  text: { flex: 1 },
});
