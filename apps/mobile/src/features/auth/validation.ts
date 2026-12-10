export const MIN_PASSWORD_LENGTH = 8;
export const CODE_LENGTH = 6;

export function isEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

/** A problem with a new password, or null when it's fine. The server has the final say. */
export function newPasswordProblem(password: string): string | null {
  if (password.length < MIN_PASSWORD_LENGTH) return `Use at least ${MIN_PASSWORD_LENGTH} characters.`;
  return null;
}

/** Keeps the digits of a pasted or typed code ("123 456" -> "123456"). */
export function cleanCode(value: string): string {
  return value.replace(/\D/g, '').slice(0, CODE_LENGTH);
}
