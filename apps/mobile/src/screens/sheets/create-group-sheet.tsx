import type { GroupType } from '@settlr/api-types';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { FormScreen } from '@/components/screen';
import { SegmentedControl } from '@/components/segmented-control';
import { SheetHeader } from '@/components/sheet-header';
import { Text } from '@/components/text';
import { TextField } from '@/components/text-field';
import { errorMessage } from '@/features/api/errors';
import { useCreateGroup } from '@/features/groups/hooks';
import { GROUP_TYPES } from '@/features/groups/model';
import { useIsOnline } from '@/features/query/query-client';
import { spacing } from '@/theme';

export const GROUP_NAME_MAX_LENGTH = 60;

export function CreateGroupSheet() {
  const router = useRouter();
  const online = useIsOnline();
  const create = useCreateGroup();
  const [name, setName] = useState('');
  const [type, setType] = useState<GroupType>('trip');
  const [showErrors, setShowErrors] = useState(false);
  const nameError = showErrors && !name.trim() ? 'Give the group a name.' : null;

  function submit() {
    if (create.isPending || !online) return;
    setShowErrors(true);
    if (!name.trim()) return;
    create.mutate(
      { name: name.trim(), type },
      {
        onSuccess: ({ group }) => {
          // Close the sheet, then open the new group in the tab the sheet was opened from.
          router.back();
          router.push({ pathname: '/groups/[id]', params: { id: String(group.id) } });
        },
      },
    );
  }

  return (
    <FormScreen plain testID="create-group-sheet">
      <SheetHeader title="New group" closeTitle="Cancel" />
      <TextField
        label="Name"
        value={name}
        onChangeText={setName}
        placeholder="e.g. Trip to Lisbon"
        maxLength={GROUP_NAME_MAX_LENGTH}
        autoCapitalize="sentences"
        returnKeyType="done"
        onSubmitEditing={submit}
        error={nameError}
        testID="create-group-name"
      />
      <View style={styles.type}>
        <Text variant="subheadline" tone="secondary" importantForAccessibility="no" accessibilityElementsHidden>
          Type
        </Text>
        <SegmentedControl
          segments={GROUP_TYPES.map((option) => option.label)}
          selectedIndex={Math.max(0, GROUP_TYPES.findIndex((option) => option.value === type))}
          onChange={(index) => setType(GROUP_TYPES[index]?.value ?? 'other')}
          accessibilityLabel="Group type"
          testID="create-group-type"
        />
      </View>
      {create.error ? (
        <Text tone="danger" accessibilityRole="alert" accessibilityLiveRegion="polite">
          {errorMessage(create.error)}
        </Text>
      ) : null}
      <Button
        title="Create group"
        onPress={submit}
        loading={create.isPending}
        disabled={!online}
        accessibilityHint={online ? undefined : "You're offline"}
        block
        testID="create-group-submit"
      />
    </FormScreen>
  );
}

const styles = StyleSheet.create({
  type: { gap: spacing.sm },
});
