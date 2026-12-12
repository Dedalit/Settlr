import { Alert } from 'react-native';

import { ListRow } from '@/components/section';
import { useReceiptConsent } from '@/features/receipts/use-receipt-scan';

/** In the Account sheet: whether receipt photos may be sent, and taking that back. */
export function ReceiptScanningRow() {
  const { agreed, withdraw } = useReceiptConsent();

  function confirm() {
    Alert.alert(
      'Stop sending receipt photos?',
      'Settlr asks for your permission again the next time you scan a receipt.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Withdraw permission',
          style: 'destructive',
          onPress: () => {
            withdraw().catch(() =>
              Alert.alert("Couldn't save your choice", 'Receipt scanning is still allowed. Try again.'),
            );
          },
        },
      ],
    );
  }

  return (
    <ListRow
      title="Receipt scanning"
      value={agreed === null ? '…' : agreed ? 'Allowed' : 'Asks first'}
      onPress={agreed ? confirm : undefined}
      accessibilityHint={agreed ? 'Withdraws your permission to send receipt photos' : undefined}
      testID="account-receipt-scanning"
    />
  );
}
