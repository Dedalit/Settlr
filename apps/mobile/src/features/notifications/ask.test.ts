import { QUIET_MS, createAskTimer, suggestNotifications, subscribeSuggestion } from './ask';

/** A screen that can be busy (a sheet, the keyboard), and the question asked over it. */
function screen({ allowed = true } = {}) {
  const state = { calm: true };
  const ask = jest.fn();
  const canAsk = jest.fn(async () => allowed);
  const timer = createAskTimer({ calm: () => state.calm, canAsk, ask });
  const unsubscribe = subscribeSuggestion(timer.changed);
  return { state, ask, canAsk, timer, unsubscribe };
}

const pass = (ms: number) => jest.advanceTimersByTimeAsync(ms);

let current: ReturnType<typeof screen> | undefined;
beforeEach(() => jest.useFakeTimers());
afterEach(() => {
  current?.timer.cancel();
  current?.unsubscribe();
  jest.useRealTimers();
});

it('asks nothing without a suggestion, however much happens on screen', async () => {
  current = screen();
  current.timer.changed();
  await pass(10 * QUIET_MS);
  expect(current.canAsk).not.toHaveBeenCalled();
  expect(current.ask).not.toHaveBeenCalled();
});

it('asks once, after a quiet moment', async () => {
  current = screen();
  suggestNotifications();
  await pass(QUIET_MS - 1);
  expect(current.ask).not.toHaveBeenCalled();
  await pass(1);
  expect(current.ask).toHaveBeenCalledTimes(1);
  current.timer.changed();
  await pass(10 * QUIET_MS);
  expect(current.ask).toHaveBeenCalledTimes(1);
});

it('waits while a sheet is open, and starts waiting again when it has closed', async () => {
  current = screen();
  current.state.calm = false;
  suggestNotifications();
  await pass(10 * QUIET_MS);
  expect(current.ask).not.toHaveBeenCalled();
  current.state.calm = true;
  current.timer.changed();
  await pass(QUIET_MS - 1);
  expect(current.ask).not.toHaveBeenCalled();
  await pass(1);
  expect(current.ask).toHaveBeenCalledTimes(1);
});

it('waits longer while things keep moving', async () => {
  current = screen();
  suggestNotifications();
  for (let i = 0; i < 5; i++) {
    await pass(QUIET_MS - 1);
    current.timer.changed();
  }
  expect(current.ask).not.toHaveBeenCalled();
  await pass(QUIET_MS);
  expect(current.ask).toHaveBeenCalledTimes(1);
});

it("doesn't ask over something that opened at the last moment, but after it", async () => {
  current = screen();
  let answer: (allowed: boolean) => void = () => undefined;
  current.canAsk.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
  suggestNotifications();
  await pass(QUIET_MS);
  current.state.calm = false;
  answer(true);
  await pass(QUIET_MS);
  expect(current.ask).not.toHaveBeenCalled();
  current.state.calm = true;
  current.timer.changed();
  await pass(QUIET_MS);
  expect(current.ask).toHaveBeenCalledTimes(1);
});

it("forgets the suggestion when it isn't allowed to ask, or the moment has passed", async () => {
  current = screen({ allowed: false });
  suggestNotifications();
  await pass(QUIET_MS);
  current.timer.changed();
  await pass(QUIET_MS);
  expect(current.canAsk).toHaveBeenCalledTimes(1);
  expect(current.ask).not.toHaveBeenCalled();

  current.canAsk.mockResolvedValue(true);
  suggestNotifications();
  current.timer.cancel();
  current.timer.changed();
  await pass(QUIET_MS);
  expect(current.ask).not.toHaveBeenCalled();
});
