import { newPasswordProblem } from '@/features/auth/validation';

/** A password problem, with the field its message belongs to. */
export class PasswordCheckError extends Error {
  readonly field: 'current' | 'new' | 'form';
  constructor(field: 'current' | 'new' | 'form', message: string) {
    super(message);
    this.name = 'PasswordCheckError';
    this.field = field;
  }
}

/** A problem with a password change before anything is sent, or null. */
export function changePasswordProblem(current: string, next: string): PasswordCheckError | null {
  if (!current) return new PasswordCheckError('current', 'Enter your current password.');
  const problem = newPasswordProblem(next);
  if (problem) return new PasswordCheckError('new', problem);
  if (next === current) return new PasswordCheckError('new', 'Choose a password different from your current one.');
  return null;
}
