import type { ApiErrorCode } from '@settlr/api-types';

/** Codes produced by the app itself when there is no usable response. */
export type ClientErrorCode = 'network' | 'timeout' | 'aborted' | 'bad_response';

/**
 * Every code an ApiError can carry: the API's codes, the app's own, fallbacks by HTTP status
 * for responses without a code, and codes from a newer API that this version doesn't know.
 */
export type ErrorCode =
  | ApiErrorCode
  | ClientErrorCode
  | 'forbidden'
  | 'conflict'
  | 'rate_limited'
  | (string & {});

const MESSAGES: Partial<Record<string, string>> = {
  network: "You're offline or the connection dropped. Check your connection and try again.",
  timeout: 'Settlr is taking too long to answer. Try again in a moment.',
  aborted: 'The request was cancelled.',
  bad_response: 'Something went wrong on our side. Try again in a moment.',
  unauthorized: "You're signed out or your session has expired. Sign in again.",
  update_required: 'This version of Settlr is no longer supported. Update the app to continue.',
  auth_unavailable: "Couldn't check your sign-in. Try again in a moment.",
  reauthentication_required: 'For your security, sign in again to continue.',
  forbidden: "You don't have access to this.",
  not_found: "This doesn't exist anymore, or you no longer have access to it.",
  rate_limited: 'Too many requests. Wait a moment and try again.',
  server_error: 'Something went wrong on our side. Try again in a moment.',
};

/** Codes whose own message is always used, whatever the server says. */
const FIXED_MESSAGE_CODES = new Set<string>([
  'network',
  'timeout',
  'aborted',
  'bad_response',
  'unauthorized',
  'update_required',
  'auth_unavailable',
  'server_error',
]);

export function codeForStatus(status: number): ErrorCode {
  if (status === 400 || status === 422) return 'validation_failed';
  if (status === 401) return 'unauthorized';
  if (status === 403) return 'forbidden';
  if (status === 404) return 'not_found';
  if (status === 409) return 'conflict';
  if (status === 426) return 'update_required';
  if (status === 429) return 'rate_limited';
  return status >= 500 ? 'server_error' : 'validation_failed';
}

/**
 * Picks the message shown to the user. The API's own message is used for request errors
 * (e.g. "Split amounts must add up to the total"); server errors get a generic message
 * because their text can be a raw database error.
 */
export function messageFor(code: ErrorCode, status: number | null, serverMessage?: string): string {
  if (FIXED_MESSAGE_CODES.has(code)) return MESSAGES[code] ?? MESSAGES.server_error!;
  if (serverMessage && status !== null && status < 500) return serverMessage;
  return MESSAGES[code] ?? (status !== null && status >= 500 ? MESSAGES.server_error! : 'Something went wrong. Try again.');
}

export class ApiError extends Error {
  readonly code: ErrorCode;
  /** HTTP status, or null when no complete response arrived. */
  readonly status: number | null;

  constructor(code: ErrorCode, status: number | null, message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
  }

  /** Worth retrying automatically (queries only; changes are never retried automatically). */
  get retryable(): boolean {
    if (this.status === null) return this.code === 'network' || this.code === 'timeout';
    return this.status >= 500 || this.status === 429;
  }
}

export function isApiError(error: unknown): error is ApiError {
  return error instanceof ApiError;
}

/** A user-facing message for any error thrown by the API layer. */
export function errorMessage(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  return 'Something went wrong. Try again.';
}
