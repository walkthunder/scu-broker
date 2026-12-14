import express from 'express';
import cors from 'cors';
import path from 'path';
import { config } from './config/index.js';
import { sequelize } from './config/database.js';
import './models/index.js';
import { errorHandler } from './utils/errors.js';
import authRoutes from './routes/auth.js';
import customerRoutes from './routes/customer.js';
import adminRoutes from './routes/admin.js';
import frdRoutes from './routes/frd.js';
import auctionRoutes from './routes/auction.js';
import uploadsRoutes from './routes/uploads.js';

const app = express();
app.set('etag', false);
app.use(cors());
app.use(express.json({ limit: '2mb' }));
// 禁止 CDN/浏览器缓存 API（腾讯云等会对带 ETag 的 GET 做边缘缓存）
app.use('/api', (_req, res, next) => {
  res.setHeader('Cache-Control', 'private, no-store, no-cache, must-revalidate, max-age=0');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  next();
});
app.use('/uploads', express.static(config.uploadDir));
app.use('/uploads', uploadsRoutes);

app.get('/api/health', (_req, res) => {
  res.json({ code: 0, message: 'ok', data: { service: 'comprix-api' } });
});

app.use('/api', authRoutes);
app.use('/api/uploads', uploadsRoutes);
app.use('/api/customer', customerRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/frd', frdRoutes);
app.use('/api/auction', auctionRoutes);

app.use(errorHandler);

async function ensureDealFeedOrderIdNullable() {
  try {
    const [rows] = await sequelize.query(
      `SELECT COLUMN_NAME, IS_NULLABLE FROM INFORMATION_SCHEMA.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'deal_feeds' AND COLUMN_NAME = 'order_id'`,
    );
    if (rows?.[0]?.IS_NULLABLE === 'NO') {
      const [fks] = await sequelize.query(
        `SELECT CONSTRAINT_NAME FROM INFORMATION_SCHEMA.KEY_COLUMN_USAGE
         WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'deal_feeds'
           AND COLUMN_NAME = 'order_id' AND REFERENCED_TABLE_NAME IS NOT NULL`,
      );
      for (const fk of fks || []) {
        await sequelize.query(
          `ALTER TABLE \`deal_feeds\` DROP FOREIGN KEY \`${fk.CONSTRAINT_NAME}\``,
        );
      }
      await sequelize.query(
        'ALTER TABLE `deal_feeds` MODIFY COLUMN `order_id` INT UNSIGNED NULL',
      );
    }
  } catch {
    /* table may not exist yet; sync will create */
  }
}

async function ensureOtpCodesEmailSchema() {
  try {
    const [cols] = await sequelize.query(
      `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'otp_codes'`,
    );
    const names = new Set((cols || []).map((c) => c.COLUMN_NAME));
    if (names.has('phone') && !names.has('email')) {
      await sequelize.query('DROP TABLE IF EXISTS `otp_codes`');
    }
  } catch {
    /* ignore */
  }
}

async function ensureForwardDeliveryPendingStatus() {
  try {
    await sequelize.query(
      "ALTER TABLE `forward_contracts` MODIFY COLUMN `status` ENUM('draft','pending_confirm','open','delivery_pending','settled','delivered','cancelled') NOT NULL DEFAULT 'pending_confirm'",
    );
  } catch {
    /* sync alter may handle */
  }
}

async function ensureDeliveryOrderContractNullable() {
  try {
    const [fks] = await sequelize.query(
      `SELECT CONSTRAINT_NAME FROM INFORMATION_SCHEMA.KEY_COLUMN_USAGE
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'delivery_orders'
         AND COLUMN_NAME = 'contract_id' AND REFERENCED_TABLE_NAME IS NOT NULL`,
    );
    for (const fk of fks || []) {
      await sequelize.query(
        `ALTER TABLE \`delivery_orders\` DROP FOREIGN KEY \`${fk.CONSTRAINT_NAME}\``,
      );
    }
    const [rows] = await sequelize.query(
      `SELECT COLUMN_NAME, IS_NULLABLE FROM INFORMATION_SCHEMA.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'delivery_orders' AND COLUMN_NAME = 'contract_id'`,
    );
    if (rows?.[0] && rows[0].IS_NULLABLE === 'NO') {
      await sequelize.query(
        'ALTER TABLE `delivery_orders` MODIFY COLUMN `contract_id` INT UNSIGNED NULL',
      );
    }
  } catch {
    /* ignore */
  }
}

/** 存量库补列（默认 sync 不加列）；仅 ADD，不 alter 整表 */
async function ensureColumn(table, column, addSql) {
  try {
    const [rows] = await sequelize.query(
      `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
      { replacements: [table, column] },
    );
    if (rows?.length) return;
    await sequelize.query(`ALTER TABLE \`${table}\` ADD COLUMN ${addSql}`);
    console.log(`[schema] added ${table}.${column}`);
  } catch (e) {
    console.warn(`[schema] ensure ${table}.${column}:`, e.message);
  }
}

async function dropColumnIfExists(table, column) {
  const [rows] = await sequelize.query(
    `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
    { replacements: [table, column] },
  );
  if (!rows?.length) return;

  try {
    await sequelize.query(`ALTER TABLE \`${table}\` DROP COLUMN \`${column}\``);
    console.log(`[schema] dropped ${table}.${column}`);
  } catch (error) {
    const [remaining] = await sequelize.query(
      `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
      { replacements: [table, column] },
    );
    if (remaining?.length) throw error;
  }
}

async function ensureModifyColumn(table, column, modifySql) {
  try {
    await sequelize.query(`ALTER TABLE \`${table}\` MODIFY COLUMN ${modifySql}`);
    console.log(`[schema] modified ${table}.${column}`);
  } catch (e) {
    console.warn(`[schema] modify ${table}.${column}:`, e.message);
  }
}

async function ensureFrdColumns() {
  await ensureColumn(
    'users',
    'source',
    "`source` ENUM('friend','partner','sales','event','other') NULL",
  );
  await ensureColumn(
    'users',
    'blacklisted',
    '`blacklisted` TINYINT(1) NOT NULL DEFAULT 0',
  );
  await ensureColumn(
    'users',
    'deleted_at',
    '`deleted_at` DATETIME NULL',
  );
  await ensureColumn('users', 'supplier_id', '`supplier_id` INT UNSIGNED NULL');
  // 存量 ENUM 无 partner 时登录/伙伴账号会失败
  await ensureModifyColumn(
    'users',
    'role',
    "`role` ENUM('customer','broker','admin','partner') NOT NULL DEFAULT 'customer'",
  );
  await ensureColumn(
    'rfqs',
    'region',
    "`region` VARCHAR(32) NOT NULL DEFAULT 'shanghai'",
  );
  await ensureColumn(
    'price_indices',
    'region',
    "`region` VARCHAR(32) NOT NULL DEFAULT 'shanghai'",
  );
  await ensureColumn(
    'index_prints',
    'sample_count',
    '`sample_count` INT UNSIGNED NULL',
  );
  await ensureColumn(
    'index_prints',
    'is_reference',
    '`is_reference` TINYINT(1) NOT NULL DEFAULT 0',
  );
  await ensureColumn(
    'index_prints',
    'calculated_by',
    '`calculated_by` INT UNSIGNED NULL',
  );
  await ensureColumn(
    'index_prints',
    'reviewed_by',
    '`reviewed_by` INT UNSIGNED NULL',
  );
  await ensureModifyColumn(
    'index_prints',
    'source',
    "`source` ENUM('price_mid','manual','engine','reference') NOT NULL DEFAULT 'price_mid'",
  );
  await ensureColumn(
    'reference_prices',
    'region',
    "`region` VARCHAR(32) NOT NULL DEFAULT 'shanghai'",
  );
  await ensureColumn(
    'forward_contracts',
    'region',
    "`region` VARCHAR(32) NOT NULL DEFAULT 'shanghai'",
  );
  await ensureColumn(
    'forward_contracts',
    'contract_code',
    '`contract_code` VARCHAR(64) NULL',
  );
  await ensureColumn(
    'forward_contracts',
    'delivery_month',
    '`delivery_month` VARCHAR(7) NULL',
  );
  await ensureColumn(
    'forward_contracts',
    'basis_rate',
    '`basis_rate` DECIMAL(8,2) NULL DEFAULT -20',
  );
  await ensureColumn(
    'forward_contracts',
    'spot_ref_at_open',
    '`spot_ref_at_open` DECIMAL(14,2) NULL',
  );
  await ensureColumn(
    'forward_contracts',
    'margin_initial_pct',
    '`margin_initial_pct` DECIMAL(8,2) NULL DEFAULT 15',
  );
  await ensureColumn(
    'forward_contracts',
    'margin_maintain_pct',
    '`margin_maintain_pct` DECIMAL(8,2) NULL DEFAULT 8',
  );
  await ensureColumn(
    'forward_contracts',
    'margin_frozen',
    '`margin_frozen` DECIMAL(16,2) NULL DEFAULT 0',
  );
  await ensureColumn(
    'forward_contracts',
    'delivery_intent',
    "`delivery_intent` ENUM('unset','cash','physical') NOT NULL DEFAULT 'unset'",
  );
  await ensureColumn(
    'delivery_orders',
    'right_contract_id',
    '`right_contract_id` INT UNSIGNED NULL',
  );
  await ensureColumn(
    'delivery_orders',
    'spot_fill_id',
    '`spot_fill_id` INT UNSIGNED NULL',
  );
  await ensureColumn(
    'spot_book_orders',
    'capacity_held',
    '`capacity_held` TINYINT(1) NOT NULL DEFAULT 0',
  );
  await ensureColumn(
    'partner_capacities',
    'quote_bid',
    '`quote_bid` DECIMAL(14,4) NULL',
  );
  await ensureColumn(
    'partner_capacities',
    'quote_ask',
    '`quote_ask` DECIMAL(14,4) NULL',
  );
  await ensureModifyColumn(
    'delivery_orders',
    'status',
    "`status` ENUM('pending','approved','in_delivery','done','rejected','reconciled','dispute') NOT NULL DEFAULT 'pending'",
  );
  await ensureModifyColumn(
    'ledger_entries',
    'type',
    "`type` ENUM('deposit','withdraw','margin_freeze','margin_release','premium','settle','payout','penalty','partner_pay') NOT NULL",
  );
}

/** 依赖 sequelize.sync 已建表后的约束 */
async function ensureFrdPostSync() {
  try {
    const [idx] = await sequelize.query(
      `SELECT INDEX_NAME FROM INFORMATION_SCHEMA.STATISTICS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'mtm_statements'
         AND INDEX_NAME = 'uniq_mtm_user_date_ref'`,
    );
    if (!idx?.length) {
      await sequelize.query(
        'CREATE UNIQUE INDEX `uniq_mtm_user_date_ref` ON `mtm_statements` (`user_id`,`date`,`ref_type`,`ref_id`)',
      );
    }
  } catch (e) {
    console.warn('[schema] mtm unique:', e.message);
  }
}

/** Sequelize alter:true 会在 MySQL 上反复叠加 UNIQUE/INDEX，超过 64 后启动失败 */
async function pruneDuplicateUserPhoneIndexes() {
  try {
    const [idxs] = await sequelize.query(
      `SELECT INDEX_NAME FROM INFORMATION_SCHEMA.STATISTICS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'phone'
         AND NON_UNIQUE = 0 AND INDEX_NAME != 'PRIMARY'`,
    );
    const names = [...new Set((idxs || []).map((r) => r.INDEX_NAME))];
    // 保留一个 phone 唯一索引，丢掉 alter 堆积的副本
    for (const name of names.slice(1)) {
      await sequelize.query(`ALTER TABLE \`users\` DROP INDEX \`${name}\``);
    }
  } catch {
    /* ignore */
  }
}

async function start() {
  await sequelize.authenticate();
  await ensureDealFeedOrderIdNullable();
  await ensureOtpCodesEmailSchema();
  await ensureForwardDeliveryPendingStatus();
  await ensureDeliveryOrderContractNullable();
  await pruneDuplicateUserPhoneIndexes();
  // 先补已有表缺列，再 sync：否则会按模型建含新列的 UNIQUE，而列尚不存在
  await ensureFrdColumns();
  await ensureColumn(
    'users',
    'customer_company_id',
    '`customer_company_id` INT UNSIGNED NULL',
  );
  await ensureColumn(
    'customer_companies',
    'deleted_at',
    '`deleted_at` DATETIME NULL',
  );
  await ensureColumn(
    'suppliers',
    'settlement_unit_price',
    '`settlement_unit_price` DECIMAL(14,4) NULL',
  );
  await ensureColumn(
    'suppliers',
    'deleted_at',
    '`deleted_at` DATETIME NULL',
  );
  await ensureColumn(
    'suppliers',
    'status',
    "`status` ENUM('active','inactive') NOT NULL DEFAULT 'active'",
  );
  await ensureColumn(
    'listing_platforms',
    'deleted_at',
    '`deleted_at` DATETIME NULL',
  );
  await ensureColumn(
    'auction_deals',
    'started_at',
    '`started_at` DATETIME NULL',
  );
  await ensureColumn(
    'auction_deals',
    'customer_company_id',
    '`customer_company_id` INT UNSIGNED NULL',
  );
  await ensureColumn(
    'auction_deals',
    'listing_platform_id',
    '`listing_platform_id` INT UNSIGNED NULL',
  );
  await ensureColumn(
    'auction_deals',
    'auction_method',
    "`auction_method` ENUM('总价拍卖','单价拍卖') NULL",
  );
  await ensureColumn(
    'auction_deals',
    'usage_period_months',
    '`usage_period_months` INT UNSIGNED NULL',
  );
  await dropColumnIfExists('auction_deals', 'card_model');
  await ensureModifyColumn(
    'auction_deals',
    'customer_user_id',
    '`customer_user_id` INT UNSIGNED NULL',
  );
  await ensureColumn('auction_deals', 'cancelled_at', '`cancelled_at` DATETIME NULL');
  await ensureColumn('auction_deals', 'refunded_at', '`refunded_at` DATETIME NULL');
  await ensureColumn('auction_deals', 'disputed_at', '`disputed_at` DATETIME NULL');
  // 默认不 alter：避免 FK/UNIQUE 无限叠加。需要改表时用 npm run db:sync 或 DB_SYNC_ALTER=1
  const alter = process.env.DB_SYNC_ALTER === '1';
  await sequelize.sync(alter ? { alter: true } : undefined);
  await ensureFrdPostSync();
  const { Listing } = await import('./models/index.js');
  const listingCount = await Listing.count();
  if (listingCount === 0) {
    console.log('[seed-listings] no listings found; initializing sample listings');
    const { execFileSync } = await import('node:child_process');
    const { fileURLToPath } = await import('node:url');
    const { dirname, join } = await import('node:path');
    const scriptsDir = dirname(fileURLToPath(import.meta.url));
    execFileSync(process.execPath, [join(scriptsDir, '../scripts/seed-listings.js')], {
      stdio: 'inherit',
      env: process.env,
    });
  }
  const { startFrdScheduler } = await import('./jobs/scheduler.js');
  startFrdScheduler();
  // 日切后自动补齐今日行情，避免大厅空价
  setTimeout(async () => {
    try {
      const { ensureMarketDay } = await import('./services/ensure-market-day.js');
      const r = await ensureMarketDay();
      console.log('[market-day]', JSON.stringify(r));
    } catch (e) {
      console.warn('[market-day]', e?.message || e);
    }
  }, 2_000);
  app.listen(config.port, () => {
    console.log(`CompriX API listening on :${config.port}`);
  });
}

start().catch((err) => {
  console.error('Failed to start API', err);
  process.exit(1);
});
