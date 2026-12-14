import AsyncStorage from '@react-native-async-storage/async-storage';

import { forgetReceiptConsent } from './forget-consent';

jest.mock('@react-native-async-storage/async-storage', () => ({ getAllKeys: jest.fn(), multiRemove: jest.fn() }));

const storage = jest.mocked(AsyncStorage);

it('removes the old answers of every account and nothing else', async () => {
  storage.getAllKeys.mockResolvedValue(['settlr.receipt-consent.v1.abc', 'settlr.session', 'settlr.receipt-consent.v1.def']);
  await forgetReceiptConsent();
  expect(storage.multiRemove).toHaveBeenCalledWith(['settlr.receipt-consent.v1.abc', 'settlr.receipt-consent.v1.def']);
});

it('does nothing when there are none, and never throws', async () => {
  storage.multiRemove.mockClear();
  storage.getAllKeys.mockResolvedValue(['settlr.session']);
  await forgetReceiptConsent();
  expect(storage.multiRemove).not.toHaveBeenCalled();
  storage.getAllKeys.mockRejectedValue(new Error('disk'));
  await expect(forgetReceiptConsent()).resolves.toBeUndefined();
});
