import type { ReactNode } from 'react';
import { RefreshControl, ScrollView, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';

import { maxContentWidth, spacing, useTheme } from '@/theme';

import { OfflineBanner } from './offline-banner';

export interface ScreenProps {
  children: ReactNode;
  /** Pull to refresh. */
  refreshing?: boolean;
  onRefresh?: () => void;
  /** Plain background instead of the grouped (list) background. */
  plain?: boolean;
  contentStyle?: StyleProp<ViewStyle>;
  testID?: string;
}

/**
 * Scrolling screen container. Must be the screen's first child so the native header can
 * collapse its large title and insets adjust automatically. Content is centred and limited in
 * width on iPad and other wide windows.
 */
export function Screen({ children, refreshing = false, onRefresh, plain, contentStyle, testID }: ScreenProps) {
  const { colors } = useTheme();
  return (
    <ScrollView
      testID={testID}
      style={{ backgroundColor: plain ? colors.background : colors.groupedBackground }}
      contentInsetAdjustmentBehavior="automatic"
      keyboardDismissMode="interactive"
      keyboardShouldPersistTaps="handled"
      refreshControl={onRefresh ? <RefreshControl refreshing={refreshing} onRefresh={onRefresh} /> : undefined}
    >
      <View style={[styles.content, contentStyle]}>
        <OfflineBanner />
        {children}
      </View>
    </ScrollView>
  );
}

/** Screen container for forms: keeps the focused field above the keyboard. */
export function FormScreen({ children, plain, contentStyle, testID }: Omit<ScreenProps, 'refreshing' | 'onRefresh'>) {
  const { colors } = useTheme();
  return (
    <KeyboardAwareScrollView
      testID={testID}
      style={{ backgroundColor: plain ? colors.background : colors.groupedBackground }}
      contentInsetAdjustmentBehavior="automatic"
      keyboardDismissMode="interactive"
      keyboardShouldPersistTaps="handled"
      bottomOffset={spacing.xl}
    >
      <View style={[styles.content, contentStyle]}>
        <OfflineBanner />
        {children}
      </View>
    </KeyboardAwareScrollView>
  );
}

const styles = StyleSheet.create({
  content: {
    width: '100%',
    maxWidth: maxContentWidth,
    alignSelf: 'center',
    padding: spacing.lg,
    gap: spacing.xl,
  },
});
