import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { errorMessage } from '@/features/api/errors';
import { spacing, useTheme } from '@/theme';

import { Button } from './button';
import { Icon, type MaterialSymbolName, type SFSymbolName } from './icon';
import { Text } from './text';

export function LoadingState({ label = 'Loading' }: { label?: string }) {
  const { colors } = useTheme();
  return (
    <View style={styles.container} accessible accessibilityLabel={label} accessibilityRole="progressbar">
      <ActivityIndicator color={colors.secondaryText as string} />
      <Text variant="subheadline" tone="secondary">
        {label}
      </Text>
    </View>
  );
}

export interface EmptyStateProps {
  title: string;
  message?: string;
  icon?: { ios: SFSymbolName; android: MaterialSymbolName };
  actionTitle?: string;
  onAction?: () => void;
}

export function EmptyState({ title, message, icon, actionTitle, onAction }: EmptyStateProps) {
  const { colors } = useTheme();
  return (
    <View style={styles.container}>
      {icon ? <Icon ios={icon.ios} android={icon.android} size={44} color={colors.tertiaryText} /> : null}
      <Text variant="title2" align="center" accessibilityRole="header">
        {title}
      </Text>
      {message ? (
        <Text tone="secondary" align="center">
          {message}
        </Text>
      ) : null}
      {actionTitle && onAction ? <Button title={actionTitle} onPress={onAction} variant="tinted" /> : null}
    </View>
  );
}

export interface ErrorStateProps {
  error: unknown;
  title?: string;
  onRetry?: () => void;
  retrying?: boolean;
}

export function ErrorState({ error, title = "Couldn't load this", onRetry, retrying }: ErrorStateProps) {
  const { colors } = useTheme();
  return (
    <View style={styles.container} accessibilityRole="alert">
      <Icon ios="exclamationmark.triangle" android="error" size={40} color={colors.tertiaryText} />
      <Text variant="title2" align="center" accessibilityRole="header">
        {title}
      </Text>
      <Text tone="secondary" align="center">
        {errorMessage(error)}
      </Text>
      {onRetry ? <Button title="Try again" onPress={onRetry} loading={retrying} variant="tinted" /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.md,
    paddingVertical: spacing.xxl,
    paddingHorizontal: spacing.lg,
  },
});
