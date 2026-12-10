import { Stack, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { Card } from '@/components/card';
import { Screen } from '@/components/screen';
import { ListRow, Section } from '@/components/section';
import { EmptyState, QueryFallback, StaleDataNotice } from '@/components/states';
import { Text } from '@/components/text';
import { errorMessage, isApiError } from '@/features/api/errors';
import { useForgetGroup, useGroup, useLeaveGroup } from '@/features/groups/hooks';
import { type GroupDetail, groupTypeLabel, yourBalance } from '@/features/groups/model';
import { useMoney } from '@/features/money';
import { useIsOnline } from '@/features/query/query-client';
import { useRefresh } from '@/features/query/use-refresh';
import { spacing } from '@/theme';

import { HistoryRow } from './group-detail/history-row';
import { MemberRow } from './group-detail/member-row';

/** History rows shown at first; more are added on request (big groups have hundreds). */
const HISTORY_PAGE = 30;

export function GroupDetailScreen({ groupId }: { groupId: number | null }) {
  const group = useGroup(groupId);
  const { refreshing, onRefresh } = useRefresh(group.refetch);
  const notFound = groupId === null || (isApiError(group.error) && group.error.code === 'not_found');

  return (
    <>
      <Stack.Screen options={{ title: group.data?.name ?? 'Group' }} />
      <Screen testID="group-detail-screen" refreshing={refreshing} onRefresh={groupId === null ? undefined : onRefresh}>
        {notFound ? (
          <EmptyState
            icon={{ ios: 'person.3', android: 'groups' }}
            title="Group not found"
            message="This group doesn't exist anymore, or you're no longer a member."
          />
        ) : group.data ? (
          <GroupContent group={group.data} />
        ) : (
          <QueryFallback query={group} subject="this group" loadingLabel="Loading the group" />
        )}
        {notFound ? null : <StaleDataNotice query={group} />}
      </Screen>
    </>
  );
}

function GroupContent({ group }: { group: GroupDetail }) {
  const router = useRouter();
  const online = useIsOnline();
  const { format } = useMoney();
  const [historyLimit, setHistoryLimit] = useState(HISTORY_PAGE);
  const leave = useLeaveGroup(group.id);
  const forgetGroup = useForgetGroup();
  const left = useRef(false);

  // After leaving, drop the cached group once this screen is gone (it can't be loaded anymore).
  useEffect(() => {
    const id = group.id;
    return () => {
      if (left.current) forgetGroup(id);
    };
  }, [group.id, forgetGroup]);

  const balance = yourBalance(group.balance, format);
  const type = groupTypeLabel(group.type);
  const members = group.memberCount === 1 ? '1 member' : `${group.memberCount} members`;
  const history = group.history.slice(0, historyLimit);
  const offlineHint = online ? undefined : "You're offline";

  function confirmLeave() {
    Alert.alert(
      `Leave ${group.name}?`,
      "You'll stop seeing its expenses. You can only leave once you're settled up in the group.",
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Leave',
          style: 'destructive',
          onPress: () =>
            leave.mutate(undefined, {
              onSuccess: () => {
                left.current = true;
                if (router.canGoBack()) router.back();
                else router.replace('/groups');
              },
              onError: (error) =>
                Alert.alert(
                  isApiError(error) && error.code === 'outstanding_balance' ? "You can't leave yet" : "Couldn't leave the group",
                  errorMessage(error),
                ),
            }),
        },
      ],
    );
  }

  return (
    <>
      <Card testID="group-summary">
        <View style={styles.summaryTexts}>
          <Text variant="footnote" tone="secondary">
            Your balance
          </Text>
          <Text variant="title" tone={balance.tone} testID="group-balance" accessibilityRole="header">
            {balance.text}
          </Text>
          <Text variant="subheadline" tone="secondary" testID="group-facts">
            {[`${format(group.totalSpent)} spent in total`, members, type].filter(Boolean).join(' · ')}
          </Text>
        </View>
        <Button
          title="Add expense"
          block
          disabled={!online}
          accessibilityHint={offlineHint}
          onPress={() => router.push({ pathname: '/add-expense', params: { groupId: String(group.id) } })}
          testID="group-add-expense"
        />
        <View style={styles.secondaryActions}>
          <View style={styles.secondaryAction}>
            <Button
              title="Settle up"
              variant="tinted"
              block
              disabled={!online}
              accessibilityHint={offlineHint}
              onPress={() => router.push({ pathname: '/settle-up', params: { groupId: String(group.id) } })}
              testID="group-settle-up"
            />
          </View>
          <View style={styles.secondaryAction}>
            <Button
              title="Invite"
              variant="tinted"
              block
              disabled={!online}
              accessibilityHint={offlineHint}
              onPress={() => router.push({ pathname: '/invite', params: { groupId: String(group.id) } })}
              testID="group-invite"
            />
          </View>
        </View>
      </Card>

      <Section title={`Members (${group.members.length})`}>
        {group.members.map((member) => (
          <MemberRow key={member.id} member={member} />
        ))}
      </Section>

      {group.history.length === 0 ? (
        <Section title="History">
          <ListRow title="No expenses yet" subtitle="Expenses and settlements in this group will show here." />
        </Section>
      ) : (
        <Section
          title="History"
          footer={
            group.history.length > history.length
              ? `Showing the latest ${history.length} of ${group.history.length}.`
              : undefined
          }
        >
          {history.map((item) => (
            <HistoryRow key={item.key} item={item} />
          ))}
        </Section>
      )}
      {group.history.length > history.length ? (
        <Button
          title="Show more"
          variant="plain"
          onPress={() => setHistoryLimit((limit) => limit + HISTORY_PAGE)}
          accessibilityHint={`Shows ${Math.min(HISTORY_PAGE, group.history.length - history.length)} older entries`}
        />
      ) : null}

      <Section title="Group">
        <ListRow
          title="Rename group"
          onPress={() =>
            router.push({ pathname: '/rename-group', params: { id: String(group.id), name: group.name } })
          }
          disabled={!online}
          accessibilityHint={offlineHint}
          testID="group-rename"
        />
        <ListRow
          title="Leave group"
          destructive
          chevron={false}
          onPress={confirmLeave}
          disabled={!online || leave.isPending}
          accessibilityHint={offlineHint}
          testID="group-leave"
        />
      </Section>
    </>
  );
}

const styles = StyleSheet.create({
  summaryTexts: { gap: spacing.xs },
  secondaryActions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  secondaryAction: { flexGrow: 1, flexBasis: 140 },
});
