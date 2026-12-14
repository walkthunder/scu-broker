import { config } from '../src/config/index.js';
import { passwordValidationMessage } from '../src/utils/password-policy.js';

export const seedAccountCredentials = [
  { env: 'ADMIN_PASSWORD', where: { phone: config.admin.phone }, role: 'admin' },
  { env: 'SEED_BROKER_1_PASSWORD', where: { phone: '13800000001' }, role: 'broker' },
  { env: 'SEED_BROKER_2_PASSWORD', where: { phone: '13800000002' }, role: 'broker' },
  { env: 'SEED_BROKER_3_PASSWORD', where: { phone: '13800000003' }, role: 'broker' },
  { env: 'SEED_BUYER_PASSWORD', where: { email: 'buyer@comprix.local' }, role: 'customer' },
  { env: 'SEED_SELLER_PASSWORD', where: { email: 'seller@comprix.local' }, role: 'customer' },
  { env: 'SEED_PARTNER_PASSWORD', where: { phone: '13900002001' }, role: 'partner' },
];

export function requireStrongSeedPassword(envName) {
  const password = process.env[envName] || '';
  const message = passwordValidationMessage(password);
  if (message) throw new Error(`${envName} 未配置或不符合密码规则：${message}`);
  return password;
}

export function assertUniqueSeedPasswords(passwords) {
  const entries = Object.entries(passwords);
  if (new Set(entries.map(([, password]) => password)).size !== entries.length) {
    throw new Error('预设账号密码必须彼此不同');
  }
}
