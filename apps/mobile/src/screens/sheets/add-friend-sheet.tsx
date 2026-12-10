import { useState } from 'react';
import { AccessibilityInfo, Alert, StyleSheet, View } from 'react-native';

import { Avatar } from '@/components/avatar';
import { Button } from '@/components/button';
import { Icon } from '@/components/icon';
import { FormScreen } from '@/components/screen';
import { Section } from '@/components/section';
import { SheetHeader } from '@/components/sheet-header';
import { EmptyState, QueryFallback } from '@/components/states';
import { Text } from '@/components/text';
import { TextField } from '@/components/text-field';
import { friendErrorMessage, friendErrorTitle } from '@/features/friends/errors';
import { useDebouncedValue, useSendFriendRequest, useUserSearch } from '@/features/friends/hooks';
import {
  type UserSearchItem,
  looksLikeEmail,
  looksLikePartialEmail,
  searchQuery,
} from '@/features/friends/model';
import { useIsOnline } from '@/features/query/query-client';
import { sizes, spacing, useTheme } from '@/theme';

/** Wait this long after the last keystroke before searching. */
const SEARCH_DELAY_MS = 300;

export function AddFriendSheet() {
  const [input, setInput] = useState('');
  const debounced = useDebouncedValue(input, SEARCH_DELAY_MS);
  const query = searchQuery(debounced);
  const search = useUserSearch(query);
  const typing = searchQuery(input) !== query;

  return (
    <FormScreen plain testID="add-friend-sheet">
      <SheetHeader title="Add friend" closeTitle="Done" />
      <TextField
        label="Find people"
        value={input}
        onChangeText={setInput}
        placeholder="Name, username or email"
        hint="Search by name or username. To find someone by email, type their whole address: only exact addresses match."
        autoFocus
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="off"
        textContentType="none"
        spellCheck={false}
        returnKeyType="search"
        clearButtonMode="while-editing"
        testID="add-friend-search"
      />
      {query === null ? null : <Results query={query} search={search} stale={typing || search.isPlaceholderData} />}
    </FormScreen>
  );
}

function Results({
  query,
  search,
  stale,
}: {
  query: string;
  search: ReturnType<typeof useUserSearch>;
  /** The results shown belong to an earlier search; a new one is on its way. */
  stale: boolean;
}) {
  const online = useIsOnline();
  const send = useSendFriendRequest();
  const sendingId = send.isPending ? send.variables?.userId : undefined;

  if (search.data === undefined) {
    return <QueryFallback query={search} subject="people to add" loadingLabel="Searching" />;
  }

  if (search.data.length === 0) {
    if (stale) return null;
    let message: string;
    if (looksLikePartialEmail(query)) {
      message = 'Email addresses only match when they are complete, like anna@example.com.';
    } else if (looksLikeEmail(query)) {
      message = "No one uses Settlr with this email address, or you're friends already.";
    } else {
      message = `No one with this name or username. Friends and people who sent you a request aren't listed. You can also try their whole email address.`;
    }
    return <EmptyState icon={{ ios: 'magnifyingglass', android: 'search' }} title="No one found" message={message} />;
  }

  function add(user: UserSearchItem) {
    send.mutate(
      { userId: user.id, name: user.name },
      {
        onSuccess: () => AccessibilityInfo.announceForAccessibility(`Friend request sent to ${user.name}`),
        onError: (error) => Alert.alert(friendErrorTitle('send'), friendErrorMessage(error, 'send', user.name)),
      },
    );
  }

  return (
    <View style={stale ? styles.stale : null} accessibilityState={{ busy: stale }}>
      <Section
        title="People"
        footer={search.data.length >= 10 ? 'Showing the first 10. Type more of the name to narrow it down.' : undefined}
      >
        {search.data.map((user) => (
          <ResultRow
            key={user.id}
            user={user}
            onAdd={() => add(user)}
            sending={sendingId === user.id}
            disabled={!online || send.isPending}
            offline={!online}
          />
        ))}
      </Section>
    </View>
  );
}

function ResultRow({
  user,
  onAdd,
  sending,
  disabled,
  offline,
}: {
  user: UserSearchItem;
  onAdd: () => void;
  sending: boolean;
  disabled: boolean;
  offline: boolean;
}) {
  const { colors } = useTheme();
  return (
    <View style={styles.row} testID={`user-result-${user.id}`}>
      <View
        style={styles.person}
        accessible
        accessibilityLabel={[user.name, user.username ? `@${user.username}` : null, user.requestSent ? 'Request sent' : null]
          .filter(Boolean)
          .join('. ')}
      >
        <Avatar name={user.name} imageUrl={user.avatar} size={40} />
        <View style={styles.texts}>
          <Text>{user.name}</Text>
          {user.username ? (
            <Text variant="subheadline" tone="secondary">{`@${user.username}`}</Text>
          ) : null}
        </View>
      </View>
      {user.requestSent ? (
        <View style={styles.sent} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
          <Icon ios="checkmark" android="check" size={14} color={colors.secondaryText} />
          <Text variant="subheadline" tone="secondary" testID={`user-result-sent-${user.id}`}>
            Request sent
          </Text>
        </View>
      ) : (
        <Button
          title="Add"
          variant="tinted"
          onPress={onAdd}
          loading={sending}
          disabled={disabled}
          accessibilityLabel={`Add ${user.name} as a friend`}
          accessibilityHint={offline ? "You're offline" : 'Sends a friend request'}
          testID={`user-result-add-${user.id}`}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  stale: { opacity: 0.6 },
  row: {
    minHeight: sizes.row,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: spacing.md,
    rowGap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  person: { flexGrow: 1, flexShrink: 1, flexBasis: 180, flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  texts: { flex: 1, gap: 2 },
  sent: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, marginLeft: 'auto' },
});
