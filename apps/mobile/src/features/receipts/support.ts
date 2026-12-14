import { Platform } from 'react-native';

/**
 * Receipts are read on the device, by Apple's Vision (modules/receipt-text). Android has no reader of its
 * own yet, so every way into scanning is hidden there. Once it has one, this is the only switch.
 */
export const canScanReceipts = Platform.OS === 'ios';
