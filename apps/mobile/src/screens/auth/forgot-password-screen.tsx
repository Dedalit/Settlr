import { useRouter } from 'expo-router';
import { useState } from 'react';

import { Button } from '@/components/button';
import { FormScreen } from '@/components/screen';
import { Text } from '@/components/text';
import { TextField } from '@/components/text-field';
import { authErrorMessage } from '@/features/auth/auth-errors';
import { useAuth } from '@/features/auth/auth-provider';
import { isEmail } from '@/features/auth/validation';

export function ForgotPasswordScreen({ initialEmail = '' }: { initialEmail?: string }) {
  const auth = useAuth();
  const router = useRouter();
  const [email, setEmail] = useState(initialEmail);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function submit() {
    if (submitting) return;
    const address = email.trim();
    if (!isEmail(address)) {
      setError('Enter a valid email address.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await auth.requestPasswordReset(address);
      router.push({ pathname: '/reset-code', params: { email: address } });
    } catch (cause) {
      setError(authErrorMessage(cause));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <FormScreen title="Reset password" testID="forgot-password-screen">
      <Text tone="secondary">
        {"Enter the email you signed up with. We'll send you a 6-digit code to choose a new password."}
      </Text>
      <TextField
        label="Email"
        value={email}
        onChangeText={setEmail}
        error={error}
        placeholder="you@example.com"
        keyboardType="email-address"
        textContentType="username"
        autoComplete="email"
        autoCapitalize="none"
        autoCorrect={false}
        autoFocus
        returnKeyType="send"
        onSubmitEditing={submit}
      />
      <Button title="Send code" onPress={submit} loading={submitting} block />
    </FormScreen>
  );
}
