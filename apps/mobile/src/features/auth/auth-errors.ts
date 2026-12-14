import { isAuthError, isAuthRetryableFetchError } from '@supabase/supabase-js';

/** A user-facing message for a Supabase Auth error. */
export function authErrorMessage(error: unknown): string {
  if (isAuthRetryableFetchError(error)) {
    return "Couldn't reach Settlr. Check your connection and try again.";
  }
  if (!isAuthError(error)) return 'Something went wrong. Try again.';

  switch (error.code) {
    case 'invalid_credentials':
      return 'The email or password is incorrect.';
    case 'email_not_confirmed':
      return 'Confirm your email first. We can send you a new code.';
    case 'user_already_exists':
    case 'email_exists':
      return 'An account with this email already exists. Sign in instead.';
    case 'weak_password':
      return error.message || 'Choose a stronger password.';
    case 'same_password':
      return 'Choose a password different from your current one.';
    case 'otp_expired':
      return 'This code is wrong or has expired. Check it, or ask for a new one.';
    case 'over_email_send_rate_limit':
      return 'Too many emails sent. Wait a minute before asking for another code.';
    case 'over_request_rate_limit':
      return 'Too many attempts. Wait a moment and try again.';
    case 'email_address_invalid':
    case 'validation_failed':
      return 'Check the email address and try again.';
    case 'signup_disabled':
      return "New accounts can't be created right now.";
    default:
      return error.message || 'Something went wrong. Try again.';
  }
}

export function isEmailNotConfirmed(error: unknown): boolean {
  return isAuthError(error) && error.code === 'email_not_confirmed';
}
