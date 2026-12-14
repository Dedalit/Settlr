import { createTapHandler, notificationType } from './taps';

function handler(last: string | null = null) {
  const open = jest.fn();
  const saveLast = jest.fn(async () => undefined);
  return { open, saveLast, handle: createTapHandler({ loadLast: async () => last, saveLast, open }) };
}

const data = { url: '/friends/5', type: 'friend_request_accepted', notificationId: 1 };

it('opens what the notification is about', async () => {
  const { handle, open, saveLast } = handler();
  await handle({ id: 'a', opensApp: true, data });
  expect(open).toHaveBeenCalledWith({ tab: 'friends', id: 5 }, 'friend_request_accepted');
  expect(saveLast).toHaveBeenCalledWith('a');
});

it('handles a tap reported twice once', async () => {
  const { handle, open } = handler();
  await Promise.all([handle({ id: 'a', opensApp: true, data }), handle({ id: 'a', opensApp: true, data })]);
  expect(open).toHaveBeenCalledTimes(1);
});

it('ignores a tap handled before the app was closed', async () => {
  const { handle, open } = handler('a');
  await handle({ id: 'a', opensApp: true, data });
  expect(open).not.toHaveBeenCalled();
  await handle({ id: 'b', opensApp: true, data });
  expect(open).toHaveBeenCalledTimes(1);
});

it("ignores a notification's own buttons", async () => {
  const { handle, open } = handler();
  await handle({ id: 'a', opensApp: false, data });
  expect(open).not.toHaveBeenCalled();
});

it('works when the storage fails', async () => {
  const open = jest.fn();
  const broken = async () => {
    throw new Error('storage');
  };
  await createTapHandler({ loadLast: broken, saveLast: broken, open })({ id: 'a', opensApp: true, data });
  expect(open).toHaveBeenCalledTimes(1);
});

it('reads the type', () => {
  expect(notificationType(data)).toBe('friend_request_accepted');
  expect(notificationType({ type: 5 })).toBeNull();
  expect(notificationType(null)).toBeNull();
});
