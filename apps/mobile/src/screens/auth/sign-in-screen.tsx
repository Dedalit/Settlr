import { Link, useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { FormScreen } from '@/components/screen';
import { Text } from '@/components/text';
import { TextField, type TextInputRef } from '@/components/text-field';
import { authErrorMessage, isEmailNotConfirmed } from '@/features/auth/auth-errors';
import { useAuth } from '@/features/auth/auth-provider';
import { isEmail } from '@/features/auth/validation';
import { spacing } from '@/theme';

export function SignInScreen() {
  const auth = useAuth();
  const router = useRouter();
  const passwordRef = useRef<TextInputRef>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function submit() {
    if (submitting) return;
    const address = email.trim();
    if (!isEmail(address) || !password) {
      setError('Enter your email address and password.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await auth.signIn(address, password);
      // Signed in: the root navigator switches to the app.
    } catch (cause) {
      if (isEmailNotConfirmed(cause)) {
        await auth.resendSignUpCode(address).catch(() => undefined);
        router.push({ pathname: '/verify-email', params: { email: address } });
      } else {
        setError(authErrorMessage(cause));
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <FormScreen title="Settlr" testID="sign-in-screen">
      <Text tone="secondary">Sign in to split expenses with friends and settle up.</Text>

      <View style={styles.fields}>
        <TextField
          label="Email"
          value={email}
          onChangeText={setEmail}
          placeholder="you@example.com"
          keyboardType="email-address"
          textContentType="username"
          autoComplete="email"
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="next"
          submitBehavior="submit"
          onSubmitEditing={() => passwordRef.current?.focus()}
          testID="sign-in-email"
        />
        <TextField
          ref={passwordRef}
          label="Password"
          value={password}
          onChangeText={setPassword}
          secureTextEntry
          revealable
          textContentType="password"
          autoComplete="current-password"
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="go"
          onSubmitEditing={submit}
          testID="sign-in-password"
        />
      </View>

      {error ? (
        <Text tone="danger" accessibilityRole="alert" accessibilityLiveRegion="polite">
          {error}
        </Text>
      ) : null}

      <View style={styles.actions}>
        <Button title="Sign in" onPress={submit} loading={submitting} block testID="sign-in-submit" />
        <Link href="/forgot-password" asChild>
          <Button title="Forgot password?" variant="plain" />
        </Link>
      </View>

      <View style={styles.footer}>
        <Text tone="secondary" align="center">
          New to Settlr?
        </Text>
        <Link href="/sign-up" asChild>
          <Button title="Create an account" variant="tinted" block />
        </Link>
      </View>
    </FormScreen>
  );
}

const styles = StyleSheet.create({
  fields: { gap: spacing.lg },
  actions: { gap: spacing.sm, alignItems: 'center' },
  footer: { gap: spacing.sm, marginTop: spacing.lg },
});
