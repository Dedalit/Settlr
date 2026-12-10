import { errorMessage, isApiError } from '@/features/api/errors';

export type FriendAction = 'send' | 'accept' | 'decline' | 'remove';

/**
 * What to say when a friendship change fails, chosen by the API's error `code` (its messages are
 * written for the website). Unknown codes fall back to the API's own message.
 */
export function friendErrorMessage(error: unknown, action: FriendAction, name: string): string {
  if (!isApiError(error)) return errorMessage(error);
  switch (error.code) {
    case 'request_exists':
      return `There's already a friend request between you and ${name}, or you're friends already. Pull down on Friends to refresh.`;
    case 'not_found':
      if (action === 'send') return `${name}'s account doesn't exist anymore.`;
      if (action === 'remove') return `You and ${name} aren't friends anymore.`;
      return `This request isn't there anymore. ${name} may have withdrawn it.`;
    case 'validation_failed':
      return action === 'send' ? `You can't add ${name} as a friend.` : errorMessage(error);
    default:
      return errorMessage(error);
  }
}

/** Alert titles for failed changes. */
export function friendErrorTitle(action: FriendAction): string {
  switch (action) {
    case 'send':
      return "Couldn't send the request";
    case 'accept':
      return "Couldn't accept the request";
    case 'decline':
      return "Couldn't decline the request";
    case 'remove':
      return "Couldn't remove the friend";
  }
}
