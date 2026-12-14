import { ReceiptTextError } from '../../../modules/receipt-text';
import { NOT_AVAILABLE, NOT_A_RECEIPT, scanFailure } from './failures';

it('offers another photo when that can help, and always typing it', () => {
  expect(scanFailure(new ReceiptTextError('unreadable-image')).retry).toBe('Try another photo');
  expect(scanFailure(new ReceiptTextError('failed')).retry).toBe('Try again');
  expect(scanFailure(new Error('anything')).retry).toBe('Try again');
  expect(scanFailure(new ReceiptTextError('not-available'))).toBe(NOT_AVAILABLE);
  expect(NOT_AVAILABLE.retry).toBeNull();
  for (const failure of [NOT_AVAILABLE, NOT_A_RECEIPT, scanFailure(null), scanFailure(new ReceiptTextError('unreadable-image'))]) {
    expect(failure.message).toContain('ype the expense instead');
  }
});
