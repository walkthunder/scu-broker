import bcrypt from 'bcryptjs';
import { sequelize } from '../src/config/database.js';
import { User } from '../src/models/index.js';
import {
  assertUniqueSeedPasswords,
  seedAccountCredentials,
  requireStrongSeedPassword,
} from './seed-account-credentials.js';

async function rotateSeedPasswords() {
  const passwords = Object.fromEntries(
    seedAccountCredentials.map((account) => [
      account.env,
      requireStrongSeedPassword(account.env),
    ]),
  );
  assertUniqueSeedPasswords(passwords);
  const credentials = seedAccountCredentials.map((account) => ({
    ...account,
    password: passwords[account.env],
  }));
  await sequelize.authenticate();
  const transaction = await sequelize.transaction();

  try {
    for (const account of credentials) {
      const user = await User.findOne({
        where: { ...account.where, role: account.role, deleted_at: null },
        transaction,
        lock: transaction.LOCK.UPDATE,
      });
      if (!user) {
        throw new Error(`找不到有效的预设账号，无法轮换 ${account.env}`);
      }
      user.password_hash = await bcrypt.hash(account.password, 10);
      await user.save({ transaction });
    }
    await transaction.commit();
    console.log(`已轮换 ${credentials.length} 个预设账号密码；密码未输出。`);
  } catch (error) {
    if (!transaction.finished) {
      try {
        await transaction.rollback();
      } catch (rollbackError) {
        console.error('[rotate-seed-passwords] rollback failed:', rollbackError.message);
      }
    }
    throw error;
  } finally {
    await sequelize.close();
  }
}

rotateSeedPasswords().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
