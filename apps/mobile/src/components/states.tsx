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

/** The parts of a TanStack Query result the fallbacks need. */
export interface QueryStatusLike {
  data: unknown;
  error: unknown;
  status: 'pending' | 'error' | 'success';
  fetchStatus: 'fetching' | 'paused' | 'idle';
  isFetching: boolean;
  refetch: () => unknown;
}

export interface QueryFallbackProps {
  query: QueryStatusLike;
  loadingLabel?: string;
  /** What can't be shown while offline, e.g. "your groups". */
  subject: string;
}

/**
 * What to show while a query has no data: loading, offline (the request waits for the
 * connection) or an error with a retry button. Renders nothing once there is data.
 */
export function QueryFallback({ query, loadingLabel, subject }: QueryFallbackProps) {
  if (query.data !== undefined) return null;
  if (query.status === 'pending' && query.fetchStatus === 'paused') {
    return (
      <EmptyState
        icon={{ ios: 'wifi.slash', android: 'wifi_off' }}
        title="You're offline"
        message={`Connect to the internet to see ${subject}.`}
      />
    );
  }
  if (query.status === 'pending') return <LoadingState label={loadingLabel} />;
  return <ErrorState error={query.error} onRetry={() => void query.refetch()} retrying={query.isFetching} />;
}

/** A short note when a refresh failed but older data is still on screen. */
export function StaleDataNotice({ query }: { query: QueryStatusLike }) {
  if (query.data === undefined || query.status !== 'error' || query.fetchStatus === 'paused') return null;
  return (
    <Text variant="footnote" tone="secondary" align="center" accessibilityRole="alert">
      {`Couldn't refresh: ${errorMessage(query.error)} Showing what was loaded before.`}
    </Text>
  );
}
