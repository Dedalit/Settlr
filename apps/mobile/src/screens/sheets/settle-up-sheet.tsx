import { useQueryClient } from '@tanstack/react-query';
import { randomUUID } from 'expo-crypto';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { AccessibilityInfo, Alert, StyleSheet, View } from 'react-native';

import { AmountField } from '@/components/amount-field';
import { Avatar } from '@/components/avatar';
import { Button } from '@/components/button';
import { Card } from '@/components/card';
import { Icon } from '@/components/icon';
import { FormScreen } from '@/components/screen';
import { ListRow, Section } from '@/components/section';
import { SheetHeader } from '@/components/sheet-header';
import { EmptyState, QueryFallback } from '@/components/states';
import { Text } from '@/components/text';
import { TextField } from '@/components/text-field';
import { useMe } from '@/features/account/use-me';
import { queryKeys } from '@/features/api/endpoints';
import { errorMessage, isApiError } from '@/features/api/errors';
import { useGroup } from '@/features/groups/hooks';
import { balanceWithYou } from '@/features/groups/model';
import { type Cents, useMoney } from '@/features/money';
import { useIsOnline } from '@/features/query/query-client';
import { invalidateBalances } from '@/features/query/invalidate';
import { type SaveAttempt, createSaveAttempt, isSavedDifferently, mayBeSaved } from '@/features/query/save-attempt';
import { withoutRestored } from '@/features/query/saved-data';
import { useCreateSettlement, useSettleFriend, useSettleFriends } from '@/features/settlements/hooks';
import {
  SETTLEMENT_NOTE_MAX_LENGTH,
  type SettleCandidate,
  amountProblemMessage,
  buildCreateSettlementRequest,
  candidatesFromGroup,
  directionOf,
  directionSentence,
  maxSettlement,
  openBalanceSentence,
  settlementAmountProblem,
  sharedGroupsNote,
} from '@/features/settlements/model';
import { spacing, useTheme } from '@/theme';

export interface SettleUpSheetProps {
  /** Settle your overall balance with this friend. */
  friendId?: number | null;
  /** Settle with someone inside this group (recorded in the group). */
  groupId?: number | null;
}

/**
 * Records a payment that settles (part of) a balance. Opened from a group (?groupId=), a friend
 * (?friendId=) or the "+" menu (no parameters: choose a friend with an open balance first).
 */
export function SettleUpSheet({ friendId = null, groupId = null }: SettleUpSheetProps) {
  return (
    <FormScreen testID="settle-up-sheet">
      <SheetHeader title="Settle up" closeTitle="Cancel" />
      {groupId !== null ? (
        <GroupSettleUp groupId={groupId} />
      ) : friendId !== null ? (
        <FriendSettleUp friendId={friendId} />
      ) : (
        <OverallSettleUp />
      )}
    </FormScreen>
  );
}

function GroupSettleUp({ groupId }: { groupId: number }) {
  const group = withoutRestored(queryKeys.group(groupId), useGroup(groupId));
  if (!group.data) {
    if (isApiError(group.error) && (group.error.code === 'not_found' || group.error.code === 'not_a_member')) {
      return (
        <EmptyState
          icon={{ ios: 'person.3', android: 'groups' }}
          title="Group not found"
          message="This group doesn't exist anymore, or you're no longer a member."
        />
      );
    }
    return <QueryFallback query={group} subject="this group" loadingLabel="Loading the group" />;
  }
  const name = group.data.name;
  return (
    <SettleUpFlow
      candidates={candidatesFromGroup(group.data.members)}
      groupId={groupId}
      groupName={name}
      empty={{
        title: `You're settled up in ${name}`,
        message: "Nobody in this group owes you anything, and you don't owe anyone.",
      }}
    />
  );
}

function FriendSettleUp({ friendId }: { friendId: number }) {
  const friend = withoutRestored(queryKeys.friend(friendId), useSettleFriend(friendId));
  if (!friend.data) {
    if (isApiError(friend.error) && friend.error.code === 'not_found') {
      return (
        <EmptyState
          icon={{ ios: 'person', android: 'person' }}
          title="Friend not found"
          message="This person isn't your friend anymore, or their account was deleted."
        />
      );
    }
    return <QueryFallback query={friend} subject="your balance with this friend" loadingLabel="Loading" />;
  }
  return (
    <SettleUpFlow
      candidates={friend.data.balance === 0 ? [] : [friend.data]}
      groupId={null}
      groupName={null}
      empty={{
        title: `You're settled up with ${friend.data.name}`,
        message: 'Neither of you owes the other anything.',
      }}
    />
  );
}

function OverallSettleUp() {
  const friends = withoutRestored(queryKeys.friends, useSettleFriends());
  if (!friends.data) {
    return <QueryFallback query={friends} subject="your friends" loadingLabel="Loading your balances" />;
  }
  return (
    <SettleUpFlow
      candidates={friends.data.candidates}
      groupId={null}
      groupName={null}
      empty={
        friends.data.hasFriends
          ? {
              title: "You're all settled up",
              message: "None of your friends owes you anything, and you don't owe any of them.",
            }
          : {
              title: 'No balances to settle',
              message: 'Once you share expenses with friends, you can settle up with them here.',
            }
      }
    />
  );
}

interface SettleUpFlowProps {
  /** Live list: people with an open balance. */
  candidates: SettleCandidate[];
  groupId: number | null;
  groupName: string | null;
  empty: { title: string; message: string };
}

/** Choose a person (unless there is only one), then the form. */
function SettleUpFlow({ candidates, groupId, groupName, empty }: SettleUpFlowProps) {
  // Kept once chosen, so the form stays put if a background refresh drops the person (e.g. right
  // after the payment is recorded, while the sheet closes).
  const [picked, setPicked] = useState<SettleCandidate | null>(() => (candidates.length === 1 ? candidates[0]! : null));
  // The API answered that nothing is owed anymore (settled meanwhile on another device or by the
  // other person): leave the form, whose balance is out of date, and say so.
  const [alreadySettled, setAlreadySettled] = useState<{ id: number; message: string } | null>(null);
  const open = candidates.filter((candidate) => candidate.id !== alreadySettled?.id);
  // One payment per sheet, also when another person is chosen: if a request without an answer did
  // arrive, the API says so instead of recording a second one.
  const [attempt] = useState(() => createSaveAttempt(randomUUID));

  if (picked) {
    const person = open.find((candidate) => candidate.id === picked.id) ?? picked;
    return (
      <SettleForm
        // Another person starts a new form.
        key={person.id}
        attempt={attempt}
        person={person}
        groupId={groupId}
        groupName={groupName}
        onChangePerson={open.some((candidate) => candidate.id !== picked.id) ? () => setPicked(null) : undefined}
        onAlreadySettled={(message) => {
          setAlreadySettled({ id: picked.id, message });
          setPicked(null);
        }}
      />
    );
  }
  return (
    <>
      {alreadySettled ? (
        <Text align="center" accessibilityRole="alert" accessibilityLiveRegion="polite" testID="settle-already-settled">
          {alreadySettled.message}
        </Text>
      ) : null}
      {open.length === 0 ? (
        <EmptyState
          icon={{ ios: 'checkmark.circle', android: 'check_circle' }}
          title={empty.title}
          message={empty.message}
        />
      ) : (
        <PersonPicker candidates={open} groupName={groupName} onPick={setPicked} />
      )}
    </>
  );
}

function PersonPicker({
  candidates,
  groupName,
  onPick,
}: {
  candidates: SettleCandidate[];
  groupName: string | null;
  onPick: (person: SettleCandidate) => void;
}) {
  const { format } = useMoney();
  return (
    <Section
      title="Who are you settling up with?"
      footer={groupName ? `Balances in ${groupName}.` : 'Balances across all your groups.'}
    >
      {candidates.map((person) => {
        const wording = balanceWithYou(person.balance, format);
        return (
          <ListRow
            key={person.id}
            title={person.name}
            subtitle={wording.text}
            leading={<Avatar name={person.name} imageUrl={person.avatar} size={36} />}
            onPress={() => onPick(person)}
            accessibilityHint="Records a payment with this person"
            testID={`settle-pick-${person.id}`}
          />
        );
      })}
    </Section>
  );
}

interface SettleFormProps {
  attempt: SaveAttempt;
  person: SettleCandidate;
  groupId: number | null;
  groupName: string | null;
  onChangePerson?: () => void;
  onAlreadySettled: (message: string) => void;
}

function SettleForm({ attempt, person, groupId, groupName, onChangePerson, onAlreadySettled }: SettleFormProps) {
  const router = useRouter();
  const client = useQueryClient();
  const online = useIsOnline();
  const { format } = useMoney();
  const create = useCreateSettlement();

  const max = maxSettlement(person.balance);
  const [amount, setAmount] = useState<Cents | null>(max);
  const [note, setNote] = useState('');
  const [showErrors, setShowErrors] = useState(false);

  const problem = settlementAmountProblem(amount, person.balance);
  // Too much is said right away; a missing amount only once they try to save.
  const amountError =
    problem && (showErrors || problem === 'too_much') ? amountProblemMessage(problem, person.balance, format) : null;
  const partial = problem === null && amount !== null && amount < max;
  const groupsNote = problem === null ? sharedGroupsNote(groupId, partial) : null;

  function save() {
    if (create.isPending || !online) return;
    setShowErrors(true);
    if (problem !== null || amount === null) {
      AccessibilityInfo.announceForAccessibility(amountProblemMessage(problem ?? 'missing', person.balance, format));
      return;
    }
    const request = { personId: person.id, amount, groupId, note, clientId: attempt.clientId() };
    create.mutate(buildCreateSettlementRequest(request), {
      onSuccess: () => {
        AccessibilityInfo.announceForAccessibility('Payment recorded');
        router.back();
      },
      onError: (error) => {
        if (mayBeSaved(error)) attempt.unconfirmed(`Your payment with ${person.name}`);
        if (isSavedDifferently(error)) askAboutRecordedPayment();
        if (isApiError(error) && error.code === 'already_settled') {
          void invalidateBalances(client);
          onAlreadySettled(errorMessage(error));
        }
      },
    });
  }

  /**
   * An earlier try was recorded after all, without what was changed since. The amount isn't named: the
   * API records at most what was owed. A second payment can't go beyond what's still owed either.
   */
  function askAboutRecordedPayment() {
    Alert.alert(
      'Already recorded',
      `${attempt.savedVersion() ?? 'An earlier version of this payment'} was already recorded, without your latest changes. If you record this one too, both payments count.`,
      [
        { text: 'Keep only the recorded one', style: 'cancel', onPress: () => router.back() },
        {
          text: 'Record this one too',
          onPress: () => {
            attempt.startOver();
            save();
          },
        },
      ],
      { cancelable: false },
    );
  }

  return (
    <>
      <DirectionCard person={person} groupName={groupName} onChangePerson={onChangePerson} />

      <View style={styles.amount}>
        <AmountField label="Amount" value={amount} onChange={setAmount} error={amountError} testID="settle-amount" />
        {amountError ? null : (
          <Text variant="footnote" tone="secondary" accessibilityLiveRegion="polite" testID="settle-amount-hint">
            {partial
              ? `A partial payment. ${format(max - amount)} stays open.`
              : amount === max
                ? 'The full amount. You can enter less to record a partial payment.'
                : `Enter up to ${format(max)}.`}
          </Text>
        )}
        {groupsNote ? (
          <Text variant="footnote" tone="secondary" accessibilityLiveRegion="polite" testID="settle-groups-note">
            {groupsNote}
          </Text>
        ) : null}
      </View>

      <TextField
        label="Note (optional)"
        value={note}
        onChangeText={setNote}
        placeholder="e.g. Bank transfer"
        hint={groupId === null ? 'People in the groups you share can see it.' : 'People in the group can see it.'}
        maxLength={SETTLEMENT_NOTE_MAX_LENGTH}
        autoCapitalize="sentences"
        returnKeyType="done"
        testID="settle-note"
      />

      {create.error && !isSavedDifferently(create.error) ? (
        <Text tone="danger" accessibilityRole="alert" accessibilityLiveRegion="polite" testID="settle-error">
          {errorMessage(create.error)}
          {mayBeSaved(create.error) ? " It won't be recorded twice." : null}
        </Text>
      ) : null}
      <Button
        title="Record payment"
        onPress={save}
        loading={create.isPending}
        disabled={!online}
        accessibilityHint={online ? undefined : "You're offline. Payments can be recorded once you're back online."}
        block
        testID="settle-submit"
      />
      <Text variant="footnote" tone="secondary" align="center">
        Settlr doesn&apos;t move money. Record a payment made in cash, by bank transfer or another way.
      </Text>
    </>
  );
}

/** Who pays whom, with both avatars and the open balance in words. */
function DirectionCard({
  person,
  groupName,
  onChangePerson,
}: {
  person: SettleCandidate;
  groupName: string | null;
  onChangePerson?: () => void;
}) {
  const { colors } = useTheme();
  const { format } = useMoney();
  const theyPay = directionOf(person.balance) === 'they-pay';
  const sentence = directionSentence(person.name, person.balance);
  const balance = openBalanceSentence(person.name, person.balance, format, groupName);
  const me = useMe().data;
  const you = <Avatar name={me?.full_name || 'You'} imageUrl={me?.avatar_url} size={44} />;
  const them = <Avatar name={person.name} imageUrl={person.avatar} size={44} />;

  return (
    <Card style={styles.card}>
      <View style={styles.avatars} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
        {theyPay ? them : you}
        <Icon ios="arrow.right" android="arrow_forward" size={22} color={colors.secondaryText} />
        {theyPay ? you : them}
      </View>
      <View accessible accessibilityLabel={`${sentence}. ${balance}`} testID="settle-direction" style={styles.cardTexts}>
        <Text variant="title2" align="center">
          {sentence}
        </Text>
        <Text tone="secondary" align="center">
          {balance}
        </Text>
      </View>
      {onChangePerson ? (
        <Button
          title="Choose someone else"
          variant="plain"
          onPress={onChangePerson}
          accessibilityHint={`You're settling up with ${person.name}`}
          testID="settle-change-person"
        />
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { alignItems: 'center' },
  avatars: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  cardTexts: { gap: spacing.xs, alignSelf: 'stretch' },
  amount: { gap: spacing.xs },
});
