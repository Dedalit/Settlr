import { useRef, useState } from 'react';
import { Alert } from 'react-native';

import { Button } from '@/components/button';
import { FormScreen } from '@/components/screen';
import { Text } from '@/components/text';
import { TextField, type TextInputRef } from '@/components/text-field';
import { PasswordCheckError, changePassword } from '@/features/account/password';
import { MIN_PASSWORD_LENGTH } from '@/features/auth/validation';
import { useIsOnline } from '@/features/query/query-client';

import { PageHeader } from './page-header';

export function ChangePasswordPage({ email, onBack }: { email: string; onBack: () => void }) {
  const online = useIsOnline();
  const newRef = useRef<TextInputRef>(null);
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [error, setError] = useState<PasswordCheckError | null>(null);
  const [saving, setSaving] = useState(false);

  async function save() {
    if (saving || !online) return;
    setSaving(true);
    setError(null);
    try {
      await changePassword(email, current, next);
      Alert.alert('Password changed', 'Use your new password the next time you sign in.');
      onBack();
    } catch (cause) {
      setError(
        cause instanceof PasswordCheckError ? cause : new PasswordCheckError('form', 'Something went wrong. Try again.'),
      );
      setSaving(false);
    }
  }

  return (
    <FormScreen plain testID="account-password-page">
      <PageHeader title="Change password" onBack={onBack} />
      <Text tone="secondary">Enter your current password, then choose a new one.</Text>
      <TextField
        label="Current password"
        value={current}
        onChangeText={setCurrent}
        error={error?.field === 'current' ? error.message : null}
        secureTextEntry
        revealable
        textContentType="password"
        autoComplete="current-password"
        autoCapitalize="none"
        autoCorrect={false}
        autoFocus
        returnKeyType="next"
        submitBehavior="submit"
        onSubmitEditing={() => newRef.current?.focus()}
        testID="account-current-password"
      />
      <TextField
        ref={newRef}
        label="New password"
        value={next}
        onChangeText={setNext}
        error={error?.field === 'new' ? error.message : null}
        hint={`At least ${MIN_PASSWORD_LENGTH} characters.`}
        secureTextEntry
        revealable
        textContentType="newPassword"
        passwordRules={`minlength: ${MIN_PASSWORD_LENGTH};`}
        autoComplete="new-password"
        autoCapitalize="none"
        autoCorrect={false}
        returnKeyType="done"
        onSubmitEditing={save}
        testID="account-new-password"
      />
      {error?.field === 'form' ? (
        <Text tone="danger" accessibilityRole="alert" accessibilityLiveRegion="polite">
          {error.message}
        </Text>
      ) : null}
      <Button
        title="Change password"
        onPress={save}
        loading={saving}
        disabled={!online}
        accessibilityHint={online ? undefined : "You're offline"}
        block
        testID="account-password-save"
      />
    </FormScreen>
  );
}
