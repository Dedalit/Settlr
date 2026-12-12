import { useState } from 'react';
import { AccessibilityInfo, Alert, StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { Card } from '@/components/card';
import { Icon } from '@/components/icon';
import { FormScreen } from '@/components/screen';
import { Text } from '@/components/text';
import { TextField } from '@/components/text-field';
import { deleteAccount, useOpenBalances } from '@/features/account/hooks';
import { PasswordCheckError, confirmPassword } from '@/features/account/password';
import { errorMessage, isApiError } from '@/features/api/errors';
import { useAuth } from '@/features/auth/auth-provider';
import { useMoney } from '@/features/money';
import { useIsOnline } from '@/features/query/query-client';
import { withdrawReceiptConsent } from '@/features/receipts/consent';
import { radii, spacing, useTheme } from '@/theme';

import { PageHeader } from './page-header';

const CONSEQUENCES = [
  "Your name, username and profile photo are removed, and you're signed out everywhere.",
  'Your friends, group invites, notifications and devices are deleted.',
  'Expenses, payments and settlements you share stay in your groups as “Deleted user”, so other people’s balances stay correct.',
];

/**
 * Deleting the account: what happens, a warning about open balances, then the password. The
 * password signs you in again on the device, because the API only deletes an account whose
 * sign-in is less than 10 minutes old.
 */
export function DeleteAccountPage({ email, onBack }: { email: string; onBack: () => void }) {
  const online = useIsOnline();
  const { session, signOut } = useAuth();
  const { colors } = useTheme();
  const { format } = useMoney();
  const balances = useOpenBalances();
  const [password, setPassword] = useState('');
  const [error, setError] = useState<PasswordCheckError | null>(null);
  const [deleting, setDeleting] = useState(false);

  const open = balances.data;
  const openParts = [
    open && open.youOwe > 0 ? `you owe ${format(open.youOwe)}` : null,
    open && open.owedToYou > 0 ? `you're owed ${format(open.owedToYou)}` : null,
  ].filter((part): part is string => part !== null);

  async function remove() {
    if (deleting || !online) return;
    if (!password) {
      setError(new PasswordCheckError('current', 'Enter your password.'));
      return;
    }
    setDeleting(true);
    setError(null);
    try {
      await confirmPassword(email, password);
      await deleteAccount();
    } catch (cause) {
      if (cause instanceof PasswordCheckError) setError(cause);
      else if (isApiError(cause) && cause.code === 'reauthentication_required') {
        setError(new PasswordCheckError('form', "Couldn't confirm it's you. Enter your password and try again."));
      } else setError(new PasswordCheckError('form', errorMessage(cause)));
      setDeleting(false);
      return;
    }
    // Kept per account on this device, so nothing else clears it.
    if (session) await withdrawReceiptConsent(session.user.id).catch(() => undefined);
    // The account is gone: clean up exactly like signing out (session, keys, cached data).
    AccessibilityInfo.announceForAccessibility('Your account has been deleted');
    Alert.alert('Account deleted', 'Your Settlr account has been deleted.');
    await signOut();
  }

  return (
    <FormScreen testID="account-delete-page">
      <PageHeader title="Delete account" onBack={onBack} />
      <Card>
        <Text variant="headline">What happens</Text>
        {CONSEQUENCES.map((line) => (
          <View key={line} style={styles.bullet}>
            <Text importantForAccessibility="no" accessibilityElementsHidden>
              •
            </Text>
            <Text style={styles.bulletText}>{line}</Text>
          </View>
        ))}
        <Text variant="headline" tone="danger">
          This can&apos;t be undone.
        </Text>
      </Card>

      {openParts.length > 0 ? (
        <View
          style={[styles.warning, { backgroundColor: colors.warningFill }]}
          accessible
          accessibilityRole="alert"
          testID="account-delete-balances"
        >
          <Icon ios="exclamationmark.triangle.fill" android="warning" size={20} color={colors.onWarningFill} />
          <Text style={[styles.warningText, { color: colors.onWarningFill }]}>
            {`You still have open balances: ${openParts.join(' and ')}. They stay with the other people after you leave. Settle up first if you can.`}
          </Text>
        </View>
      ) : null}

      <TextField
        label="Enter your password to confirm"
        value={password}
        onChangeText={setPassword}
        error={error?.field === 'current' ? error.message : null}
        secureTextEntry
        revealable
        textContentType="password"
        autoComplete="current-password"
        autoCapitalize="none"
        autoCorrect={false}
        returnKeyType="done"
        onSubmitEditing={remove}
        editable={!deleting}
        testID="account-delete-password"
      />
      {error && error.field !== 'current' ? (
        <Text tone="danger" accessibilityRole="alert" accessibilityLiveRegion="polite" testID="account-delete-error">
          {error.message}
        </Text>
      ) : null}
      <Button
        title="Delete my account"
        variant="destructive"
        onPress={remove}
        loading={deleting}
        disabled={!online}
        accessibilityHint={online ? 'Deletes your account for good' : "You're offline"}
        block
        testID="account-delete-submit"
      />
      <Button title="Keep my account" variant="plain" onPress={onBack} />
    </FormScreen>
  );
}

const styles = StyleSheet.create({
  bullet: { flexDirection: 'row', gap: spacing.sm },
  bulletText: { flex: 1 },
  warning: { flexDirection: 'row', gap: spacing.sm, padding: spacing.md, borderRadius: radii.field, alignItems: 'flex-start' },
  warningText: { flex: 1 },
});
