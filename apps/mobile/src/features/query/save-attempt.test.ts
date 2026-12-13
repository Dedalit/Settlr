import { ApiError } from '@/features/api/errors';

import { createSaveAttempt, isSavedDifferently, mayBeSaved } from './save-attempt';

function setup() {
  let n = 0;
  return createSaveAttempt(() => `id-${++n}`);
}

describe('createSaveAttempt', () => {
  it('keeps its id until it starts over', () => {
    const attempt = setup();
    attempt.unconfirmed('“Dinner”, €30.00');
    expect(attempt.clientId()).toBe('id-1');
    attempt.startOver();
    expect(attempt.clientId()).toBe('id-2');
    expect(attempt.savedVersion()).toBeNull();
  });

  it('knows what was saved when only one version can have arrived', () => {
    const attempt = setup();
    expect(attempt.savedVersion()).toBeNull();
    attempt.unconfirmed('“Dinner”, €30.00');
    attempt.unconfirmed('“Dinner”, €30.00');
    expect(attempt.savedVersion()).toBe('“Dinner”, €30.00');
    attempt.unconfirmed('“Dinner”, €35.00');
    expect(attempt.savedVersion()).toBeNull();
  });
});

it('a save may have arrived when there was no answer or the server failed, not when it was refused', () => {
  for (const [code, status] of [['network', null], ['timeout', null], ['bad_response', 200], ['server_error', 500]] as const) {
    expect(mayBeSaved(new ApiError(code, status, 'x'))).toBe(true);
  }
  for (const [code, status] of [['validation_failed', 400], ['not_a_member', 403], ['client_id_conflict', 409]] as const) {
    expect(mayBeSaved(new ApiError(code, status, 'x'))).toBe(false);
  }
  expect(mayBeSaved(new Error('x'))).toBe(false);
});

it('recognises a conflict', () => {
  expect(isSavedDifferently(new ApiError('client_id_conflict', 409, 'x'))).toBe(true);
  expect(isSavedDifferently(new ApiError('validation_failed', 400, 'x'))).toBe(false);
});
