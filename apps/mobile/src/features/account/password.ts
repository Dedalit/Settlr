import { isAuthError } from '@supabase/supabase-js';

import { authErrorMessage } from '@/features/auth/auth-errors';
import { supabase } from '@/features/auth/supabase';

import { PasswordCheckError, changePasswordProblem } from './password-rules';

export { PasswordCheckError } from './password-rules';

// Checks that need the current password, done on the device with Supabase Auth (the API never
// sees passwords). Signing in again also refreshes the session's sign-in time, which deleting
// the account requires.

export function isWrongPassword(error: unknown): boolean {
  return (
    isAuthError(error) &&
    (error.code === 'invalid_credentials' || (error.status === 400 && /invalid login credentials/i.test(error.message)))
  );
}

/** Signs in again with the current password. Throws a PasswordCheckError when it's wrong. */
export async function confirmPassword(email: string, password: string): Promise<void> {
  if (!password) throw new PasswordCheckError('current', 'Enter your password.');
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (!error) return;
  if (isWrongPassword(error)) throw new PasswordCheckError('current', "That password isn't right.");
  throw new PasswordCheckError('form', authErrorMessage(error));
}

/** Re-checks the current password, then sets the new one. */
export async function changePassword(email: string, current: string, next: string): Promise<void> {
  const problem = changePasswordProblem(current, next);
  if (problem) throw problem;
  await confirmPassword(email, current);
  const { error } = await supabase.auth.updateUser({ password: next });
  if (error) {
    const field = error.code === 'weak_password' || error.code === 'same_password' ? 'new' : 'form';
    throw new PasswordCheckError(field, authErrorMessage(error));
  }
}
