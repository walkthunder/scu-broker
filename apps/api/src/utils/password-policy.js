import { randomInt } from 'node:crypto';

export const PASSWORD_MIN_LENGTH = 12;
export const PASSWORD_MAX_BYTES = 72;
export const PASSWORD_POLICY_MESSAGE =
  '密码必须至少 12 位，且包含数字、字母和特殊字符（字母需同时包含大小写）';

const PASSWORD_GROUPS = {
  uppercase: 'ABCDEFGHJKLMNPQRSTUVWXYZ',
  lowercase: 'abcdefghijkmnopqrstuvwxyz',
  digits: '23456789',
  symbols: '!@#$%^&*()-_=+[]{}:,.?',
};
const PASSWORD_CHARACTERS = Object.values(PASSWORD_GROUPS).join('');

export function passwordValidationMessage(password) {
  if (typeof password !== 'string' || Array.from(password).length < PASSWORD_MIN_LENGTH) {
    return PASSWORD_POLICY_MESSAGE;
  }
  if (Buffer.byteLength(password, 'utf8') > PASSWORD_MAX_BYTES) {
    return PASSWORD_POLICY_MESSAGE;
  }
  if (/\s/.test(password)) return PASSWORD_POLICY_MESSAGE;
  if (!/[A-Z]/.test(password)) return PASSWORD_POLICY_MESSAGE;
  if (!/[a-z]/.test(password)) return PASSWORD_POLICY_MESSAGE;
  if (!/[0-9]/.test(password)) return PASSWORD_POLICY_MESSAGE;
  if (!/[^A-Za-z0-9]/.test(password)) return PASSWORD_POLICY_MESSAGE;
  return null;
}

export function generateStrongPassword(length = 20) {
  if (length < PASSWORD_MIN_LENGTH || length > PASSWORD_MAX_BYTES) {
    throw new RangeError(`密码长度必须在 ${PASSWORD_MIN_LENGTH} 到 ${PASSWORD_MAX_BYTES} 之间`);
  }

  const characters = Object.values(PASSWORD_GROUPS)
    .map((group) => group[randomInt(group.length)]);
  while (characters.length < length) {
    characters.push(PASSWORD_CHARACTERS[randomInt(PASSWORD_CHARACTERS.length)]);
  }
  for (let index = characters.length - 1; index > 0; index -= 1) {
    const swapIndex = randomInt(index + 1);
    [characters[index], characters[swapIndex]] = [characters[swapIndex], characters[index]];
  }

  return characters.join('');
}
