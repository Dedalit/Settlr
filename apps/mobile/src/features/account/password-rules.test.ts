import { changePasswordProblem } from './password-rules';

describe('changePasswordProblem', () => {
  it('asks for the current password first', () => {
    expect(changePasswordProblem('', 'a-long-password')).toMatchObject({
      field: 'current',
      message: 'Enter your current password.',
    });
  });

  it('checks the new password', () => {
    expect(changePasswordProblem('old-password', 'short')).toMatchObject({
      field: 'new',
      message: 'Use at least 8 characters.',
    });
    expect(changePasswordProblem('same-password', 'same-password')).toMatchObject({
      field: 'new',
      message: 'Choose a password different from your current one.',
    });
  });

  it('accepts a different new password of 8 characters or more', () => {
    expect(changePasswordProblem('old-password', '12345678')).toBeNull();
  });
});
