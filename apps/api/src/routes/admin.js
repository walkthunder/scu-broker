import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { Op, fn, col } from 'sequelize';
import { sequelize } from '../config/database.js';
import {
  User,
  CustomerCompany,
  Sku,
  Supplier,
  ReferencePrice,
  Rfq,
  Quote,
  Order,
  OrderLog,
  Payment,
  Attachment,
  Announcement,
  IndexPrint,
} from '../models/index.js';
import { authRequired, requireRoles } from '../middleware/auth.js';
import { upload, publicUploadPath } from '../middleware/upload.js';
import { deleteObject, uploadObject } from '../services/oss-storage.js';
import { AppError, ok } from '../utils/errors.js';
import { notifyCustomerQuote } from '../services/notify.js';
import {
  assertOrderTransition,
  ORDER_STATUS_TIMESTAMPS,
} from '../services/order-state.js';
import forwardsRoutes from './admin-forwards.js';
import listingsRoutes from './admin-listings.js';
import { dashboardForwardStats } from '../services/forward-settle.js';
import { todayShanghai } from '../utils/market.js';
import { expirePendingQuotes, ensureDealFeedDraft } from '../services/deal-feed.js';
import { DealFeed } from '../models/index.js';
import accountRoutes from './admin-accounts.js';
import { passwordValidationMessage } from '../utils/password-policy.js';

const router = Router();
const staff = [authRequired, requireRoles('broker', 'admin')];

function customerAccountView(user) {
  return {
    id: user.id,
    name: user.name,
    company_name: user.company_name,
    email: user.email,
    phone: user.phone,
    role: user.role,
    blacklisted: user.blacklisted,
    customer_company_id: user.customer_company_id,
  };
}

function supplierAccountView(user) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    phone: user.phone,
    role: user.role,
    blacklisted: user.blacklisted,
    supplier_id: user.supplier_id,
  };
}

function normalizeCustomerCompany(body = {}) {
  const name = String(body.name || '').trim();
  if (!name) throw new AppError('客户名称必填');
  const credit_code = String(body.credit_code || '').trim().toUpperCase() || null;
  if (credit_code && !/^[0-9A-Z]{18}$/.test(credit_code)) {
    throw new AppError('统一社会信用代码须为 18 位字母或数字');
  }
  return {
    name,
    credit_code,
    contact_name: String(body.contact_name || '').trim() || null,
    contact_phone: String(body.contact_phone || '').trim() || null,
  };
}

function normalizedNameKey(name) {
  return String(name || '').trim().toLowerCase();
}

async function assertUniqueName(Model, name, label, { excludeId, transaction } = {}) {
  const conditions = [
    sequelize.where(fn('LOWER', fn('TRIM', col('name'))), normalizedNameKey(name)),
  ];
  if (excludeId != null) conditions.push({ id: { [Op.ne]: excludeId } });
  const existing = await Model.findOne({
    where: { [Op.and]: conditions },
    transaction,
  });
  if (existing) throw new AppError(`${label}名称已存在`);
}

function supplierSettlementPrice(value) {
  if (value == null || value === '') return null;
  const raw = String(value).trim().replaceAll(',', '');
  if (!/^\d{1,10}(?:\.\d{1,4})?$/.test(raw)) {
    throw new AppError('结算单价须为非负数，最多 4 位小数');
  }
  return raw;
}

// —— Dashboard ——
router.get('/dashboard', ...staff, async (_req, res, next) => {
  try {
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    const monthStart = new Date();
    monthStart.setDate(1);
    monthStart.setHours(0, 0, 0, 0);

    const [todayRfqs, pendingRfqs, monthOrders, monthSum] = await Promise.all([
      Rfq.count({ where: { created_at: { [Op.gte]: todayStart } } }),
      Rfq.count({ where: { status: 'pending' } }),
      Order.count({
        where: {
          status: { [Op.notIn]: ['已取消'] },
          created_at: { [Op.gte]: monthStart },
        },
      }),
      Order.findOne({
        attributes: [[fn('COALESCE', fn('SUM', col('price')), 0), 'total']],
        where: {
          status: { [Op.in]: ['已完成', '待结算', '待验收', '待交付', '待签约'] },
          created_at: { [Op.gte]: monthStart },
        },
        raw: true,
      }),
    ]);

    const recentPending = await Rfq.findAll({
      where: { status: 'pending' },
      include: [
        { model: Sku, as: 'sku' },
        { model: User, as: 'customer', attributes: ['id', 'name', 'company_name', 'phone'] },
      ],
      order: [['id', 'DESC']],
      limit: 5,
    });

    const fwd = await dashboardForwardStats();
    const settled_contracts = fwd.settled_contracts;
    const pending_confirms = fwd.pending_confirms;
    const delivered_contracts = fwd.delivered_contracts || 0;
    const physical_ratio_pct = fwd.physical_ratio_pct || 0;
    const pending_index_prints = await IndexPrint.count({
      where: {
        date: todayShanghai(),
        status: { [Op.in]: ['draft', 'pending_review'] },
      },
    });

    ok(res, {
      today_rfqs: todayRfqs,
      pending_rfqs: pendingRfqs,
      month_orders: monthOrders,
      month_amount: Number(monthSum?.total || 0),
      recent_pending: recentPending,
      settled_contracts,
      pending_confirms,
      pending_index_prints,
      delivered_contracts,
      physical_ratio_pct,
    });
  } catch (e) {
    next(e);
  }
});

// —— Brokers list for assign ——
router.get('/brokers', ...staff, async (_req, res, next) => {
  try {
    const list = await User.findAll({
      where: { role: { [Op.in]: ['broker', 'admin'] }, deleted_at: null },
      attributes: ['id', 'name', 'phone', 'role'],
      order: [['id', 'ASC']],
    });
    ok(res, list);
  } catch (e) {
    next(e);
  }
});

// —— Customer companies and accounts ——
router.get('/customer-companies', ...staff, async (_req, res, next) => {
  try {
    const list = await CustomerCompany.findAll({
      where: { deleted_at: null },
      include: [{
        model: User,
        as: 'accounts',
        where: { role: 'customer', deleted_at: null },
        required: false,
        attributes: ['id', 'name', 'email', 'phone', 'blacklisted', 'customer_company_id'],
      }],
      order: [['id', 'DESC']],
    });
    ok(res, list);
  } catch (e) {
    next(e);
  }
});

router.post('/customer-companies', ...staff, async (req, res, next) => {
  try {
    const fields = normalizeCustomerCompany(req.body);
    await assertUniqueName(CustomerCompany, fields.name, '客户');
    if (fields.credit_code) {
      const exists = await CustomerCompany.findOne({ where: { credit_code: fields.credit_code } });
      if (exists) throw new AppError('该统一社会信用代码已登记');
    }
    ok(res, await CustomerCompany.create(fields), '客户已创建');
  } catch (e) {
    next(e);
  }
});

router.put('/customer-companies/:id', ...staff, async (req, res, next) => {
  const transaction = await sequelize.transaction();
  try {
    const company = await CustomerCompany.findOne({
      where: { id: req.params.id, deleted_at: null },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!company) throw new AppError('客户不存在', 404);
    const fields = normalizeCustomerCompany(req.body);
    if (normalizedNameKey(company.name) !== normalizedNameKey(fields.name)) {
      await assertUniqueName(CustomerCompany, fields.name, '客户', {
        excludeId: company.id,
        transaction,
      });
    }
    if (fields.credit_code) {
      const exists = await CustomerCompany.findOne({
        where: { credit_code: fields.credit_code, id: { [Op.ne]: company.id } },
        transaction,
      });
      if (exists) throw new AppError('该统一社会信用代码已登记');
    }
    const nameChanged = company.name !== fields.name;
    await company.update(fields, { transaction });
    if (nameChanged) {
      await User.update(
        { company_name: fields.name },
        { where: { customer_company_id: company.id, role: 'customer' }, transaction },
      );
    }
    await transaction.commit();
    ok(res, company, '客户资料已更新');
  } catch (e) {
    await transaction.rollback();
    next(e);
  }
});

router.delete('/customer-companies/:id', ...staff, requireRoles('admin'), async (req, res, next) => {
  const transaction = await sequelize.transaction();
  try {
    const company = await CustomerCompany.findOne({
      where: { id: req.params.id, deleted_at: null },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!company) throw new AppError('客户不存在', 404);
    const deletedAt = new Date();
    await company.update({ deleted_at: deletedAt }, { transaction });
    await transaction.commit();
    ok(res, { id: company.id, deleted_at: deletedAt }, '客户已删除');
  } catch (e) {
    await transaction.rollback();
    next(e);
  }
});

router.get('/customer-accounts', ...staff, async (req, res, next) => {
  try {
    const where = { role: 'customer', deleted_at: null };
    if (req.query.unbound === 'true') {
      where.customer_company_id = null;
      where.supplier_id = null;
    }
    const list = await User.findAll({
      where,
      attributes: ['id', 'name', 'company_name', 'email', 'phone', 'role', 'blacklisted', 'customer_company_id'],
      include: [{ model: CustomerCompany, as: 'customer_company', attributes: ['id', 'name'] }],
      order: [['id', 'DESC']],
      limit: 1000,
    });
    ok(res, list.map(customerAccountView));
  } catch (e) {
    next(e);
  }
});

router.post('/customer-companies/:id/accounts', ...staff, async (req, res, next) => {
  try {
    const company = await CustomerCompany.findOne({
      where: { id: req.params.id, deleted_at: null },
    });
    if (!company) throw new AppError('客户不存在', 404);
    const email = String(req.body.email || '').trim().toLowerCase() || null;
    const phone = String(req.body.phone || '').trim() || null;
    const name = String(req.body.name || '').trim() || null;
    const password = String(req.body.password || '');
    if (!email && !phone) throw new AppError('请填写邮箱或手机号');
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/i.test(email)) throw new AppError('邮箱格式不正确');
    if (phone && !/^1\d{10}$/.test(phone)) throw new AppError('手机号格式不正确');
    const passwordError = passwordValidationMessage(password);
    if (passwordError) throw new AppError(passwordError);
    const duplicateConditions = [];
    if (email) duplicateConditions.push({ email });
    if (phone) duplicateConditions.push({ phone });
    const duplicate = await User.findOne({ where: { [Op.or]: duplicateConditions } });
    if (duplicate) throw new AppError('邮箱或手机号已被占用');
    const user = await User.create({
      name,
      email,
      phone,
      company_name: company.name,
      customer_company_id: company.id,
      password_hash: await bcrypt.hash(password, 10),
      role: 'customer',
    });
    ok(res, customerAccountView(user), '客户账号已创建并绑定');
  } catch (e) {
    next(e);
  }
});

router.put('/customer-accounts/:id/company', ...staff, async (req, res, next) => {
  const transaction = await sequelize.transaction();
  try {
    if (!Object.hasOwn(req.body || {}, 'customer_company_id')) {
      throw new AppError('请提供客户');
    }
    const user = await User.findByPk(req.params.id, { transaction, lock: transaction.LOCK.UPDATE });
    if (!user || user.role !== 'customer') throw new AppError('客户账号不存在', 404);
    const companyId = req.body.customer_company_id == null || req.body.customer_company_id === ''
      ? null
      : Number(req.body.customer_company_id);
    let company = null;
    if (companyId != null) {
      if (!Number.isInteger(companyId) || companyId < 1) throw new AppError('客户无效');
      company = await CustomerCompany.findOne({
        where: { id: companyId, deleted_at: null },
        transaction,
      });
      if (!company) throw new AppError('客户不存在', 404);
      if (user.supplier_id != null) {
        throw new AppError('该账号已绑定供应商，请先解除绑定');
      }
    }
    await user.update({
      customer_company_id: company?.id || null,
    }, { transaction });
    await transaction.commit();
    ok(res, customerAccountView(user), company ? '客户账号已绑定' : '客户账号已解绑');
  } catch (e) {
    await transaction.rollback();
    next(e);
  }
});

// —— SKU ——
router.get('/skus', ...staff, async (_req, res, next) => {
  try {
    ok(res, await Sku.findAll({ order: [['id', 'ASC']] }));
  } catch (e) {
    next(e);
  }
});

router.post('/skus', ...staff, requireRoles('admin'), async (req, res, next) => {
  try {
    const {
      name,
      type,
      unit,
      spec,
      status,
      is_public,
      is_hot,
      sort_weight,
      selling_point,
      delivery_note,
      image_url,
    } = req.body;
    if (!name) throw new AppError('名称必填');
    const sku = await Sku.create({
      name,
      type: type || 'gpu',
      unit: unit || '小时',
      spec: spec || null,
      status: status || 'active',
      is_public: is_public !== false,
      is_hot: !!is_hot,
      sort_weight: Number(sort_weight) || 0,
      selling_point: selling_point || null,
      delivery_note: delivery_note || null,
      image_url: image_url || null,
    });
    ok(res, sku);
  } catch (e) {
    next(e);
  }
});

router.put('/skus/:id', ...staff, async (req, res, next) => {
  try {
    const sku = await Sku.findByPk(req.params.id);
    if (!sku) throw new AppError('SKU 不存在', 404);
    const fields = [
      'name',
      'type',
      'unit',
      'spec',
      'status',
      'is_public',
      'is_hot',
      'sort_weight',
      'selling_point',
      'delivery_note',
      'image_url',
    ];
    // 仅 admin 可改名称/类型等核心字段；broker 可改运营字段
    const brokerSafe = [
      'is_public',
      'is_hot',
      'sort_weight',
      'selling_point',
      'delivery_note',
      'image_url',
      'status',
    ];
    for (const f of fields) {
      if (req.body[f] === undefined) continue;
      if (req.user.role !== 'admin' && !brokerSafe.includes(f)) continue;
      sku[f] = req.body[f];
    }
    if (req.body.name !== undefined && !String(sku.name || '').trim()) {
      throw new AppError('名称必填');
    }
    await sku.save();
    ok(res, sku);
  } catch (e) {
    next(e);
  }
});

// —— Suppliers ——
router.get('/suppliers', ...staff, async (_req, res, next) => {
  try {
    ok(res, await Supplier.findAll({
      where: { deleted_at: null },
      order: [['id', 'ASC']],
    }));
  } catch (e) {
    next(e);
  }
});

router.get('/suppliers/:id/accounts', ...staff, async (req, res, next) => {
  try {
    const supplier = await Supplier.findOne({
      where: { id: req.params.id, deleted_at: null },
    });
    if (!supplier) throw new AppError('供应商不存在', 404);
    const accounts = await User.findAll({
      where: { supplier_id: supplier.id, deleted_at: null },
      attributes: ['id', 'name', 'email', 'phone', 'role', 'blacklisted', 'supplier_id'],
      order: [['id', 'DESC']],
    });
    ok(res, accounts.map(supplierAccountView));
  } catch (e) {
    next(e);
  }
});

router.get('/supplier-accounts', ...staff, async (req, res, next) => {
  try {
    const where = { role: 'partner', deleted_at: null };
    if (req.query.unbound === 'true') {
      where.supplier_id = null;
      where.customer_company_id = null;
    }
    const accounts = await User.findAll({
      where,
      attributes: ['id', 'name', 'email', 'phone', 'role', 'blacklisted', 'supplier_id'],
      order: [['id', 'DESC']],
      limit: 1000,
    });
    ok(res, accounts.map(supplierAccountView));
  } catch (e) {
    next(e);
  }
});

router.post('/suppliers/:id/accounts', ...staff, async (req, res, next) => {
  try {
    const supplier = await Supplier.findOne({
      where: { id: req.params.id, deleted_at: null },
    });
    if (!supplier) throw new AppError('供应商不存在', 404);
    const email = String(req.body.email || '').trim().toLowerCase() || null;
    const phone = String(req.body.phone || '').trim() || null;
    const name = String(req.body.name || '').trim() || null;
    const password = String(req.body.password || '');
    if (!email && !phone) throw new AppError('请填写邮箱或手机号');
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/i.test(email)) throw new AppError('邮箱格式不正确');
    if (phone && !/^1\d{10}$/.test(phone)) throw new AppError('手机号格式不正确');
    const passwordError = passwordValidationMessage(password);
    if (passwordError) throw new AppError(passwordError);
    const duplicateConditions = [];
    if (email) duplicateConditions.push({ email });
    if (phone) duplicateConditions.push({ phone });
    if (await User.findOne({ where: { [Op.or]: duplicateConditions } })) {
      throw new AppError('邮箱或手机号已被占用');
    }
    const user = await User.create({
      name,
      email,
      phone,
      company_name: supplier.name,
      password_hash: await bcrypt.hash(password, 10),
      role: 'partner',
      source: 'partner',
      supplier_id: supplier.id,
      customer_company_id: null,
    });
    ok(res, supplierAccountView(user), '供应商账号已创建并绑定');
  } catch (e) {
    next(e);
  }
});

router.put('/supplier-accounts/:id/supplier', ...staff, async (req, res, next) => {
  const transaction = await sequelize.transaction();
  try {
    if (!Object.hasOwn(req.body || {}, 'supplier_id')) {
      throw new AppError('请提供供应商');
    }
    const user = await User.findByPk(req.params.id, {
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!user) throw new AppError('账号不存在', 404);
    const supplierId = req.body.supplier_id == null || req.body.supplier_id === ''
      ? null
      : Number(req.body.supplier_id);
    let supplier = null;
    if (supplierId != null) {
      if (!Number.isInteger(supplierId) || supplierId < 1) throw new AppError('供应商无效');
      if (user.role !== 'partner') throw new AppError('只有伙伴账号可以绑定供应商');
      if (user.customer_company_id != null) {
        throw new AppError('该账号已绑定客户，请先解除绑定');
      }
      if (user.supplier_id != null && Number(user.supplier_id) !== supplierId) {
        throw new AppError('该账号已绑定其他供应商，请先解除绑定');
      }
      supplier = await Supplier.findOne({
        where: { id: supplierId, deleted_at: null },
        transaction,
      });
      if (!supplier) throw new AppError('供应商不存在', 404);
    }
    await user.update({ supplier_id: supplier?.id || null }, { transaction });
    await transaction.commit();
    ok(res, supplierAccountView(user), supplier ? '供应商账号已绑定' : '供应商账号已解绑');
  } catch (e) {
    await transaction.rollback();
    next(e);
  }
});

router.post('/suppliers', ...staff, async (req, res, next) => {
  try {
    const {
      name,
      display_name,
      contact_name,
      contact_phone,
      wechat,
      skus,
      price_style,
      reliability,
      settlement_unit_price,
      status,
      note,
    } = req.body;
    const normalizedName = String(name || '').trim();
    if (!normalizedName) throw new AppError('供应商名称必填');
    await assertUniqueName(Supplier, normalizedName, '供应商');
    if (status != null && !['active', 'inactive'].includes(status)) {
      throw new AppError('供应商状态无效');
    }
    const s = await Supplier.create({
      name: normalizedName,
      display_name: display_name || null,
      contact_name: contact_name || null,
      contact_phone: contact_phone || null,
      wechat: wechat || null,
      skus: skus || null,
      price_style: price_style || null,
      reliability: reliability || null,
      settlement_unit_price: supplierSettlementPrice(settlement_unit_price),
      status: status || 'active',
      note: note || null,
    });
    ok(res, s);
  } catch (e) {
    next(e);
  }
});

router.delete('/suppliers/:id', ...staff, requireRoles('admin'), async (req, res, next) => {
  try {
    const supplier = await Supplier.findOne({
      where: { id: req.params.id, deleted_at: null },
    });
    if (!supplier) throw new AppError('供应商不存在', 404);
    const deletedAt = new Date();
    await supplier.update({ deleted_at: deletedAt });
    ok(res, { id: supplier.id, deleted_at: deletedAt }, '供应商已删除');
  } catch (e) {
    next(e);
  }
});

router.put('/suppliers/:id', ...staff, async (req, res, next) => {
  try {
    const s = await Supplier.findOne({
      where: { id: req.params.id, deleted_at: null },
    });
    if (!s) throw new AppError('供应商不存在', 404);
    const originalName = s.name;
    const fields = [
      'name',
      'display_name',
      'contact_name',
      'contact_phone',
      'wechat',
      'skus',
      'price_style',
      'reliability',
      'settlement_unit_price',
      'status',
      'note',
    ];
    for (const f of fields) {
      if (req.body[f] !== undefined) {
        s[f] = f === 'name' ? String(req.body[f] || '').trim() : req.body[f];
      }
    }
    if (req.body.name !== undefined) {
      if (!String(s.name || '').trim()) throw new AppError('供应商名称必填');
      if (normalizedNameKey(originalName) !== normalizedNameKey(s.name)) {
        await assertUniqueName(Supplier, s.name, '供应商', { excludeId: s.id });
      }
    }
    if (req.body.settlement_unit_price !== undefined) {
      s.settlement_unit_price = supplierSettlementPrice(req.body.settlement_unit_price);
    }
    if (req.body.status !== undefined && !['active', 'inactive'].includes(req.body.status)) {
      throw new AppError('供应商状态无效');
    }
    await s.save();
    ok(res, s);
  } catch (e) {
    next(e);
  }
});

// —— Reference prices ——
router.get('/reference-prices', ...staff, async (req, res, next) => {
  try {
    const where = {};
    if (req.query.date) where.date = req.query.date;
    if (req.query.sku_id) where.sku_id = req.query.sku_id;
    where.region = req.query.region || 'shanghai';
    const list = await ReferencePrice.findAll({
      where,
      include: [{ model: Sku, as: 'sku' }],
      order: [
        ['date', 'DESC'],
        ['sku_id', 'ASC'],
      ],
      limit: 500,
    });
    ok(res, list);
  } catch (e) {
    next(e);
  }
});

router.post('/reference-prices', ...staff, async (req, res, next) => {
  try {
    const { sku_id, date, price_low, price_mid, price_high, region } = req.body;
    if (!sku_id || !date || price_low == null || price_mid == null || price_high == null) {
      throw new AppError('请填写完整参考价');
    }
    const reg = region || 'shanghai';
    const low = Number(price_low);
    const mid = Number(price_mid);
    const high = Number(price_high);
    if (!(low > 0) || !(mid > 0) || !(high > 0)) {
      throw new AppError('参考价须大于 0');
    }
    if (!(low <= mid && mid <= high)) {
      throw new AppError('须满足：低 ≤ 中 ≤ 高');
    }
    let row = await ReferencePrice.findOne({ where: { sku_id, date, region: reg } });
    if (row) {
      row.price_low = low;
      row.price_mid = mid;
      row.price_high = high;
      row.created_by = req.user.id;
      await row.save();
    } else {
      row = await ReferencePrice.create({
        sku_id,
        date,
        region: reg,
        price_low: low,
        price_mid: mid,
        price_high: high,
        source: '人工录入',
        created_by: req.user.id,
      });
    }
    ok(res, row);
  } catch (e) {
    next(e);
  }
});

// —— RFQs ——
router.get('/rfqs', ...staff, async (req, res, next) => {
  try {
    const where = {};
    if (req.query.status) where.status = req.query.status;
    const list = await Rfq.findAll({
      where,
      include: [
        { model: Sku, as: 'sku' },
        { model: User, as: 'customer', attributes: ['id', 'name', 'company_name', 'phone'] },
        { model: User, as: 'broker', attributes: ['id', 'name', 'phone'] },
        {
          model: Quote,
          as: 'quote',
          include: [{ model: Supplier, as: 'supplier' }],
        },
      ],
      order: [['id', 'DESC']],
    });
    ok(res, list);
  } catch (e) {
    next(e);
  }
});

router.put('/rfqs/:id/assign', ...staff, async (req, res, next) => {
  try {
    const rfq = await Rfq.findByPk(req.params.id);
    if (!rfq) throw new AppError('询价不存在', 404);
    const broker_id = req.body.broker_id;
    if (!broker_id) throw new AppError('请选择 Broker');
    const broker = await User.findByPk(broker_id);
    if (!broker || !['broker', 'admin'].includes(broker.role)) {
      throw new AppError('无效的 Broker');
    }
    rfq.broker_id = broker_id;
    await rfq.save();
    ok(res, rfq);
  } catch (e) {
    next(e);
  }
});

// —— Quotes ——
router.post('/quotes', ...staff, async (req, res, next) => {
  try {
    const { rfq_id, supplier_id, price, delivery_date, note, customer_view_note } = req.body;
    if (!rfq_id || !supplier_id || price == null) {
      throw new AppError('请填写询价、供应商和成交价');
    }
    if (!(Number(price) > 0)) throw new AppError('成交价须大于 0');
    const rfq = await Rfq.findByPk(rfq_id);
    if (!rfq) throw new AppError('询价不存在', 404);
    if (['confirmed', 'rejected'].includes(rfq.status)) {
      throw new AppError('询价已结束，无法报价');
    }
    const supplier = await Supplier.findOne({
      where: { id: supplier_id, deleted_at: null },
    });
    if (!supplier) throw new AppError('供应商不存在');

    let quote = await Quote.findOne({ where: { rfq_id } });
    if (quote && quote.status === 'confirmed') {
      throw new AppError('报价已确认，无法修改');
    }
    const payload = {
      rfq_id,
      supplier_id,
      broker_id: req.user.id,
      price,
      delivery_date: delivery_date || null,
      note: note || null,
      customer_view_note: customer_view_note || null,
      status: 'draft',
      expiry_time: null,
      sent_at: null,
    };
    if (quote) {
      Object.assign(quote, payload);
      await quote.save();
      // 改价后重新变草稿，客户侧暂不可见，需再次发送
      if (rfq.status === 'quoted') {
        rfq.status = 'pending';
        await rfq.save();
      }
    } else {
      quote = await Quote.create(payload);
    }
    if (!rfq.broker_id) {
      rfq.broker_id = req.user.id;
      await rfq.save();
    }
    ok(res, quote);
  } catch (e) {
    next(e);
  }
});

router.put('/quotes/:id/send', ...staff, async (req, res, next) => {
  try {
    const quote = await Quote.findByPk(req.params.id, {
      include: [{ model: Rfq, as: 'rfq', include: [{ model: User, as: 'customer' }] }],
    });
    if (!quote) throw new AppError('报价不存在', 404);
    if (quote.status === 'confirmed') throw new AppError('报价已确认');
    if (quote.status === 'rejected') throw new AppError('报价已拒绝，请重新录入后再发送');
    quote.status = 'pending';
    quote.sent_at = new Date();
    quote.expiry_time = new Date(Date.now() + 24 * 60 * 60 * 1000);
    await quote.save();
    quote.rfq.status = 'quoted';
    await quote.rfq.save();
    await notifyCustomerQuote({
      customer: quote.rfq.customer,
      quoteId: quote.id,
    });
    ok(res, quote, '报价已发送给客户');
  } catch (e) {
    next(e);
  }
});

// —— Orders ——
router.get('/orders', ...staff, async (req, res, next) => {
  try {
    const where = {};
    if (req.query.status) where.status = req.query.status;
    const list = await Order.findAll({
      where,
      include: [
        { model: Sku, as: 'sku' },
        { model: Supplier, as: 'supplier' },
        { model: User, as: 'customer', attributes: ['id', 'name', 'company_name', 'phone'] },
        { model: User, as: 'broker', attributes: ['id', 'name'] },
        { model: OrderLog, as: 'logs', include: [{ model: User, as: 'operator', attributes: ['id', 'name'] }] },
        { model: Payment, as: 'payments' },
      ],
      order: [['id', 'DESC']],
    });
    ok(res, list);
  } catch (e) {
    next(e);
  }
});

router.put('/orders/:id/status', ...staff, async (req, res, next) => {
  try {
    const order = await Order.findByPk(req.params.id);
    if (!order) throw new AppError('订单不存在', 404);
    const { status, note, penalty_amount, penalty_note, is_customer_visible } = req.body;
    if (!status) throw new AppError('请指定目标状态');
    assertOrderTransition(order.status, status);
    const from = order.status;
    order.status = status;
    const tsField = ORDER_STATUS_TIMESTAMPS[status];
    if (tsField) order[tsField] = new Date();
    if (status === '已赔付') {
      if (penalty_amount != null) order.penalty_amount = penalty_amount;
      if (penalty_note) order.penalty_note = penalty_note;
    }
    await order.save();
    await OrderLog.create({
      order_id: order.id,
      from_status: from,
      to_status: status,
      note: note || null,
      operator_id: req.user.id,
      is_customer_visible: !!is_customer_visible,
    });
    if (status === '已完成') {
      await ensureDealFeedDraft(order.id);
      const { ingestOrderAsChannelDeal } = await import('../services/channel-deal.js');
      await ingestOrderAsChannelDeal(order.id);
    }
    ok(res, order);
  } catch (e) {
    next(e);
  }
});

router.post(
  '/orders/:id/attachments',
  ...staff,
  upload.single('file'),
  async (req, res, next) => {
    let objectKey;
    try {
      const order = await Order.findByPk(req.params.id);
      if (!order) throw new AppError('订单不存在', 404);
      if (!req.file) throw new AppError('请上传文件');
      objectKey = await uploadObject(req.file, 'attachments');
      const att = await Attachment.create({
        related_type: 'order',
        related_id: order.id,
        file_name: req.file.originalname,
        file_path: publicUploadPath(objectKey),
        uploaded_by: req.user.id,
      });
      ok(res, att);
    } catch (e) {
      if (objectKey) await deleteObject(objectKey).catch(() => {});
      next(e);
    }
  },
);

router.post(
  '/quotes/:id/attachments',
  ...staff,
  upload.single('file'),
  async (req, res, next) => {
    let objectKey;
    try {
      const quote = await Quote.findByPk(req.params.id);
      if (!quote) throw new AppError('报价不存在', 404);
      if (!req.file) throw new AppError('请上传文件');
      objectKey = await uploadObject(req.file, 'attachments');
      const att = await Attachment.create({
        related_type: 'quote',
        related_id: quote.id,
        file_name: req.file.originalname,
        file_path: publicUploadPath(objectKey),
        uploaded_by: req.user.id,
      });
      ok(res, att);
    } catch (e) {
      if (objectKey) await deleteObject(objectKey).catch(() => {});
      next(e);
    }
  },
);

router.get('/attachments', ...staff, async (req, res, next) => {
  try {
    const { related_type, related_id } = req.query;
    if (!related_type || !related_id) throw new AppError('缺少关联参数');
    const list = await Attachment.findAll({
      where: { related_type, related_id },
      order: [['id', 'DESC']],
    });
    ok(res, list);
  } catch (e) {
    next(e);
  }
});

// —— Payments ——
router.get('/payments', ...staff, async (_req, res, next) => {
  try {
    const orders = await Order.findAll({
      include: [
        { model: Payment, as: 'payments' },
        { model: User, as: 'customer', attributes: ['id', 'name', 'company_name'] },
        { model: Supplier, as: 'supplier' },
      ],
      order: [['id', 'DESC']],
    });
    const rows = orders.map((o) => {
      const payments = o.payments || [];
      const received = payments
        .filter((p) => p.type === '客户付款' && p.status === '已确认')
        .reduce((s, p) => s + Number(p.amount), 0);
      const paid = payments
        .filter((p) => p.type === '供应商放款' && p.status === '已确认')
        .reduce((s, p) => s + Number(p.amount), 0);
      const penalty = payments
        .filter((p) => p.type === '赔付' && p.status === '已确认')
        .reduce((s, p) => s + Number(p.amount), 0);
      return {
        order_id: o.id,
        customer: o.customer,
        supplier: o.supplier,
        receivable: Number(o.price),
        payable: Number(o.price),
        received,
        paid,
        penalty,
        order_status: o.status,
        payments,
      };
    });
    ok(res, rows);
  } catch (e) {
    next(e);
  }
});

router.post('/payments', ...staff, async (req, res, next) => {
  try {
    const { order_id, type, amount, method, note } = req.body;
    if (!order_id || !type || amount == null) throw new AppError('请填写完整支付信息');
    if (!['客户付款', '供应商放款', '赔付'].includes(type)) {
      throw new AppError('支付类型无效');
    }
    const order = await Order.findByPk(order_id);
    if (!order) throw new AppError('订单不存在', 404);
    const payment = await Payment.create({
      order_id,
      type,
      amount,
      method: method || null,
      status: '已确认',
      confirmed_by: req.user.id,
      note: note || null,
    });
    if (type === '赔付') {
      order.penalty_amount = Number(order.penalty_amount || 0) + Number(amount);
      if (note) order.penalty_note = note;
      await order.save();
    }
    ok(res, payment);
  } catch (e) {
    next(e);
  }
});

// —— Announcements ——
router.get('/announcements', ...staff, async (_req, res, next) => {
  try {
    ok(res, await Announcement.findAll({ order: [['id', 'DESC']] }));
  } catch (e) {
    next(e);
  }
});

router.post('/announcements', ...staff, async (req, res, next) => {
  try {
    const {
      title,
      content,
      position,
      bg_color,
      text_color,
      is_active,
      start_time,
      end_time,
    } = req.body;
    if (!title) throw new AppError('标题必填');
    const row = await Announcement.create({
      title,
      content: content || null,
      position: position || 'top',
      bg_color: bg_color || '#1e293b',
      text_color: text_color || '#f8fafc',
      is_active: !!is_active,
      start_time: start_time || null,
      end_time: end_time || null,
      created_by: req.user.id,
    });
    ok(res, row);
  } catch (e) {
    next(e);
  }
});

router.put('/announcements/:id', ...staff, async (req, res, next) => {
  try {
    const row = await Announcement.findByPk(req.params.id);
    if (!row) throw new AppError('通告不存在', 404);
    const fields = [
      'title',
      'content',
      'position',
      'bg_color',
      'text_color',
      'is_active',
      'start_time',
      'end_time',
    ];
    for (const f of fields) {
      if (req.body[f] !== undefined) row[f] = req.body[f];
    }
    await row.save();
    ok(res, row);
  } catch (e) {
    next(e);
  }
});

router.delete('/announcements/:id', ...staff, requireRoles('admin'), async (req, res, next) => {
  try {
    const row = await Announcement.findByPk(req.params.id);
    if (!row) throw new AppError('通告不存在', 404);
    await row.destroy();
    ok(res, true);
  } catch (e) {
    next(e);
  }
});

// —— Deal feeds ——
router.get('/deal-feeds', ...staff, async (req, res, next) => {
  try {
    const where = {};
    if (req.query.published === 'true') where.is_published = true;
    if (req.query.published === 'false') where.is_published = false;
    ok(res, await DealFeed.findAll({ where, order: [['id', 'DESC']] }));
  } catch (e) {
    next(e);
  }
});

router.post('/deal-feeds', ...staff, async (req, res, next) => {
  try {
    const { region, sku_name, deal_type, deal_date, publish } = req.body;
    if (!region || !sku_name || !deal_type || !deal_date) {
      throw new AppError('region、sku_name、deal_type、deal_date 必填');
    }
    const row = await DealFeed.create({
      region: String(region).slice(0, 50),
      sku_name: String(sku_name).slice(0, 100),
      deal_type: String(deal_type).slice(0, 50),
      deal_date,
      order_id: null,
      is_published: publish !== false,
      published_by: req.user.id,
      published_at: new Date(),
    });
    ok(res, row);
  } catch (e) {
    next(e);
  }
});

router.post('/deal-feeds/:id/publish', ...staff, async (req, res, next) => {
  try {
    const row = await DealFeed.findByPk(req.params.id);
    if (!row) throw new AppError('动态不存在', 404);
    if (req.body.region) row.region = String(req.body.region).slice(0, 50);
    if (req.body.deal_type) row.deal_type = String(req.body.deal_type).slice(0, 50);
    if (req.body.sku_name) row.sku_name = String(req.body.sku_name).slice(0, 100);
    row.is_published = true;
    row.published_by = req.user.id;
    row.published_at = new Date();
    await row.save();
    ok(res, row, '已发布到前台');
  } catch (e) {
    next(e);
  }
});

router.delete('/deal-feeds/:id', ...staff, async (req, res, next) => {
  try {
    const row = await DealFeed.findByPk(req.params.id);
    if (!row) throw new AppError('动态不存在', 404);
    await row.destroy();
    ok(res, true);
  } catch (e) {
    next(e);
  }
});

router.post('/jobs/expire-quotes', ...staff, requireRoles('admin'), async (_req, res, next) => {
  try {
    const n = await expirePendingQuotes();
    ok(res, { expired: n });
  } catch (e) {
    next(e);
  }
});


router.use('/accounts', accountRoutes);
router.use(forwardsRoutes);
router.use('/listing-center', listingsRoutes);

export default router;
