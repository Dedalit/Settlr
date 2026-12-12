import { NO_DATA, messageTimeline } from './model';
import { hasWidget, writeWidget } from './native.ios';

const mockUpdateTimeline = jest.fn();
let mockHasModule = true;
let mockLoaded = 0;

jest.mock('expo', () => ({
  requireOptionalNativeModule: (name: string) => (name === 'ExpoWidgets' && mockHasModule ? {} : null),
}));

jest.mock('@/widgets/balance-widget', () => {
  mockLoaded += 1;
  return { default: { updateTimeline: mockUpdateTimeline } };
});

const entries = messageTimeline(NO_DATA, 0);

it('never loads the widget in an app built without it', () => {
  mockHasModule = false;
  expect(hasWidget()).toBe(false);
  writeWidget(entries);
  expect(mockLoaded).toBe(0);
  expect(mockUpdateTimeline).not.toHaveBeenCalled();
});

it('replaces the widget’s timeline', () => {
  mockHasModule = true;
  expect(hasWidget()).toBe(true);
  writeWidget(entries);
  expect(mockUpdateTimeline).toHaveBeenCalledWith(entries);
});
