import { useMoney } from '@/features/money';
import { type ReceiptPrefill, noteText } from '@/features/receipts/prefill';

import { NoticeBox } from './notice-box';

export interface ReceiptNoteProps {
  receipt: ReceiptPrefill;
  /** Before the form is on screen: also say what was read. */
  withSummary?: boolean;
}

/** Over the expense form: these values come from a receipt, please check them. */
export function ReceiptNote({ receipt, withSummary = false }: ReceiptNoteProps) {
  const { format, locale } = useMoney();
  const foreign = receipt.notes.find((note) => note.kind === 'not-euros');
  const others = receipt.notes.filter((note) => note !== foreign).map((note) => noteText(note, locale));
  const summary = [receipt.description, receipt.total === null ? null : format(receipt.total)].filter(Boolean).join(', ');
  return (
    <>
      {foreign ? (
        <NoticeBox
          tone="warning"
          icon={{ ios: 'exclamationmark.triangle.fill', android: 'warning' }}
          title="This receipt isn't in euros"
          lines={[noteText(foreign, locale)]}
          testID="receipt-not-euros"
        />
      ) : null}
      <NoticeBox
        tone="info"
        icon={{ ios: 'doc.text.viewfinder', android: 'document_scanner' }}
        title={withSummary && summary ? summary : 'Read from your receipt'}
        lines={[withSummary ? 'Read from your receipt. Now choose who shares it.' : 'Check the details before saving.', ...others]}
        testID="receipt-note"
      />
    </>
  );
}
