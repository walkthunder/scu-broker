const PASSWORD_MIN_LENGTH = 12;
const PASSWORD_MAX_BYTES = 72;

export const PASSWORD_HELP_TEXT =
  '密码必须至少 12 位，且包含数字、字母和特殊字符（字母需同时包含大小写）';
const PASSWORD_ERROR_MESSAGE = PASSWORD_HELP_TEXT;

export function passwordValidationMessage(password) {
  if (typeof password !== 'string' || Array.from(password).length < PASSWORD_MIN_LENGTH) {
    return PASSWORD_ERROR_MESSAGE;
  }
  if (new TextEncoder().encode(password).length > PASSWORD_MAX_BYTES) {
    return PASSWORD_ERROR_MESSAGE;
  }
  if (/\s/.test(password)) return PASSWORD_ERROR_MESSAGE;
  if (!/[A-Z]/.test(password)) return PASSWORD_ERROR_MESSAGE;
  if (!/[a-z]/.test(password)) return PASSWORD_ERROR_MESSAGE;
  if (!/[0-9]/.test(password)) return PASSWORD_ERROR_MESSAGE;
  if (!/[^A-Za-z0-9]/.test(password)) return PASSWORD_ERROR_MESSAGE;
  return null;
}
