import AsyncStorage from '@react-native-async-storage/async-storage';

/**
 * Receipts used to be read by a cloud service, after asking. They're read on the device now, so the
 * answers that were stored for that go. Runs when the app starts and does nothing once they're gone.
 */
export async function forgetReceiptConsent(): Promise<void> {
  try {
    const keys = (await AsyncStorage.getAllKeys()).filter((key) => key.startsWith('settlr.receipt-consent.'));
    if (keys.length > 0) await AsyncStorage.multiRemove(keys);
  } catch {
    // Harmless leftovers; the next start tries again.
  }
}
