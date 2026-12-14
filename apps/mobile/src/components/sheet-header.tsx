import { useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { spacing } from '@/theme';

import { Button } from './button';
import { Text } from './text';

/**
 * Title row for form sheets. Rendered inside the sheet (Android sheets have no native header),
 * so sheets look the same on both platforms.
 */
export function SheetHeader({ title, closeTitle = 'Close' }: { title: string; closeTitle?: string }) {
  const router = useRouter();
  return (
    <View style={styles.row}>
      <Text variant="title2" accessibilityRole="header" style={styles.title}>
        {title}
      </Text>
      <Button title={closeTitle} variant="plain" onPress={() => router.back()} />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: spacing.sm },
  title: { flex: 1, minWidth: 160 },
});
