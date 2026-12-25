import { randomUUID } from 'expo-crypto';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { AccessibilityInfo, Alert, Keyboard, StyleSheet, View } from 'react-native';

import { AmountField } from '@/components/amount-field';
import { Avatar } from '@/components/avatar';
import { Button } from '@/components/button';
import { CheckRow } from '@/components/check-row';
import { NumberField } from '@/components/number-field';
import { FormScreen } from '@/components/screen';
import { ListRow, Section } from '@/components/section';
import { SegmentedControl } from '@/components/segmented-control';
import { SelectRow, type SelectOption } from '@/components/select-row';
import { SheetHeader } from '@/components/sheet-header';
import { EmptyState, QueryFallback } from '@/components/states';
import { Text } from '@/components/text';
import { TextField } from '@/components/text-field';
import { useMe } from '@/features/account/use-me';
import { queryKeys } from '@/features/api/endpoints';
import { errorMessage } from '@/features/api/errors';
import { CATEGORIES } from '@/features/expenses/categories';
import { useCreateExpense } from '@/features/expenses/hooks';
import {
  type SplitMode,
  type SplitResult,
  buildCreateExpenseRequest,
  computeSplit,
  formatPercentage,
  parsePercentage,
} from '@/features/expenses/split';
import {
  type ExpenseParticipant,
  type ExpenseTarget,
  friendExpenseTarget,
  groupExpenseTarget,
  targetParams,
} from '@/features/expenses/target';
import { useFriend, useFriends } from '@/features/friends/hooks';
import { useGroup, useGroups } from '@/features/groups/hooks';
import { type Cents, formatAmountForInput, parseAmount, useMoney } from '@/features/money';
import { useIsOnline } from '@/features/query/query-client';
import { type SaveAttempt, createSaveAttempt, isSavedDifferently, mayBeSaved } from '@/features/query/save-attempt';
import { withoutRestored } from '@/features/query/saved-data';
import {
  EMPTY_DRAFT,
  type ExpenseDraft,
  type ReceiptPrefill,
  applyPrefill,
  describeFields,
  prefillConflicts,
} from '@/features/receipts/prefill';
import { useReceiptScan } from '@/features/receipts/use-receipt-scan';
import { ReceiptNote } from '@/screens/receipts/receipt-note';
import { ScanSteps } from '@/screens/receipts/scan-steps';
import { spacing } from '@/theme';

const DESCRIPTION_MAX_LENGTH = 100;

const MODES: readonly { mode: SplitMode; label: string }[] = [
  { mode: 'equal', label: 'Equally' },
  { mode: 'amounts', label: 'Amounts' },
  { mode: 'percentages', label: 'Percent' },
];

const CATEGORY_OPTIONS: readonly SelectOption[] = [
  { id: 'none', title: 'None', iosIcon: 'circle.slash' },
  ...CATEGORIES.map((category) => ({ id: category.value, title: category.label, iosIcon: category.ios })),
];

export interface AddExpenseSheetProps {
  /** 'scan': from "Scan receipt" in the "+" menu. The receipt comes first, then the group or friend. */
  source?: string;
  /** Opened from a group: the group is chosen and can't be changed. */
  groupId?: number | null;
  /** Opened from a friend: an expense between you and them, in your two-person group. */
  friendId?: number | null;
}

type Pick = { kind: 'group' | 'friend'; id: number };

export function AddExpenseSheet({ source, groupId: fixedGroupId = null, friendId: fixedFriendId = null }: AddExpenseSheetProps) {
  const router = useRouter();
  const online = useIsOnline();
  const { format } = useMoney();
  const [picked, setPicked] = useState<Pick | null>(null);
  const fixed: Pick | null =
    fixedGroupId !== null
      ? { kind: 'group', id: fixedGroupId }
      : fixedFriendId !== null
        ? { kind: 'friend', id: fixedFriendId }
        : null;
  const target = fixed ?? picked;
  // What a receipt can fill in lives here rather than in the form, so it's still there when
  // another group or friend is chosen.
  const [draft, setDraft] = useState<ExpenseDraft>(EMPTY_DRAFT);
  const [receipt, setReceipt] = useState<ReceiptPrefill | null>(null);
  const [amountVersion, setAmountVersion] = useState(0);
  // One expense per sheet, also when it moves to another group or gets another receipt: if a save
  // without an answer did arrive, the API says so instead of saving a second one.
  const [attempt] = useState(() => createSaveAttempt(randomUUID));

  function changeTarget() {
    setPicked(null);
    // The next form starts with an empty amount field when this one has no readable amount.
    setDraft((current) => ({ ...current, unreadableTotal: false }));
  }
  const onChangeTarget = fixed === null ? changeTarget : undefined;

  const scanFirst = source === 'scan';
  const scan = useReceiptScan(onReceiptRead, { openAtStart: scanFirst });
  const scanning = scan.state.step !== 'off';
  // Opened with "Scan receipt" and the form hasn't been on screen yet: leaving closes the sheet.
  const [formSeen, setFormSeen] = useState(!scanFirst);

  function startScan() {
    Keyboard.dismiss();
    void scan.session.open();
  }

  function leaveScan() {
    if (!formSeen) router.back();
    else scan.session.close();
  }

  function typeInstead() {
    setFormSeen(true);
    scan.session.close();
  }

  function onReceiptRead(prefill: ReceiptPrefill) {
    setFormSeen(true);
    const conflicts = prefillConflicts(draft, receipt, prefill);
    if (conflicts.length === 0) {
      fillIn(prefill, false);
      return;
    }
    Alert.alert(
      'Replace what you entered?',
      `The receipt says:\n${describeFields(prefill, conflicts, format)}`,
      [
        { text: 'Keep mine', style: 'cancel', onPress: () => fillIn(prefill, false) },
        { text: 'Replace', onPress: () => fillIn(prefill, true) },
      ],
      { cancelable: false },
    );
  }

  function fillIn(prefill: ReceiptPrefill, replace: boolean) {
    const next = applyPrefill(draft, receipt, prefill, replace);
    setDraft(next);
    setReceipt(prefill);
    if (next.total !== draft.total || next.unreadableTotal !== draft.unreadableTotal) {
      setAmountVersion((version) => version + 1);
    }
    AccessibilityInfo.announceForAccessibilityWithOptions(
      target === null
        ? 'Receipt read. Now choose who shares the expense.'
        : 'Receipt read. Check the details before saving.',
      { queue: true },
    );
  }

  const form: ExpenseFormProps = {
    attempt,
    draft,
    onDraftChange: (change) => setDraft((current) => ({ ...current, ...change })),
    amountVersion,
    onChangeTarget,
  };

  return (
    <FormScreen testID="add-expense-sheet">
      {scanning ? <ScanSteps scan={scan} onExit={leaveScan} onType={typeInstead} /> : null}
      {/* Stays mounted while scanning, so nothing that was entered is lost. */}
      <View style={[styles.content, scanning ? styles.hidden : null]}>
        <SheetHeader title="Add expense" closeTitle="Cancel" />
        {receipt ? <ReceiptNote receipt={receipt} withSummary={target === null} /> : null}
        <Button
          title={receipt ? 'Scan another receipt' : 'Scan receipt'}
          variant="tinted"
          onPress={startScan}
          disabled={!online}
          accessibilityHint={
            online
              ? 'Fills in the expense from a photo'
              : "You're offline. Receipts can be scanned once you're back online."
          }
          block
          testID="expense-scan"
        />
        {target === null ? (
          <TargetPicker onPick={setPicked} />
        ) : target.kind === 'group' ? (
          // A different group or friend starts a new form.
          <GroupExpenseForm key={`group-${target.id}`} groupId={target.id} {...form} />
        ) : (
          <FriendExpenseForm key={`friend-${target.id}`} friendId={target.id} {...form} />
        )}
      </View>
    </FormScreen>
  );
}

/** First step when the sheet is opened from the "+" menu: a group, or a friend. */
function TargetPicker({ onPick }: { onPick: (pick: Pick) => void }) {
  const router = useRouter();
  const groups = useGroups();
  const friends = useFriends();
  const { format } = useMoney();

  if (groups.data === undefined) {
    return <QueryFallback query={groups} subject="your groups" loadingLabel="Loading your groups" />;
  }
  const friendList = friends.data?.friends ?? [];
  if (groups.data.length === 0 && friendList.length === 0) {
    if (friends.data === undefined) {
      return <QueryFallback query={friends} subject="your friends" loadingLabel="Loading your friends" />;
    }
    return (
      <EmptyState
        icon={{ ios: 'person.3', android: 'groups' }}
        title="No groups or friends yet"
        message="Expenses belong to a group or are shared with a friend. Create a group or add a friend first."
        actionTitle="Create a group"
        onAction={() => {
          router.back();
          router.push('/create-group');
        }}
      />
    );
  }
  return (
    <>
      {groups.data.length > 0 ? (
        <Section title="Choose a group">
          {groups.data.map((group) => (
            <ListRow
              key={group.id}
              title={group.name}
              subtitle={`${group.memberCount === 1 ? '1 member' : `${group.memberCount} members`} · ${format(group.totalSpent)} spent`}
              leading={<Avatar name={group.name} size={36} />}
              onPress={() => onPick({ kind: 'group', id: group.id })}
              accessibilityHint="Adds the expense to this group"
              testID={`pick-group-${group.id}`}
            />
          ))}
        </Section>
      ) : null}
      {friendList.length > 0 ? (
        <Section title={groups.data.length > 0 ? 'Or a friend' : 'Choose a friend'}>
          {friendList.map((friend) => (
            <ListRow
              key={friend.id}
              title={friend.name}
              subtitle={friend.username ? `@${friend.username}` : undefined}
              leading={<Avatar name={friend.name} imageUrl={friend.avatar} size={36} />}
              onPress={() => onPick({ kind: 'friend', id: friend.id })}
              accessibilityHint="Shares the expense between you and this friend"
              testID={`pick-friend-${friend.id}`}
            />
          ))}
        </Section>
      ) : null}
    </>
  );
}

interface ExpenseFormProps {
  attempt: SaveAttempt;
  draft: ExpenseDraft;
  onDraftChange: (change: Partial<ExpenseDraft>) => void;
  /** Changes when a receipt changes the amount, so the amount field knows to show the new value. */
  amountVersion: number;
  onChangeTarget?: () => void;
}

function GroupExpenseForm({ groupId, ...form }: ExpenseFormProps & { groupId: number }) {
  const group = withoutRestored(queryKeys.group(groupId), useGroup(groupId));
  // Your account tells which member is you: "Paid by" defaults to you, never to someone else.
  const me = useMe();
  if (!me.data) return <QueryFallback query={me} subject="your account" loadingLabel="Loading" />;
  if (!group.data) return <QueryFallback query={group} subject="this group" loadingLabel="Loading the group" />;
  return <ExpenseForm target={groupExpenseTarget(group.data)} {...form} />;
}

/** You and the friend; the friend's page says who you are. */
function FriendExpenseForm({ friendId, ...form }: ExpenseFormProps & { friendId: number }) {
  const friend = withoutRestored(queryKeys.friend(friendId), useFriend(friendId));
  if (!friend.data) return <QueryFallback query={friend} subject="this friend" loadingLabel="Loading" />;
  return <ExpenseForm target={friendExpenseTarget(friend.data)} {...form} />;
}

type Texts = Readonly<Record<number, string>>;

function parsedValues<T>(ids: readonly number[], texts: Texts, parse: (text: string) => T | null) {
  const values: Record<number, T | null | undefined> = {};
  for (const id of ids) {
    const text = texts[id]?.trim();
    values[id] = text ? parse(text) : undefined;
  }
  return values;
}

function ExpenseForm({
  target,
  attempt,
  draft: { description, total, category },
  onDraftChange,
  amountVersion,
  onChangeTarget,
}: ExpenseFormProps & { target: ExpenseTarget }) {
  const router = useRouter();
  const online = useIsOnline();
  const { format, locale, decimalSeparator } = useMoney();
  const create = useCreateExpense();

  const members = target.participants;
  const memberIds = members.map((member) => member.id);
  const me = members.find((member) => member.isMe);

  const [payerId, setPayerId] = useState<number | null>(null);
  // null: everyone (also members who join while the form is open).
  const [selected, setSelected] = useState<readonly number[] | null>(null);
  const [mode, setMode] = useState<SplitMode>('equal');
  const [amountTexts, setAmountTexts] = useState<Texts>({});
  const [percentTexts, setPercentTexts] = useState<Texts>({});
  const [showErrors, setShowErrors] = useState(false);

  const payer = payerId ?? me?.id ?? null;
  const participantIds = selected === null ? memberIds : memberIds.filter((id) => selected.includes(id));
  const amounts = parsedValues(participantIds, amountTexts, parseAmount);
  const percentages = parsedValues(participantIds, percentTexts, parsePercentage);
  const split = computeSplit({ mode, total, participantIds, payerId: payer, amounts, percentages });
  const shares = new Map(split.ok ? split.shares.map((share) => [share.userId, share.cents]) : []);
  const descriptionError = showErrors && !description.trim() ? 'Add a description, e.g. "Dinner".' : null;
  const amountError = showErrors && total === null ? 'Enter the amount.' : null;
  const summary = splitSummary(split, mode, format, locale, participantIds.length);
  const summaryIsError = !split.ok && (showErrors || split.problem.code === 'invalid_entries');

  function toggle(id: number) {
    const current = selected ?? memberIds;
    setSelected(current.includes(id) ? current.filter((other) => other !== id) : [...current, id]);
  }

  function save() {
    if (create.isPending || !online) return;
    setShowErrors(true);
    if (!description.trim() || total === null || !split.ok || payer === null) {
      AccessibilityInfo.announceForAccessibility("The expense can't be saved yet. Check the highlighted fields.");
      return;
    }
    const version = `“${description.trim()}” for ${format(total)}`;
    create.mutate(
      buildCreateExpenseRequest({
        description,
        total,
        payerId: payer,
        ...targetParams(target),
        shares: split.shares,
        category,
        clientId: attempt.clientId(),
      }),
      {
        onSuccess: () => {
          AccessibilityInfo.announceForAccessibility('Expense added');
          router.back();
        },
        onError: (error) => {
          if (mayBeSaved(error)) attempt.unconfirmed(version);
          if (isSavedDifferently(error)) askAboutSavedVersion();
        },
      },
    );
  }

  /** An earlier try was saved after all, without what was changed since. */
  function askAboutSavedVersion() {
    Alert.alert(
      'Already saved',
      `${attempt.savedVersion() ?? 'An earlier version of this expense'} was already saved, without your latest changes. If you save this version too, both expenses count.`,
      [
        { text: 'Keep only the saved one', style: 'cancel', onPress: () => router.back() },
        {
          text: 'Save this one too',
          onPress: () => {
            attempt.startOver();
            save();
          },
        },
      ],
      { cancelable: false },
    );
  }

  const payerOptions: SelectOption[] = members.map((member) => ({
    id: String(member.id),
    title: member.isMe ? 'You' : member.name,
  }));

  return (
    <>
      <Section>
        <ListRow
          title={target.name}
          subtitle={target.kind === 'group' ? 'Group' : 'Friend'}
          leading={<Avatar name={target.name} imageUrl={target.avatar} size={32} />}
          value={onChangeTarget ? 'Change' : undefined}
          valueTone="tint"
          chevron={false}
          onPress={onChangeTarget}
          accessibilityLabel={target.kind === 'group' ? `Group: ${target.name}` : `With your friend ${target.name}`}
          accessibilityHint={onChangeTarget ? 'Choose another group or friend' : undefined}
          testID={target.kind === 'group' ? 'expense-group' : 'expense-friend'}
        />
      </Section>

      <TextField
        label="Description"
        value={description}
        onChangeText={(text) => onDraftChange({ description: text })}
        placeholder="e.g. Dinner"
        maxLength={DESCRIPTION_MAX_LENGTH}
        autoCapitalize="sentences"
        returnKeyType="next"
        error={descriptionError}
        testID="expense-description"
      />
      <AmountField
        // The field keeps its own text while typing: an amount from a receipt starts it afresh.
        key={amountVersion}
        label="Amount"
        value={total}
        onChange={(cents, text) =>
          onDraftChange({ total: cents, unreadableTotal: cents === null && text.trim() !== '' })
        }
        error={amountError}
        testID="expense-amount"
      />

      <Section>
        <SelectRow
          label="Paid by"
          options={payerOptions}
          selectedId={payer === null ? null : String(payer)}
          onSelect={(id) => setPayerId(Number(id))}
          placeholder="Choose"
          testID="expense-paid-by"
        />
        <SelectRow
          label="Category"
          options={CATEGORY_OPTIONS}
          selectedId={category ?? 'none'}
          onSelect={(id) => onDraftChange({ category: id === 'none' ? null : id })}
          testID="expense-category"
        />
      </Section>
      {showErrors && payer === null ? (
        <Text variant="footnote" tone="danger" accessibilityLiveRegion="polite">
          Choose who paid.
        </Text>
      ) : null}

      <View style={styles.split}>
        <Text variant="footnote" tone="secondary" accessibilityRole="header" style={styles.splitTitle}>
          {process.env.EXPO_OS === 'ios' ? 'SPLIT' : 'Split'}
        </Text>
        <SegmentedControl
          segments={MODES.map((option) => option.label)}
          selectedIndex={Math.max(0, MODES.findIndex((option) => option.mode === mode))}
          onChange={(index) => setMode(MODES[index]?.mode ?? 'equal')}
          accessibilityLabel="How to split"
          testID="expense-split-mode"
        />
        <Section>
          {members.map((member) => (
            <ParticipantRow
              key={member.id}
              member={member}
              mode={mode}
              checked={participantIds.includes(member.id)}
              onToggle={() => toggle(member.id)}
              share={shares.get(member.id)}
              amountText={amountTexts[member.id] ?? ''}
              onAmountText={(text) => setAmountTexts((texts) => ({ ...texts, [member.id]: text }))}
              amountInvalid={amounts[member.id] === null}
              amountPlaceholder={formatAmountForInput(0, decimalSeparator)}
              percentText={percentTexts[member.id] ?? ''}
              onPercentText={(text) => setPercentTexts((texts) => ({ ...texts, [member.id]: text }))}
              percentInvalid={percentages[member.id] === null}
              percentPlaceholder="0"
            />
          ))}
        </Section>
        {selected !== null && participantIds.length < memberIds.length ? (
          <Button title="Include everyone" variant="plain" onPress={() => setSelected(null)} />
        ) : null}
        <Text
          variant="subheadline"
          tone={summaryIsError ? 'danger' : split.ok ? 'secondary' : 'primary'}
          style={styles.summary}
          accessibilityLiveRegion="polite"
          testID="expense-split-summary"
        >
          {summary}
        </Text>
      </View>

      {create.error && !isSavedDifferently(create.error) ? (
        <Text tone="danger" accessibilityRole="alert" accessibilityLiveRegion="polite" testID="expense-error">
          {errorMessage(create.error)}
          {mayBeSaved(create.error) ? " It won't be added twice." : null}
        </Text>
      ) : null}
      <Button
        title="Save expense"
        onPress={save}
        loading={create.isPending}
        disabled={!online}
        accessibilityHint={online ? undefined : "You're offline. Expenses can be added once you're back online."}
        block
        testID="expense-save"
      />
    </>
  );
}

interface ParticipantRowProps {
  member: ExpenseParticipant;
  mode: SplitMode;
  checked: boolean;
  onToggle: () => void;
  share: Cents | undefined;
  amountText: string;
  onAmountText: (text: string) => void;
  amountInvalid: boolean;
  amountPlaceholder: string;
  percentText: string;
  onPercentText: (text: string) => void;
  percentInvalid: boolean;
  percentPlaceholder: string;
}

function ParticipantRow(props: ParticipantRowProps) {
  const { member, mode, checked, share } = props;
  const { format } = useMoney();
  const name = member.isMe ? 'You' : member.name;
  const shareText = checked && share !== undefined ? format(share) : undefined;

  let trailing = null;
  if (checked && mode === 'equal' && shareText) {
    trailing = (
      <Text tone="secondary" importantForAccessibility="no" accessibilityElementsHidden style={styles.share}>
        {shareText}
      </Text>
    );
  } else if (checked && mode === 'amounts') {
    trailing = (
      <NumberField
        accessibilityLabel={`${member.isMe ? 'Your' : `${member.name}'s`} share, in euros`}
        value={props.amountText}
        onChangeText={props.onAmountText}
        prefix="€"
        placeholder={props.amountPlaceholder}
        invalid={props.amountInvalid}
        testID={`split-amount-${member.id}`}
      />
    );
  } else if (checked && mode === 'percentages') {
    trailing = (
      <NumberField
        accessibilityLabel={`${member.isMe ? 'Your' : `${member.name}'s`} share, in percent`}
        value={props.percentText}
        onChangeText={props.onPercentText}
        suffix="%"
        placeholder={props.percentPlaceholder}
        invalid={props.percentInvalid}
        testID={`split-percent-${member.id}`}
      />
    );
  }

  return (
    <CheckRow
      title={name}
      subtitle={mode === 'percentages' ? shareText : undefined}
      checked={checked}
      onToggle={props.onToggle}
      leading={<Avatar name={member.name} imageUrl={member.avatar} size={32} />}
      trailing={trailing}
      accessibilityValue={mode === 'equal' && shareText ? `share ${shareText}` : undefined}
      testID={`participant-${member.id}`}
    />
  );
}

/** One line under the participants saying whether the split works, in words. */
function splitSummary(
  split: SplitResult,
  mode: SplitMode,
  format: (cents: Cents) => string,
  locale: string,
  participantCount: number,
): string {
  if (!split.ok) {
    const problem = split.problem;
    switch (problem.code) {
      case 'no_total':
        return 'Enter the amount to see how it splits.';
      case 'no_participants':
        return 'Choose at least one person to split with.';
      case 'invalid_entries':
        return mode === 'amounts'
          ? 'Some amounts can’t be read. Use numbers like 12,50.'
          : 'Some percentages can’t be read. Use numbers from 0 to 100.';
      case 'amounts_mismatch':
        return problem.difference < 0
          ? `${format(-problem.difference)} left to assign.`
          : `${format(problem.difference)} more than the total. Lower some amounts.`;
      case 'percentages_mismatch':
        return problem.difference < 0
          ? `${formatPercentage(-problem.difference, locale)} left to assign. Percentages must add up to 100%.`
          : `${formatPercentage(problem.difference, locale)} over 100%. Percentages must add up to 100%.`;
    }
  }
  if (mode === 'equal') {
    const values = split.shares.map((share) => share.cents);
    const low = Math.min(...values);
    const high = Math.max(...values);
    const each = low === high ? format(low) : `${format(low)} to ${format(high)}`;
    return participantCount === 1 ? `One person pays ${each}.` : `${each} each.`;
  }
  return mode === 'amounts' ? 'The amounts add up to the total.' : 'The percentages add up to 100%.';
}

const styles = StyleSheet.create({
  content: { gap: spacing.xl },
  hidden: { display: 'none' },
  split: { gap: spacing.sm },
  splitTitle: { paddingHorizontal: spacing.lg },
  summary: { paddingHorizontal: spacing.lg },
  share: { fontVariant: ['tabular-nums'] },
});
