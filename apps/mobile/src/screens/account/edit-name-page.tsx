import { useState } from 'react';
import { AccessibilityInfo } from 'react-native';

import { Button } from '@/components/button';
import { FormScreen } from '@/components/screen';
import { Text } from '@/components/text';
import { TextField } from '@/components/text-field';
import { NAME_MAX_LENGTH, useUpdateName } from '@/features/account/hooks';
import { errorMessage } from '@/features/api/errors';
import { useIsOnline } from '@/features/query/query-client';

import { PageHeader } from './page-header';

export function EditNamePage({ currentName, onBack }: { currentName: string; onBack: () => void }) {
  const online = useIsOnline();
  const update = useUpdateName();
  const [name, setName] = useState(currentName);
  const [showErrors, setShowErrors] = useState(false);
  const trimmed = name.trim();
  const nameError = showErrors && !trimmed ? 'Enter your name.' : null;

  function save() {
    if (update.isPending || !online) return;
    setShowErrors(true);
    if (!trimmed) return;
    if (trimmed === currentName.trim()) {
      onBack();
      return;
    }
    update.mutate(trimmed, {
      onSuccess: () => {
        AccessibilityInfo.announceForAccessibility('Name saved');
        onBack();
      },
    });
  }

  return (
    <FormScreen plain testID="account-name-page">
      <PageHeader title="Name" onBack={onBack} />
      <TextField
        label="Name"
        value={name}
        onChangeText={setName}
        maxLength={NAME_MAX_LENGTH}
        autoCapitalize="words"
        textContentType="name"
        autoComplete="name"
        autoFocus
        selectTextOnFocus
        returnKeyType="done"
        onSubmitEditing={save}
        error={nameError}
        hint="Your friends and the people in your groups see this name."
        testID="account-name-input"
      />
      {update.error ? (
        <Text tone="danger" accessibilityRole="alert" accessibilityLiveRegion="polite">
          {errorMessage(update.error)}
        </Text>
      ) : null}
      <Button
        title="Save"
        onPress={save}
        loading={update.isPending}
        disabled={!online}
        accessibilityHint={online ? undefined : "You're offline"}
        block
        testID="account-name-save"
      />
    </FormScreen>
  );
}
