import { type ComponentRef, useEffect, useRef } from 'react';
import { AccessibilityInfo, BackHandler, StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { Text } from '@/components/text';
import { spacing } from '@/theme';

/**
 * Title row of a page inside the Account sheet (name, password, delete account). "Cancel" and the
 * Android back button return to the account page instead of closing the sheet. Screen readers
 * move to the title when the page opens.
 */
export function PageHeader({ title, onBack }: { title: string; onBack: () => void }) {
  const titleRef = useRef<ComponentRef<typeof View>>(null);

  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      onBack();
      return true;
    });
    return () => subscription.remove();
  }, [onBack]);

  useEffect(() => {
    if (titleRef.current) AccessibilityInfo.sendAccessibilityEvent(titleRef.current, 'focus');
  }, []);

  return (
    <View style={styles.row}>
      <View ref={titleRef} accessible accessibilityRole="header" accessibilityLabel={title} style={styles.title}>
        <Text variant="title2">{title}</Text>
      </View>
      <Button title="Cancel" variant="plain" onPress={onBack} accessibilityHint="Back to your account" />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: spacing.sm },
  title: { flex: 1, minWidth: 160 },
});
