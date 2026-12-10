import { randomUUID } from 'expo-crypto';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { AccessibilityInfo, StyleSheet, View } from 'react-native';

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
import { errorMessage, isApiError } from '@/features/api/errors';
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
import { useGroup, useGroups } from '@/features/groups/hooks';
import type { GroupDetail, GroupMemberItem } from '@/features/groups/model';
import { type Cents, formatAmountForInput, parseAmount, useMoney } from '@/features/money';
import { useIsOnline } from '@/features/query/query-client';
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
  source?: string;
  /** Opened from a group: the group is chosen and can't be changed. */
  groupId?: number | null;
}

export function AddExpenseSheet({ source, groupId: fixedGroupId = null }: AddExpenseSheetProps) {
  const [pickedGroupId, setPickedGroupId] = useState<number | null>(null);
  const groupId = fixedGroupId ?? pickedGroupId;

  if (source === 'scan') {
    return (
      <FormScreen plain testID="add-expense-sheet">
        <SheetHeader title="Scan receipt" closeTitle="Cancel" />
        <EmptyState
          icon={{ ios: 'doc.text.viewfinder', android: 'document_scanner' }}
          title="Receipt scanning"
          message="Scanning a receipt to fill in the expense comes later."
        />
      </FormScreen>
    );
  }

  return (
    <FormScreen testID="add-expense-sheet">
      <SheetHeader title="Add expense" closeTitle="Cancel" />
      {groupId === null ? (
        <GroupPicker onPick={setPickedGroupId} />
      ) : (
        <GroupExpenseForm
          // A different group starts a new form (and a new clientId).
          key={groupId}
          groupId={groupId}
          onChangeGroup={fixedGroupId === null ? () => setPickedGroupId(null) : undefined}
        />
      )}
    </FormScreen>
  );
}

/** First step when the sheet is opened from the "+" menu. */
function GroupPicker({ onPick }: { onPick: (id: number) => void }) {
  const router = useRouter();
  const groups = useGroups();
  const { format } = useMoney();

  if (groups.data === undefined) {
    return <QueryFallback query={groups} subject="your groups" loadingLabel="Loading your groups" />;
  }
  if (groups.data.length === 0) {
    return (
      <EmptyState
        icon={{ ios: 'person.3', android: 'groups' }}
        title="No groups yet"
        message="Expenses belong to a group. Create one first, then add the expense to it."
        actionTitle="Create a group"
        onAction={() => {
          router.back();
          router.push('/create-group');
        }}
      />
    );
  }
  return (
    <Section title="Choose a group">
      {groups.data.map((group) => (
        <ListRow
          key={group.id}
          title={group.name}
          subtitle={`${group.memberCount === 1 ? '1 member' : `${group.memberCount} members`} · ${format(group.totalSpent)} spent`}
          leading={<Avatar name={group.name} size={36} />}
          onPress={() => onPick(group.id)}
          accessibilityHint="Adds the expense to this group"
          testID={`pick-group-${group.id}`}
        />
      ))}
    </Section>
  );
}

function GroupExpenseForm({ groupId, onChangeGroup }: { groupId: number; onChangeGroup?: () => void }) {
  const group = useGroup(groupId);
  // Your account tells which member is you: "Paid by" defaults to you, never to someone else.
  const me = useMe();
  if (!me.data) return <QueryFallback query={me} subject="your account" loadingLabel="Loading" />;
  if (!group.data) return <QueryFallback query={group} subject="this group" loadingLabel="Loading the group" />;
  return <ExpenseForm group={group.data} onChangeGroup={onChangeGroup} />;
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

function ExpenseForm({ group, onChangeGroup }: { group: GroupDetail; onChangeGroup?: () => void }) {
  const router = useRouter();
  const online = useIsOnline();
  const { format, locale, decimalSeparator } = useMoney();
  const create = useCreateExpense();

  const members = group.members;
  const memberIds = members.map((member) => member.id);
  const me = members.find((member) => member.isMe);

  const [description, setDescription] = useState('');
  const [total, setTotal] = useState<Cents | null>(null);
  const [category, setCategory] = useState<string | null>(null);
  const [payerId, setPayerId] = useState<number | null>(null);
  // null: everyone (also members who join while the form is open).
  const [selected, setSelected] = useState<readonly number[] | null>(null);
  const [mode, setMode] = useState<SplitMode>('equal');
  const [amountTexts, setAmountTexts] = useState<Texts>({});
  const [percentTexts, setPercentTexts] = useState<Texts>({});
  const [showErrors, setShowErrors] = useState(false);
  // One id per expense: resent unchanged when saving is retried, so a request that did get
  // through isn't saved twice.
  const [clientId, setClientId] = useState(() => randomUUID());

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
    create.mutate(
      buildCreateExpenseRequest({
        description,
        total,
        payerId: payer,
        groupId: group.id,
        shares: split.shares,
        category,
        clientId,
      }),
      {
        onSuccess: () => {
          AccessibilityInfo.announceForAccessibility('Expense added');
          router.back();
        },
        onError: (error) => {
          // The id belongs to a request this account can't see anymore: the next try needs a new one.
          if (isApiError(error) && error.code === 'client_id_conflict') setClientId(randomUUID());
        },
      },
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
          title={group.name}
          subtitle="Group"
          leading={<Avatar name={group.name} size={32} />}
          value={onChangeGroup ? 'Change' : undefined}
          valueTone="tint"
          chevron={false}
          onPress={onChangeGroup}
          accessibilityLabel={`Group: ${group.name}`}
          accessibilityHint={onChangeGroup ? 'Choose another group' : undefined}
          testID="expense-group"
        />
      </Section>

      <TextField
        label="Description"
        value={description}
        onChangeText={setDescription}
        placeholder="e.g. Dinner"
        maxLength={DESCRIPTION_MAX_LENGTH}
        autoCapitalize="sentences"
        returnKeyType="next"
        error={descriptionError}
        testID="expense-description"
      />
      <AmountField label="Amount" value={total} onChange={setTotal} error={amountError} testID="expense-amount" />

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
          onSelect={(id) => setCategory(id === 'none' ? null : id)}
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

      {create.error ? (
        <Text tone="danger" accessibilityRole="alert" accessibilityLiveRegion="polite" testID="expense-error">
          {errorMessage(create.error)}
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
  member: GroupMemberItem;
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
  split: { gap: spacing.sm },
  splitTitle: { paddingHorizontal: spacing.lg },
  summary: { paddingHorizontal: spacing.lg },
  share: { fontVariant: ['tabular-nums'] },
});
