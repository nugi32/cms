/** Shared password policy for both the first-admin registration form and
 *  the "add admin" form — require at least 10 characters with a mix of
 *  letters and numbers, not just length. Returns an error message, or
 *  null if the password passes. */
export function validatePasswordPolicy(password: string): string | null {
  if (password.length < 10) {
    return "Password must be at least 10 characters.";
  }
  if (!/[a-zA-Z]/.test(password) || !/[0-9]/.test(password)) {
    return "Password must include both letters and numbers.";
  }
  return null;
}
