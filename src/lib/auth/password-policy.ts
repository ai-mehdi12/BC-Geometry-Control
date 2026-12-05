export const PASSWORD_MIN_LENGTH = 4

export const PASSWORD_POLICY_MESSAGE = "Password must be at least 4 characters."

/** Rules for new passwords (Add User, Reset Password). No complexity requirements. */
export function validateNewPassword(password: string): { ok: true } | { ok: false; message: string } {
  if (String(password ?? "").length < PASSWORD_MIN_LENGTH) {
    return { ok: false, message: PASSWORD_POLICY_MESSAGE }
  }
  return { ok: true }
}