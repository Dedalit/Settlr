import { ASK_AGAIN_AFTER_MS, NEVER_ASKED, parseAskHistory, permissionState, shouldAsk } from './ask-policy';

const NOW = Date.UTC(2026, 11, 11);

describe('shouldAsk', () => {
  it('asks someone who was never asked', () => {
    expect(shouldAsk('askable', NEVER_ASKED, NOW)).toBe(true);
  });

  it.each(['unknown', 'on', 'blocked'] as const)('never asks when the permission is %s', (permission) => {
    expect(shouldAsk(permission, NEVER_ASKED, NOW)).toBe(false);
  });

  it('waits 30 days after "Not now"', () => {
    const history = { count: 1, lastAt: NOW, systemAsked: false };
    expect(shouldAsk('askable', history, NOW)).toBe(false);
    expect(shouldAsk('askable', history, NOW + ASK_AGAIN_AFTER_MS - 1)).toBe(false);
    expect(shouldAsk('askable', history, NOW + ASK_AGAIN_AFTER_MS)).toBe(true);
  });

  it("doesn't ask earlier because the clock went back", () => {
    expect(shouldAsk('askable', { count: 1, lastAt: NOW, systemAsked: false }, NOW - 2 * ASK_AGAIN_AFTER_MS)).toBe(false);
  });

  it('asks twice at most', () => {
    expect(shouldAsk('askable', { count: 2, lastAt: NOW, systemAsked: false }, NOW + 10 * ASK_AGAIN_AFTER_MS)).toBe(false);
  });

  it("never asks again once the system's question was shown", () => {
    expect(shouldAsk('askable', { count: 1, lastAt: NOW, systemAsked: true }, NOW + 10 * ASK_AGAIN_AFTER_MS)).toBe(false);
  });
});

describe('permissionState', () => {
  const answer = (granted: boolean, status: string, canAskAgain: boolean) => ({ granted, status, canAskAgain });

  it('reads iOS', () => {
    expect(permissionState(answer(false, 'undetermined', true), 'ios')).toBe('askable');
    expect(permissionState(answer(true, 'granted', true), 'ios')).toBe('on');
    expect(permissionState(answer(false, 'denied', false), 'ios')).toBe('blocked');
    expect(permissionState({ ...answer(false, 'undetermined', true), ios: { status: 3 } }, 'ios')).toBe('on');
  });

  it('reads Android, which says "denied" before anyone was asked', () => {
    expect(permissionState(answer(false, 'denied', true), 'android')).toBe('askable');
    expect(permissionState(answer(false, 'denied', false), 'android')).toBe('blocked');
    expect(permissionState(answer(true, 'granted', true), 'android')).toBe('on');
    // Switched off in the system settings: asking wouldn't show anything.
    expect(permissionState(answer(true, 'denied', true), 'android')).toBe('blocked');
  });
});

describe('parseAskHistory', () => {
  it('reads what was stored', () => {
    const history = { count: 2, lastAt: NOW, systemAsked: true };
    expect(parseAskHistory(JSON.stringify(history))).toEqual(history);
  });

  it.each([null, '', 'nonsense', '[]', '5', '{"count":"2","lastAt":"x"}'])('treats %p as never asked', (text) => {
    expect(parseAskHistory(text)).toEqual(NEVER_ASKED);
  });
});
