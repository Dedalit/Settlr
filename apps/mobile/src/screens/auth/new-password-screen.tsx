import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { FormScreen } from '@/components/screen';
import { Text } from '@/components/text';
import { TextField } from '@/components/text-field';
import { authErrorMessage } from '@/features/auth/auth-errors';
import { useAuth } from '@/features/auth/auth-provider';
import { MIN_PASSWORD_LENGTH, newPasswordProblem } from '@/features/auth/validation';
import { spacing } from '@/theme';

/** Last step of the password reset: the code was accepted, now choose a new password. */
export function NewPasswordScreen() {
  const auth = useAuth();
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function submit() {
    if (submitting) return;
    const problem = newPasswordProblem(password);
    if (problem) {
      setError(problem);
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await auth.setNewPassword(password);
      // Done: the app opens.
    } catch (cause) {
      setError(authErrorMessage(cause));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <FormScreen title="New password" testID="new-password-screen">
      <Text tone="secondary">Choose a new password for your account.</Text>
      <TextField
        label="New password"
        value={password}
        onChangeText={setPassword}
        error={error}
        hint={`At least ${MIN_PASSWORD_LENGTH} characters.`}
        secureTextEntry
        revealable
        textContentType="newPassword"
        passwordRules={`minlength: ${MIN_PASSWORD_LENGTH};`}
        autoComplete="new-password"
        autoCapitalize="none"
        autoCorrect={false}
        autoFocus
        returnKeyType="done"
        onSubmitEditing={submit}
      />
      <View style={styles.actions}>
        <Button title="Save password" onPress={submit} loading={submitting} block />
        <Button title="Cancel and sign out" variant="plain" onPress={() => void auth.signOut()} />
      </View>
    </FormScreen>
  );
}

const styles = StyleSheet.create({
  actions: { gap: spacing.sm, alignItems: 'center' },
});
