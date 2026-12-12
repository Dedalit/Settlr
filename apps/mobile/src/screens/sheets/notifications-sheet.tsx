import { useNavigation, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { Icon, type MaterialSymbolName, type SFSymbolName } from '@/components/icon';
import { FormScreen } from '@/components/screen';
import { Text } from '@/components/text';
import { recordAsked, recordSystemAsked } from '@/features/notifications/ask-history';
import { requestPermission } from '@/features/notifications/permission';
import { spacing, useTheme } from '@/theme';

const REASONS: readonly { text: string; ios: SFSymbolName; android: MaterialSymbolName }[] = [
  { text: 'Someone adds an expense you share', ios: 'eurosign.circle', android: 'receipt_long' },
  { text: 'Someone sends or accepts a friend request', ios: 'person.badge.plus', android: 'person_add' },
  { text: 'Someone invites you to a group or joins yours', ios: 'person.3', android: 'groups' },
];

/** Explains what notifications are for, before the system asks its own question. */
export function NotificationsSheet() {
  const router = useRouter();
  const navigation = useNavigation();
  const { colors } = useTheme();
  const [asking, setAsking] = useState(false);

  useEffect(() => {
    void recordAsked();
  }, []);

  async function turnOn() {
    if (asking) return;
    setAsking(true);
    await recordSystemAsked();
    await requestPermission();
    if (navigation.isFocused()) router.back();
    else setAsking(false);
  }

  return (
    <FormScreen plain testID="notifications-sheet">
      <View style={styles.heading}>
        <Icon ios="bell.badge" android="notifications_active" size={40} color={colors.tint} />
        <Text variant="title2" align="center" accessibilityRole="header">
          Turn on notifications?
        </Text>
      </View>
      <View style={styles.reasons}>
        <Text>Settlr can tell you when:</Text>
        {REASONS.map((reason) => (
          <View key={reason.text} style={styles.reason} accessible accessibilityLabel={reason.text}>
            <Icon ios={reason.ios} android={reason.android} size={22} color={colors.tint} />
            <Text style={styles.reasonText}>{reason.text}</Text>
          </View>
        ))}
        <Text variant="footnote" tone="secondary">
          Amounts are never shown on your lock screen.
        </Text>
      </View>
      <View style={styles.actions}>
        <Button title="Turn on notifications" onPress={turnOn} loading={asking} block testID="notifications-turn-on" />
        <Button
          title="Not now"
          variant="plain"
          onPress={() => router.back()}
          disabled={asking}
          testID="notifications-not-now"
        />
      </View>
    </FormScreen>
  );
}

const styles = StyleSheet.create({
  heading: { alignItems: 'center', gap: spacing.md, paddingTop: spacing.lg },
  reasons: { gap: spacing.md },
  reason: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  reasonText: { flex: 1 },
  actions: { gap: spacing.xs },
});
