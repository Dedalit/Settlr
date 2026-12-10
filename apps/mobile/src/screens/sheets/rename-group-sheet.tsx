import { useRouter } from 'expo-router';
import { useState } from 'react';

import { Button } from '@/components/button';
import { FormScreen } from '@/components/screen';
import { SheetHeader } from '@/components/sheet-header';
import { EmptyState } from '@/components/states';
import { Text } from '@/components/text';
import { TextField } from '@/components/text-field';
import { errorMessage } from '@/features/api/errors';
import { useRenameGroup } from '@/features/groups/hooks';
import { useIsOnline } from '@/features/query/query-client';

import { GROUP_NAME_MAX_LENGTH } from './create-group-sheet';

export function RenameGroupSheet({ groupId, currentName }: { groupId: number | null; currentName: string }) {
  return (
    <FormScreen plain testID="rename-group-sheet">
      <SheetHeader title="Rename group" closeTitle="Cancel" />
      {groupId === null ? (
        <EmptyState title="Group not found" message="This link doesn't point to a group." />
      ) : (
        <RenameForm groupId={groupId} currentName={currentName} />
      )}
    </FormScreen>
  );
}

function RenameForm({ groupId, currentName }: { groupId: number; currentName: string }) {
  const router = useRouter();
  const online = useIsOnline();
  const rename = useRenameGroup(groupId);
  const [name, setName] = useState(currentName);
  const [showErrors, setShowErrors] = useState(false);
  const trimmed = name.trim();
  const nameError = showErrors && !trimmed ? 'Give the group a name.' : null;

  function submit() {
    if (rename.isPending || !online) return;
    setShowErrors(true);
    if (!trimmed) return;
    if (trimmed === currentName.trim()) {
      router.back();
      return;
    }
    rename.mutate(trimmed, { onSuccess: () => router.back() });
  }

  return (
    <>
      <TextField
        label="Name"
        value={name}
        onChangeText={setName}
        maxLength={GROUP_NAME_MAX_LENGTH}
        autoCapitalize="sentences"
        autoFocus
        selectTextOnFocus
        returnKeyType="done"
        onSubmitEditing={submit}
        error={nameError}
        hint="Everyone in the group sees the new name."
        testID="rename-group-name"
      />
      {rename.error ? (
        <Text tone="danger" accessibilityRole="alert" accessibilityLiveRegion="polite">
          {errorMessage(rename.error)}
        </Text>
      ) : null}
      <Button
        title="Save"
        onPress={submit}
        loading={rename.isPending}
        disabled={!online}
        accessibilityHint={online ? undefined : "You're offline"}
        block
        testID="rename-group-submit"
      />
    </>
  );
}
