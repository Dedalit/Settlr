import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { FormScreen } from '@/components/screen';
import { Text } from '@/components/text';
import { TextField } from '@/components/text-field';
import { authErrorMessage } from '@/features/auth/auth-errors';
import { useAuth } from '@/features/auth/auth-provider';
import { CODE_LENGTH, cleanCode } from '@/features/auth/validation';
import { spacing } from '@/theme';

const RESEND_SECONDS = 60;

export interface VerifyCodeScreenProps {
  email: string;
  /** signup: confirm a new account. recovery: reset a forgotten password. */
  purpose: 'signup' | 'recovery';
}

/** Enter the 6-digit code from the email. */
export function VerifyCodeScreen({ email, purpose }: VerifyCodeScreenProps) {
  const auth = useAuth();
  const router = useRouter();
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [resending, setResending] = useState(false);
  const [cooldown, setCooldown] = useState(RESEND_SECONDS);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setTimeout(() => setCooldown((seconds) => seconds - 1), 1000);
    return () => clearTimeout(timer);
  }, [cooldown]);

  async function submit(value = code) {
    if (submitting) return;
    if (value.length !== CODE_LENGTH) {
      setError(`Enter the ${CODE_LENGTH}-digit code from the email.`);
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      if (purpose === 'signup') await auth.verifySignUpCode(email, value);
      else await auth.verifyRecoveryCode(email, value);
      // Success: the root navigator moves on (to the app, or to choosing a new password).
    } catch (cause) {
      setError(authErrorMessage(cause));
    } finally {
      setSubmitting(false);
    }
  }

  async function resend() {
    setResending(true);
    setError(null);
    setNotice(null);
    try {
      if (purpose === 'signup') await auth.resendSignUpCode(email);
      else await auth.requestPasswordReset(email);
      setNotice('We sent you a new code.');
      setCooldown(RESEND_SECONDS);
    } catch (cause) {
      setError(authErrorMessage(cause));
    } finally {
      setResending(false);
    }
  }

  return (
    <FormScreen title={purpose === 'signup' ? 'Confirm email' : 'Enter code'} testID="verify-code-screen">
      <Text>
        {'We sent a 6-digit code to '}
        <Text variant="headline">{email || 'your email'}</Text>
        {purpose === 'signup' ? '. Enter it to confirm your account.' : '. Enter it to choose a new password.'}
      </Text>

      <TextField
        label="Code"
        value={code}
        onChangeText={(text) => {
          const next = cleanCode(text);
          setCode(next);
          if (next.length === CODE_LENGTH) void submit(next);
        }}
        error={error}
        placeholder="123456"
        keyboardType="number-pad"
        textContentType="oneTimeCode"
        autoComplete="one-time-code"
        maxLength={CODE_LENGTH + 2}
        autoFocus
        returnKeyType="done"
        onSubmitEditing={() => submit()}
        testID="verify-code-input"
      />

      {notice ? (
        <Text tone="secondary" accessibilityLiveRegion="polite">
          {notice}
        </Text>
      ) : null}

      <View style={styles.actions}>
        <Button title={purpose === 'signup' ? 'Confirm' : 'Continue'} onPress={() => submit()} loading={submitting} block />
        <Button
          title={cooldown > 0 ? `Send a new code in ${cooldown}s` : 'Send a new code'}
          variant="plain"
          onPress={resend}
          loading={resending}
          disabled={cooldown > 0}
        />
        <Button title="Use a different email" variant="plain" onPress={() => router.back()} />
      </View>

      <Text variant="footnote" tone="secondary">
        {purpose === 'signup'
          ? "No email? Check your spam folder. If you already have an account with this address, go back and sign in."
          : 'No email? Check your spam folder and that the address is the one you signed up with.'}
      </Text>
    </FormScreen>
  );
}

const styles = StyleSheet.create({
  actions: { gap: spacing.sm, alignItems: 'center' },
});
