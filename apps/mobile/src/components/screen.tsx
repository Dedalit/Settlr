import { Stack } from 'expo-router';
import type { ReactNode } from 'react';
import { Platform, RefreshControl, ScrollView, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';

import { maxContentWidth, maxFormWidth, spacing, useIsWide, useTheme } from '@/theme';

import { OfflineBanner } from './offline-banner';
import { Text } from './text';

export interface ScreenProps {
  children: ReactNode;
  /** Pull to refresh. */
  refreshing?: boolean;
  onRefresh?: () => void;
  /** Plain background instead of the grouped (list) background. */
  plain?: boolean;
  contentStyle?: StyleProp<ViewStyle>;
  /**
   * Widest the content gets in wide windows (it is centred): 'list' for lists and dashboards,
   * 'form' for forms. Defaults to 'list' for Screen and 'form' for FormScreen.
   */
  width?: 'list' | 'form';
  /**
   * The screen's large title. On narrow windows the native header shows it; on wide windows it
   * is drawn at the top of the content column instead (and the header's title is hidden), so it
   * lines up with the centred content rather than sitting at the window's edge.
   */
  title?: string;
  testID?: string;
}

/** In wide windows: the title as a heading aligned with the content column. */
function ContentTitle({ title }: { title?: string }) {
  const wide = useIsWide();
  if (!title) return null;
  return (
    <>
      {/* Set both ways so rotating or resizing the window switches correctly. */}
      <Stack.Screen options={{ headerTitle: wide ? '' : title }} />
      {wide ? (
        <Text variant="largeTitle" accessibilityRole="header" style={styles.title}>
          {title}
        </Text>
      ) : null}
    </>
  );
}

export function Screen({
  children,
  refreshing = false,
  onRefresh,
  plain,
  contentStyle,
  width = 'list',
  title,
  testID,
}: ScreenProps) {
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
      <View style={[styles.content, styles.listContent, { maxWidth: width === 'form' ? maxFormWidth : maxContentWidth }, contentStyle]}>
        <ContentTitle title={title} />
        <OfflineBanner />
        {children}
      </View>
    </ScrollView>
  );
}

/** Screen container for forms: keeps the focused field above the keyboard. */
export function FormScreen({
  children,
  plain,
  contentStyle,
  width = 'form',
  title,
  testID,
}: Omit<ScreenProps, 'refreshing' | 'onRefresh'>) {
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
      <View style={[styles.content, { maxWidth: width === 'form' ? maxFormWidth : maxContentWidth }, contentStyle]}>
        <ContentTitle title={title} />
        <OfflineBanner />
        {children}
      </View>
    </KeyboardAwareScrollView>
  );
}

const styles = StyleSheet.create({
  content: {
    width: '100%',
    alignSelf: 'center',
    padding: spacing.lg,
    gap: spacing.xl,
  },
  // Android: room for the floating "+" button over the last row.
  listContent: { paddingBottom: Platform.OS === 'android' ? 96 : spacing.lg },
  title: { marginTop: spacing.sm, marginBottom: -spacing.sm },
});
