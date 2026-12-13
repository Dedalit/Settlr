// Saving money (an expense, a payment) when the connection drops before the answer arrives: the
// request may or may not have been saved. The form resends the same `clientId`, and the API then
//   - answers as the first time when nothing was changed (nothing is saved twice),
//   - saves the changed version when the first one never arrived,
//   - refuses a changed version with `client_id_conflict` when the first one was saved. The person
//     has to hear that and decide: their changes aren't saved, and saving them too counts twice.

import { isApiError } from '@/features/api/errors';

export interface SaveAttempt {
  /** One id per thing the person saves, whatever they change in the form before it's saved. */
  clientId: () => string;
  /** A save whose answer never came; `version` says in words what was sent. */
  unconfirmed: (version: string) => void;
  /** What was saved when the API reports a conflict; null when it could be one of several versions. */
  savedVersion: () => string | null;
  /** From now on it's something new: the next save counts on its own. */
  startOver: () => void;
}

export function createSaveAttempt(newId: () => string): SaveAttempt {
  let id = newId();
  let versions: string[] = [];
  return {
    clientId: () => id,
    unconfirmed: (version) => {
      versions.push(version);
    },
    savedVersion: () => (new Set(versions).size === 1 ? versions[0]! : null),
    startOver: () => {
      id = newId();
      versions = [];
    },
  };
}

/** True when the request may have been saved although it failed: no answer, or not from the API. */
export function mayBeSaved(error: unknown): boolean {
  return isApiError(error) && (error.status === null || error.status >= 500 || error.code === 'bad_response');
}

/** The first version was saved, and this one wasn't because it's different. */
export function isSavedDifferently(error: unknown): boolean {
  return isApiError(error) && error.code === 'client_id_conflict';
}
