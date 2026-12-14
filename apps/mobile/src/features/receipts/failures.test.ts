import { ApiError } from '@/features/api/errors';

import { scanFailure } from './failures';

const failure = (code: string, status: number | null = 400) => scanFailure(new ApiError(code, status, 'server text'));

it.each([
  ['receipt_unreadable', "Couldn't read the receipt", 'new-photo'],
  ['unsupported_image_type', "Couldn't use that photo", 'new-photo'],
  ['invalid_request', "Couldn't use that photo", 'new-photo'],
  ['image_too_large', 'That photo is too large', 'new-photo'],
  ['rate_limited', 'Too many scans in a row', 'same-photo'],
  ['quota_exceeded', 'No scans left today', 'none'],
  ['scanning_failed', "Couldn't read the receipt", 'same-photo'],
  ['scanning_unavailable', "Scanning isn't available", 'none'],
  ['network', 'No connection', 'same-photo'],
  ['timeout', 'This is taking too long', 'same-photo'],
  ['unauthorized', "You're signed out", 'none'],
])('%s is "%s" (%s)', (code, title, retry) => {
  expect(failure(code)).toMatchObject({ title, retry });
});

it('tells the minute limit and the day limit apart', () => {
  expect(failure('rate_limited', 429).message).toContain('Wait a minute');
  expect(failure('quota_exceeded', 429).message).toContain('tomorrow');
});

it('never shows raw server text or codes', () => {
  for (const code of ['server_error', 'some_future_code', 'bad_response', 'toString']) {
    expect(failure(code, 500)).toMatchObject({ title: "Couldn't read the receipt", retry: 'same-photo' });
  }
  expect(scanFailure(new Error('boom')).message).not.toContain('boom');
});

it('always says that typing is possible, except when signed out', () => {
  for (const code of ['receipt_unreadable', 'rate_limited', 'quota_exceeded', 'scanning_unavailable', 'network', 'x']) {
    expect(failure(code).message).toMatch(/type (the|this) expense instead/i);
  }
});
