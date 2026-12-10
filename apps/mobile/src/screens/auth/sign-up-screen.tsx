import { useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { FormScreen } from '@/components/screen';
import { Text } from '@/components/text';
import { TextField, type TextInputRef } from '@/components/text-field';
import { authErrorMessage } from '@/features/auth/auth-errors';
import { useAuth } from '@/features/auth/auth-provider';
import { MIN_PASSWORD_LENGTH, isEmail, newPasswordProblem } from '@/features/auth/validation';
import { spacing } from '@/theme';

type FieldErrors = Partial<Record<'fullName' | 'email' | 'password', string>>;

export function SignUpScreen() {
  const auth = useAuth();
  const router = useRouter();
  const emailRef = useRef<TextInputRef>(null);
  const passwordRef = useRef<TextInputRef>(null);
  const usernameRef = useRef<TextInputRef>(null);

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [username, setUsername] = useState('');
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function submit() {
    if (submitting) return;
    const errors: FieldErrors = {};
    if (!fullName.trim()) errors.fullName = 'Enter your name.';
    if (!isEmail(email)) errors.email = 'Enter a valid email address.';
    const passwordError = newPasswordProblem(password);
    if (passwordError) errors.password = passwordError;
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) return;

    setSubmitting(true);
    setError(null);
    try {
      const needsCode = await auth.signUp({ fullName, email, password, username });
      if (needsCode) router.push({ pathname: '/verify-email', params: { email: email.trim() } });
      // Otherwise the account is already active and the app opens.
    } catch (cause) {
      setError(authErrorMessage(cause));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <FormScreen title="Create account" testID="sign-up-screen">
      <View style={styles.fields}>
        <TextField
          label="Full name"
          value={fullName}
          onChangeText={setFullName}
          error={fieldErrors.fullName}
          textContentType="name"
          autoComplete="name"
          autoCapitalize="words"
          returnKeyType="next"
          submitBehavior="submit"
          onSubmitEditing={() => emailRef.current?.focus()}
        />
        <TextField
          ref={emailRef}
          label="Email"
          value={email}
          onChangeText={setEmail}
          error={fieldErrors.email}
          placeholder="you@example.com"
          keyboardType="email-address"
          textContentType="username"
          autoComplete="email"
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="next"
          submitBehavior="submit"
          onSubmitEditing={() => passwordRef.current?.focus()}
        />
        <TextField
          ref={passwordRef}
          label="Password"
          value={password}
          onChangeText={setPassword}
          error={fieldErrors.password}
          hint={`At least ${MIN_PASSWORD_LENGTH} characters.`}
          secureTextEntry
          revealable
          textContentType="newPassword"
          passwordRules={`minlength: ${MIN_PASSWORD_LENGTH};`}
          autoComplete="new-password"
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="next"
          submitBehavior="submit"
          onSubmitEditing={() => usernameRef.current?.focus()}
        />
        <TextField
          ref={usernameRef}
          label="Username (optional)"
          value={username}
          onChangeText={setUsername}
          hint="Friends can find you by it."
          textContentType="nickname"
          autoComplete="off"
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="go"
          onSubmitEditing={submit}
        />
      </View>

      {error ? (
        <Text tone="danger" accessibilityRole="alert" accessibilityLiveRegion="polite">
          {error}
        </Text>
      ) : null}

      <Button title="Create account" onPress={submit} loading={submitting} block />
      <Text variant="footnote" tone="secondary" align="center">
        {"We'll email you a 6-digit code to confirm your address."}
      </Text>
    </FormScreen>
  );
}

const styles = StyleSheet.create({
  fields: { gap: spacing.lg },
});
