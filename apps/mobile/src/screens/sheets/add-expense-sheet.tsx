import { useState } from 'react';

import { AmountField } from '@/components/amount-field';
import { FormScreen } from '@/components/screen';
import { SheetHeader } from '@/components/sheet-header';
import { EmptyState } from '@/components/states';
import { Text } from '@/components/text';
import { type Cents, useMoney } from '@/features/money';

// Placeholder: the full form (group, payer, split) is part of the next slice.
export function AddExpenseSheet({ source }: { source?: string }) {
  const { format } = useMoney();
  const [amount, setAmount] = useState<Cents | null>(null);
  return (
    <FormScreen plain testID="add-expense-sheet">
      <SheetHeader title={source === 'scan' ? 'Scan receipt' : 'Add expense'} closeTitle="Cancel" />
      {source === 'scan' ? (
        <EmptyState
          icon={{ ios: 'doc.text.viewfinder', android: 'document_scanner' }}
          title="Receipt scanning"
          message="Scanning a receipt to fill in the expense comes later."
        />
      ) : (
        <>
          <AmountField label="Amount" value={amount} onChange={setAmount} autoFocus />
          <Text tone="secondary">{amount === null ? 'No amount yet.' : `Amount: ${format(amount)}`}</Text>
        </>
      )}
    </FormScreen>
  );
}
