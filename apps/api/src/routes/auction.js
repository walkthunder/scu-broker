import { Router } from 'express';
import { Op } from 'sequelize';
import {
  AuctionAttachment,
  AuctionDeal,
  AuctionEvent,
  AuctionSettlement,
  AuctionUsage,
  CustomerCompany,
  ListingPlatform,
  Supplier,
  User,
} from '../models/index.js';
import { authRequired, requireRoles } from '../middleware/auth.js';
import { upload } from '../middleware/upload.js';
import { AppError, ok } from '../utils/errors.js';
import { sequelize } from '../config/database.js';
import { createHash, randomBytes } from 'node:crypto';
import path from 'node:path';
import { config } from '../config/index.js';
import { deleteObject, getObjectStream, isOssObjectKey, uploadObject } from '../services/oss-storage.js';

const router = Router();
const staff = [authRequired, requireRoles('broker', 'admin')];
const AUCTION_METHODS = ['总价拍卖', '单价拍卖'];
const STATUS_CODE_TO_VALUE = Object.freeze({
  pending_auction: '待开拍',
  bidding: '竞价中',
  sold: '已成交',
  unsold: '流拍',
  paid: '已付款',
  delivered: '已交付',
  in_use: '使用中',
  pending_writeoff: '待核销',
  written_off: '已核销',
  settled: '已结算',
  cancelled: '已取消',
  refunded: '已退款',
  disputed: '争议',
});
const STATUS_VALUE_TO_CODE = Object.freeze(
  Object.fromEntries(Object.entries(STATUS_CODE_TO_VALUE).map(([code, value]) => [value, code])),
);

export const TRANSITIONS = {
  待开拍: ['竞价中', '已取消'],
  竞价中: ['已成交', '流拍', '已取消'],
  已成交: ['已付款', '争议'],
  流拍: [],
  已付款: ['已交付', '已退款', '争议'],
  已交付: ['使用中', '已退款', '争议'],
  使用中: ['待核销', '已退款', '争议'],
  待核销: ['已核销', '争议'],
  已核销: [],
  已结算: ['争议'],
  已取消: [],
  已退款: [],
  争议: [],
};

function toDatabaseStatus(code, label = '交易状态') {
  if (code == null || code === '') return code;
  if (!Object.hasOwn(STATUS_CODE_TO_VALUE, code)) throw new AppError(`${label}无效`);
  return STATUS_CODE_TO_VALUE[code];
}

function toApiStatus(value) {
  if (value == null || value === '') return value;
  if (!Object.hasOwn(STATUS_VALUE_TO_CODE, value)) throw new Error(`拍卖交易状态缺少 API 代码: ${value}`);
  return STATUS_VALUE_TO_CODE[value];
}

function formatEventStatuses(event) {
  const json = event.toJSON ? event.toJSON() : event;
  return {
    ...json,
    from_status: toApiStatus(json.from_status),
    to_status: toApiStatus(json.to_status),
  };
}

const API_TRANSITIONS = Object.freeze(
  Object.fromEntries(Object.entries(TRANSITIONS).map(([fromStatus, toStatuses]) => [
    toApiStatus(fromStatus),
    toStatuses.map(toApiStatus),
  ])),
);

const dealInclude = [
  { model: User, as: 'customer', attributes: ['id', 'name', 'company_name', 'email', 'phone'] },
  { model: Supplier, as: 'provider', attributes: ['id', 'name', 'display_name'] },
  { model: ListingPlatform, as: 'listing_platform', attributes: ['id', 'name', 'active'] },
];

const dealDetailInclude = [
  ...dealInclude,
  {
    model: AuctionEvent,
    as: 'events',
    include: [{ model: User, as: 'operator', attributes: ['id', 'name'] }],
    separate: true,
    order: [['occurred_at', 'ASC'], ['id', 'ASC']],
  },
  { model: AuctionAttachment, as: 'attachments', separate: true },
  { model: AuctionUsage, as: 'usages', separate: true },
  { model: AuctionSettlement, as: 'settlements', separate: true },
];

function isStaff(req) {
  return ['admin', 'broker'].includes(req.user.role);
}

function isSupplier(req) {
  return req.user.role === 'partner';
}

function assertDealReadAccess(req) {
  if (isStaff(req) || req.user.role === 'customer') return;
  if (isSupplier(req) && req.user.supplier_id != null) return;
  throw new AppError('无权限', 403, 'FORBIDDEN');
}

function dealOwnerWhere(req) {
  assertDealReadAccess(req);
  if (isStaff(req)) return {};
  if (isSupplier(req)) return { provider_id: req.user.supplier_id };
  return { customer_user_id: req.user.id };
}

function formatCustomerEvent(event) {
  const json = formatEventStatuses(event);
  return {
    id: json.id,
    from_status: json.from_status,
    to_status: json.to_status,
    event_type: json.event_type,
    occurred_at: json.occurred_at,
    remark: json.customer_visible ? json.customer_visible_remark || null : null,
  };
}

function isCustomerTimelineEvent(event) {
  return ['transition', 'correction'].includes(event.event_type);
}

function assertDealAccess(req, deal) {
  if (!deal) throw new AppError('交易不存在', 404);
  const isCustomerOwner = req.user.role === 'customer'
    && Number(deal.customer_user_id) === Number(req.user.id);
  const isSupplierOwner = isSupplier(req)
    && req.user.supplier_id != null
    && Number(deal.provider_id) === Number(req.user.supplier_id);
  if (!isStaff(req) && !isCustomerOwner && !isSupplierOwner) {
    throw new AppError('交易不存在', 404);
  }
}

function validateSourceUrl(value) {
  if (!value) return null;
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new AppError('拍卖链接无效');
  }
  if (!['http:', 'https:'].includes(url.protocol)) throw new AppError('拍卖链接必须使用 HTTP 或 HTTPS');
  return url.toString();
}

function validateCustomerContract(value) {
  if (!value || typeof value !== 'object') throw new AppError('客户合同上传信息无效');
  const objectKey = String(value.object_key || '');
  const fileName = path.posix.basename(String(value.file_name || '').replaceAll('\\', '/'));
  const contentType = String(value.content_type || '').toLowerCase();
  const extension = path.extname(fileName).toLowerCase();
  const allowedMimeTypesByExtension = {
    '.doc': ['application/msword', 'application/octet-stream'],
    '.docx': ['application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/octet-stream'],
    '.pdf': ['application/pdf', 'application/octet-stream'],
    '.jpg': ['image/jpeg', 'application/octet-stream'],
    '.jpeg': ['image/jpeg', 'application/octet-stream'],
    '.png': ['image/png', 'application/octet-stream'],
    '.gif': ['image/gif', 'application/octet-stream'],
    '.webp': ['image/webp', 'application/octet-stream'],
  };
  if (
    !isOssObjectKey(objectKey)
    || !/^((dev|prod)\/auction\/)[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}-.+$/i.test(objectKey)
    || !fileName
    || fileName.length > 255
    || !allowedMimeTypesByExtension[extension]?.includes(contentType)
  ) {
    throw new AppError('客户合同上传信息无效');
  }
  return { objectKey, fileName, contentType };
}

function formatDeal(deal, {
  includePrivate = false,
  supplierView = false,
  customerView = false,
} = {}) {
  const json = deal.toJSON();
  json.status = toApiStatus(json.status);
  json.dispute_from_status = toApiStatus(json.dispute_from_status);
  delete json.customer_company_id;
  json.events = (json.events || []).map((event) => (
    includePrivate ? formatEventStatuses(event) : event
  ));
  if (supplierView) {
    delete json.customer_user_id;
    delete json.created_by;
    if (json.customer) {
      const { name, company_name: companyName } = json.customer;
      json.customer = { name, company_name: companyName };
    }
  }
  if (customerView) {
    // 供应商结算价与税注属于内部对账字段，不向客户暴露（M-1）
    delete json.settlement_unit_price;
    delete json.settlement_amount;
    delete json.settlement_tax_note;
  }
  if (!includePrivate) {
    delete json.note;
    json.events = (json.events || []).filter(isCustomerTimelineEvent).map(formatCustomerEvent);
    json.attachments = (json.attachments || []).filter((attachment) => (
      attachment.type === 'customer_contract'
        ? customerView
        : attachment.customer_visible
    ));
    json.usages = (json.usages || []).filter((usage) => usage.status === 'confirmed');
    json.settlements = (json.settlements || []).filter((settlement) => settlement.status === 'confirmed');
    if (customerView) {
      // 客户只看己方结算金额/税注，供应商结算单价属内部对账数据（M-1）
      json.settlements = json.settlements.map((settlement) => {
        const item = settlement.toJSON ? settlement.toJSON() : settlement;
        delete item.unit_price;
        return item;
      });
    }
  }
  return json;
}

function validateDate(value, label) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) throw new AppError(`${label}格式无效`);
  return date;
}

function pickDealFields(body) {
  const fields = [
    'customer_user_id',
    'provider_id',
    'listing_platform_id',
    'source',
    'source_auction_id',
    'source_url',
    'title',
    'auction_method',
    'usage_period_months',
    'dcu_amount',
    'start_price',
    'deposit',
    'auction_start_at',
    'auction_end_at',
    'deal_price',
    'deal_at',
    'payment_amount',
    'paid_at',
    'delivered_dcu',
    'note',
    'started_at',
  ];
  const data = {};
  for (const field of fields) {
    if (field in body) data[field] = body[field] === '' ? null : body[field];
  }
  for (const field of ['auction_start_at', 'auction_end_at', 'deal_at', 'paid_at', 'started_at']) {
    if (field in data) data[field] = validateDate(data[field], field);
  }
  if ('source_url' in data) data.source_url = validateSourceUrl(data.source_url);
  return data;
}

function assertPositiveOrNull(value, field) {
  if (value === null || value === undefined || value === '') return;
  if (!Number.isFinite(Number(value)) || Number(value) < 0) throw new AppError(`${field}必须为非负数`);
}

function assertMoneyAmount(value, field) {
  if (value === null || value === undefined || value === '') {
    throw new AppError(`${field}必填`);
  }
  const amount = String(value).trim();
  if (!/^\d+(?:\.\d{1,2})?$/.test(amount)) {
    throw new AppError(`${field}必须为非负数，最多两位小数`);
  }
  const integerPart = amount.split('.')[0].replace(/^0+/, '') || '0';
  if (integerPart.length > 12 || !Number.isFinite(Number(amount))) {
    throw new AppError(`${field}超出可录入范围`);
  }
}

function moneyToMinorUnits(value) {
  const [integerPart, fractionPart = ''] = String(value).trim().split('.');
  return BigInt(integerPart) * 100n + BigInt(fractionPart.padEnd(2, '0'));
}

function validateAuctionMoneyRelationships(data) {
  const startPrice = data.start_price;
  for (const [field, label] of [['deal_price', '成交价'], ['payment_amount', '付款金额']]) {
    const value = data[field];
    if (value === null || value === undefined || value === '') continue;
    assertMoneyAmount(value, label);
    assertMoneyAmount(startPrice, '起拍价');
    if (moneyToMinorUnits(value) <= moneyToMinorUnits(startPrice)) {
      throw new AppError(`${label}必须大于起拍价`);
    }
  }
}

function validateListingRequiredFields(data) {
  const required = [
    ['title', '标的名称'],
    ['listing_platform_id', '挂牌渠道'],
    ['source_url', '拍卖链接'],
    ['source_auction_id', '挂牌编号'],
    ['auction_method', '竞价方式'],
    ['usage_period_months', '使用期'],
    ['dcu_amount', 'DCU'],
    ['start_price', '起拍价'],
    ['deposit', '保证金'],
    ['auction_start_at', '开拍时间'],
    ['auction_end_at', '结束时间'],
  ];
  for (const [field, label] of required) {
    const value = data[field];
    if (value === null || value === undefined || String(value).trim() === '') {
      throw new AppError(`${label}必填`);
    }
  }
  assertMoneyAmount(data.start_price, '起拍价');
  validateAuctionMoneyRelationships(data);
  for (const field of ['dcu_amount', 'start_price', 'deposit']) {
    if (!Number.isFinite(Number(data[field])) || Number(data[field]) < 0) {
      throw new AppError(`${field}必须为非负数`);
    }
  }
  if (!AUCTION_METHODS.includes(data.auction_method)) {
    throw new AppError('竞价方式无效');
  }
  const usagePeriod = String(data.usage_period_months).trim();
  const usagePeriodMonths = Number(usagePeriod);
  if (!/^\d+$/.test(usagePeriod) || !Number.isSafeInteger(usagePeriodMonths) || usagePeriodMonths < 1 || usagePeriodMonths > 4294967295) {
    throw new AppError('使用期必须为正整数月');
  }
  if (new Date(data.auction_end_at) <= new Date(data.auction_start_at)) {
    throw new AppError('结束时间必须晚于开拍时间');
  }
}

async function validateCustomerUser(userId, existingUserId = null) {
  const user = await User.findOne({
    where: { id: userId, role: 'customer', blacklisted: false, deleted_at: null },
    attributes: ['id', 'name', 'company_name', 'email', 'phone', 'customer_company_id'],
  });
  if (!user) throw new AppError('请选择有效的客户账号');
  if (user.customer_company_id != null) {
    const company = await CustomerCompany.findOne({
      where: { id: user.customer_company_id, deleted_at: null },
      attributes: ['id'],
    });
    if (!company && Number(existingUserId) !== Number(user.id)) {
      throw new AppError('客户资料已删除，不能指派该客户账号');
    }
  }
  return user;
}

async function validateListingPlatform(platformId, existingPlatformId = null) {
  if (platformId == null || platformId === '') return null;
  const id = Number(platformId);
  if (!Number.isInteger(id) || id < 1) throw new AppError('挂牌渠道无效');
  const platform = await ListingPlatform.findOne({
    where: { id, deleted_at: null },
  });
  if (platform) return platform.id;
  if (existingPlatformId != null && Number(existingPlatformId) === id) {
    const historicalPlatform = await ListingPlatform.findByPk(id);
    if (historicalPlatform) return historicalPlatform.id;
  }
  throw new AppError('挂牌渠道不存在或已删除');
}

async function validateSupplier(supplierId, existingSupplierId = null) {
  const id = Number(supplierId);
  if (!Number.isInteger(id) || id < 1) throw new AppError('供应商不存在');
  const supplier = await Supplier.findOne({
    where: { id, deleted_at: null },
  });
  if (supplier) return supplier;
  if (existingSupplierId != null && Number(existingSupplierId) === id) {
    const historicalSupplier = await Supplier.findByPk(id);
    if (historicalSupplier) return historicalSupplier;
  }
  throw new AppError('供应商不存在或已删除');
}

async function getAccessibleDeal(req, id, options = {}) {
  const where = { id, ...dealOwnerWhere(req) };
  const deal = await AuctionDeal.findOne({ ...options, where, include: options.include || dealInclude });
  assertDealAccess(req, deal);
  return deal;
}

router.get('/admin/customers', ...staff, async (_req, res, next) => {
  try {
    const activeCompanyIds = (await CustomerCompany.findAll({
      where: { deleted_at: null },
      attributes: ['id'],
      raw: true,
    })).map((company) => company.id);
    const users = await User.findAll({
      where: {
        role: 'customer',
        blacklisted: false,
        deleted_at: null,
        [Op.or]: [
          { customer_company_id: null },
          { customer_company_id: { [Op.in]: activeCompanyIds } },
        ],
      },
      attributes: ['id', 'name', 'company_name', 'email', 'phone'],
      order: [['id', 'DESC']],
      limit: 500,
    });
    ok(res, users);
  } catch (error) {
    next(error);
  }
});

router.get('/admin/providers', ...staff, async (_req, res, next) => {
  try {
    ok(res, await Supplier.findAll({
      where: { deleted_at: null },
      attributes: ['id', 'name', 'display_name'],
      order: [['id', 'ASC']],
    }));
  } catch (error) {
    next(error);
  }
});

// 状态转换表单一来源：前端从此处读取，避免多处硬编码漂移（M-4）
router.get('/transitions', authRequired, async (_req, res, next) => {
  try {
    ok(res, API_TRANSITIONS);
  } catch (error) {
    next(error);
  }
});

router.get('/listings', authRequired, async (req, res, next) => {
  try {
    const deals = await AuctionDeal.findAll({
      where: {
        status: { [Op.ne]: '已取消' },
      },
      attributes: [
        'id',
        'deal_no',
        'source',
        'source_auction_id',
        'source_url',
        'title',
        'auction_method',
        'usage_period_months',
        'dcu_amount',
        'start_price',
        'deposit',
        'deal_price',
        'auction_start_at',
        'auction_end_at',
        'deal_at',
        'status',
        'created_at',
      ],
      include: [
        { model: ListingPlatform, as: 'listing_platform', attributes: ['id', 'name'] },
      ],
      order: [['created_at', 'DESC']],
    });
    ok(res, deals.map((deal) => {
      const row = deal.toJSON();
      return {
        id: row.id,
        deal_no: row.deal_no,
        source: row.source,
        source_auction_id: row.source_auction_id,
        source_url: row.source_url,
        title: row.title,
        auction_method: row.auction_method,
        usage_period_months: row.usage_period_months,
        dcu_amount: row.dcu_amount,
        start_price: row.start_price,
        deposit: row.deposit,
        deal_price: row.deal_price,
        auction_start_at: row.auction_start_at,
        auction_end_at: row.auction_end_at,
        deal_at: row.deal_at,
        status: toApiStatus(row.status),
        listing_platform: row.listing_platform,
      };
    }));
  } catch (error) {
    next(error);
  }
});

// LIKE 通配符转义：% 与 _ 按字面匹配，避免 keyword=% 命中全量（L-1）
function escapeLike(value) {
  return String(value).replaceAll('\\', '\\\\').replaceAll('%', '\\%').replaceAll('_', '\\_');
}

// 列表与导出共用的筛选条件构造，保证导出与页面查询口径一致（M-2）
function buildDealWhere(req) {
  const where = dealOwnerWhere(req);
  if (req.query.status) {
    where.status = toDatabaseStatus(req.query.status);
  }
  if (req.query.source) {
    if (!['jd', 'ali', 'other'].includes(req.query.source)) throw new AppError('来源平台无效');
    where.source = req.query.source;
  }
  if (req.query.listing_platform_id) {
    const platformId = Number(req.query.listing_platform_id);
    if (!Number.isInteger(platformId) || platformId < 1) throw new AppError('挂牌渠道无效');
    where.listing_platform_id = platformId;
  }
  if (req.query.customer_user_id && isStaff(req)) where.customer_user_id = req.query.customer_user_id;
  if (req.query.keyword) {
    const pattern = `%${escapeLike(req.query.keyword)}%`;
    where[Op.or] = [
      { title: { [Op.like]: pattern } },
      { deal_no: { [Op.like]: pattern } },
    ];
  }
  if (req.query.from || req.query.to) {
    where.created_at = {};
    if (req.query.from) {
      const from = validateDate(req.query.from, '开始时间');
      if (String(req.query.from).length === 10) from.setHours(0, 0, 0, 0);
      where.created_at[Op.gte] = from;
    }
    if (req.query.to) {
      const to = validateDate(req.query.to, '结束时间');
      if (String(req.query.to).length === 10) to.setHours(23, 59, 59, 999);
      where.created_at[Op.lte] = to;
    }
  }
  return where;
}

router.get('/deals', authRequired, async (req, res, next) => {
  try {
    const where = buildDealWhere(req);
    const deals = await AuctionDeal.findAll({
      where,
      attributes: {
        include: [[
          sequelize.literal(`(
            SELECT auction_event.occurred_at
            FROM auction_events AS auction_event
            WHERE auction_event.deal_id = AuctionDeal.id
              AND auction_event.event_type IN ('transition', 'correction')
            ORDER BY auction_event.created_at DESC
            LIMIT 1
          )`),
          'status_changed_at',
        ]],
      },
      include: dealInclude,
      order: [['updated_at', 'DESC']],
    });
    ok(res, deals.map((deal) => formatDeal(deal, {
      includePrivate: isStaff(req),
      supplierView: isSupplier(req),
      customerView: req.user.role === 'customer',
    })));
  } catch (error) {
    next(error);
  }
});

router.get('/deals/:id', authRequired, async (req, res, next) => {
  try {
    assertDealReadAccess(req);
    const deal = await getAccessibleDeal(req, req.params.id, { include: dealDetailInclude });
    ok(res, formatDeal(deal, {
      includePrivate: isStaff(req),
      supplierView: isSupplier(req),
      customerView: req.user.role === 'customer',
    }));
  } catch (error) {
    next(error);
  }
});

router.get('/deals/:id/events', authRequired, async (req, res, next) => {
  try {
    assertDealReadAccess(req);
    const deal = await getAccessibleDeal(req, req.params.id);
    const events = await AuctionEvent.findAll({
      where: { deal_id: deal.id },
      include: isStaff(req) ? [{ model: User, as: 'operator', attributes: ['id', 'name'] }] : [],
      order: [['occurred_at', 'ASC'], ['id', 'ASC']],
    });
    ok(res, isStaff(req)
      ? events.map(formatEventStatuses)
      : events.filter(isCustomerTimelineEvent).map(formatCustomerEvent));
  } catch (error) {
    next(error);
  }
});

router.post('/deals', ...staff, async (req, res, next) => {
  const transaction = await sequelize.transaction();
  try {
    const data = pickDealFields(req.body || {});
    delete data.deal_price;
    delete data.deal_at;
    delete data.payment_amount;
    delete data.paid_at;
    delete data.delivered_dcu;
    delete data.started_at;
    const initialStatus = '待开拍';
    data.status = initialStatus;
    data.listing_platform_id = await validateListingPlatform(data.listing_platform_id);
    data.source_url = validateSourceUrl(data.source_url);
    data.auction_start_at = validateDate(data.auction_start_at, '开拍时间');
    data.auction_end_at = validateDate(data.auction_end_at, '结束时间');
    validateListingRequiredFields(data);
    const customerUser = data.customer_user_id ? await validateCustomerUser(data.customer_user_id) : null;
    if (data.provider_id) {
      const provider = await validateSupplier(data.provider_id);
      data.provider_name_snapshot = provider.name;
    }
    data.customer_name_snapshot = customerUser
      ? customerUser.company_name || customerUser.name || customerUser.email || customerUser.phone
      : null;
    for (const field of ['dcu_amount', 'start_price', 'deposit', 'deal_price', 'payment_amount', 'delivered_dcu']) {
      assertPositiveOrNull(data[field], field);
    }
    const datePart = new Date().toISOString().slice(0, 10).replaceAll('-', '');
    const dealNo = `AU-${datePart}-${Date.now().toString(36).toUpperCase()}${randomBytes(3).toString('hex').toUpperCase()}`;
    const deal = await AuctionDeal.create(
      { ...data, deal_no: dealNo, created_by: req.user.id },
      { transaction },
    );
    await AuctionEvent.create({
      deal_id: deal.id,
      to_status: initialStatus,
      event_type: 'transition',
      occurred_at: new Date(),
      remark: '创建拍卖交易',
      customer_visible: true,
      customer_visible_remark: '交易已登记',
      operator_id: req.user.id,
    }, { transaction });
    await transaction.commit();
    const created = await AuctionDeal.findByPk(deal.id, { include: dealDetailInclude });
    ok(res, formatDeal(created, { includePrivate: true }));
  } catch (error) {
    await transaction.rollback();
    next(error);
  }
});

router.put('/deals/:id', ...staff, async (req, res, next) => {
  const transaction = await sequelize.transaction();
  try {
    const deal = await AuctionDeal.findByPk(req.params.id, { transaction, lock: transaction.LOCK.UPDATE });
    if (!deal) throw new AppError('交易不存在', 404);
    const data = pickDealFields(req.body || {});
    delete data.deal_price;
    delete data.deal_at;
    delete data.payment_amount;
    delete data.paid_at;
    if ('listing_platform_id' in data) {
      data.listing_platform_id = await validateListingPlatform(
        data.listing_platform_id,
        deal.listing_platform_id,
      );
    }
    if ('source_url' in data) data.source_url = validateSourceUrl(data.source_url);
    if ('auction_start_at' in data) data.auction_start_at = validateDate(data.auction_start_at, '开拍时间');
    if ('auction_end_at' in data) data.auction_end_at = validateDate(data.auction_end_at, '结束时间');
    const mergedListingData = { ...deal.toJSON(), ...data };
    validateListingRequiredFields(mergedListingData);
    if ('customer_user_id' in data) {
      const customerUser = data.customer_user_id
        ? await validateCustomerUser(data.customer_user_id, deal.customer_user_id)
        : null;
      data.customer_name_snapshot = customerUser
        ? customerUser.company_name || customerUser.name || customerUser.email || customerUser.phone
        : null;
    }
    if ('provider_id' in data && data.provider_id) {
      const provider = await validateSupplier(data.provider_id, deal.provider_id);
      data.provider_name_snapshot = provider.name;
    }
    for (const field of ['dcu_amount', 'start_price', 'deposit', 'deal_price', 'payment_amount', 'delivered_dcu']) {
      assertPositiveOrNull(data[field], field);
    }
    await deal.update({ ...data, version: deal.version + 1 }, { transaction });
    await transaction.commit();
    const updated = await AuctionDeal.findByPk(deal.id, { include: dealDetailInclude });
    ok(res, formatDeal(updated, { includePrivate: true }));
  } catch (error) {
    await transaction.rollback();
    next(error);
  }
});

router.post('/deals/:id/transition', ...staff, async (req, res, next) => {
  const transaction = await sequelize.transaction();
  try {
    const deal = await AuctionDeal.findByPk(req.params.id, { transaction, lock: transaction.LOCK.UPDATE });
    if (!deal) throw new AppError('交易不存在', 404);
    const {
      to_status: requestedToStatus,
      version,
      occurred_at: occurredAt,
      remark,
      customer_visible_remark: publicRemark,
      customer_visible: customerVisible,
      customer_contract: customerContract,
    } = req.body || {};
    const toStatus = toDatabaseStatus(requestedToStatus, '目标交易状态');
    if (version !== undefined && Number(version) !== deal.version) throw new AppError('交易已被其他运营更新，请刷新后重试', 409);
    // 事件时间统一解析并做时序校验，防止倒填未来或早于交易创建时间（L-3）
    const eventTime = validateDate(occurredAt, '发生时间') || new Date();
    if (eventTime.getTime() > Date.now() + 5 * 60 * 1000) throw new AppError('发生时间不能晚于当前时间');
    const dealCreatedAt = deal.createdAt || deal.created_at;
    if (dealCreatedAt && eventTime.getTime() < new Date(dealCreatedAt).getTime() - 60 * 1000) {
      throw new AppError('发生时间不能早于交易创建时间');
    }
    const allowedTransitions = deal.status === '争议'
      ? [deal.dispute_from_status, '已退款'].filter(Boolean)
      : TRANSITIONS[deal.status] || [];
    if (!allowedTransitions.includes(toStatus)) throw new AppError('不允许的状态变更');
    if (customerContract && toStatus !== '已成交') {
      throw new AppError('客户合同只能随“已成交”状态登记');
    }
    const contractFile = customerContract ? validateCustomerContract(customerContract) : null;
    const fields = pickDealFields(req.body || {});
    validateAuctionMoneyRelationships({ ...deal.toJSON(), ...fields });
    const reasonRequired = ['流拍', '已取消', '已退款', '争议'].includes(toStatus);
    if (reasonRequired && !String(remark || '').trim()) throw new AppError('请填写处理原因');
    if (toStatus === '已成交') {
      const dealPrice = fields.deal_price ?? deal.deal_price;
      const dealAt = fields.deal_at ?? deal.deal_at;
      if (dealPrice == null || !dealAt) throw new AppError('已成交需填写成交价和成交时间');
      assertMoneyAmount(dealPrice, '成交价');
      fields.deal_price = dealPrice;
      fields.deal_at = dealAt;
      const customerUserId = fields.customer_user_id ?? deal.customer_user_id;
      const providerId = fields.provider_id ?? deal.provider_id;
      if (!customerUserId) throw new AppError('已成交需指派客户账号');
      if (!providerId) throw new AppError('已成交需指派供应商');
      const customer = await validateCustomerUser(customerUserId, deal.customer_user_id);
      const provider = await validateSupplier(providerId, deal.provider_id);
      fields.customer_user_id = customer.id;
      fields.customer_name_snapshot =
        customer.company_name || customer.name || customer.email || customer.phone;
      fields.provider_id = provider.id;
      fields.provider_name_snapshot = provider.name;
    }
    if (toStatus === '已付款') {
      const paymentAmount = fields.payment_amount ?? deal.payment_amount;
      const paidAt = fields.paid_at ?? deal.paid_at;
      if (paymentAmount == null || !paidAt) throw new AppError('已付款需填写付款金额和付款时间');
      assertMoneyAmount(paymentAmount, '付款金额');
      fields.payment_amount = paymentAmount;
      fields.paid_at = paidAt;
    }
    if (toStatus === '已交付') {
      const providerId = fields.provider_id ?? deal.provider_id;
      const deliveredDcu = fields.delivered_dcu ?? deal.delivered_dcu;
      if (!providerId || deliveredDcu == null) throw new AppError('已交付需选择供应商并填写交付 DCU');
      assertPositiveOrNull(deliveredDcu, '交付 DCU');
      fields.provider_id = providerId;
      fields.delivered_dcu = deliveredDcu;
      const provider = await validateSupplier(providerId, deal.provider_id);
      if (fields.provider_id != null || !deal.provider_name_snapshot) {
        fields.provider_name_snapshot = provider.name;
      }
    }
    if (toStatus === '使用中' && !(fields.started_at ?? deal.started_at)) {
      throw new AppError('使用中需填写开始使用时间');
    }
    if (toStatus === '使用中') fields.started_at = fields.started_at ?? deal.started_at;
    const updateData = { ...fields, status: toStatus, version: deal.version + 1 };
    if (toStatus === '争议') updateData.dispute_from_status = deal.status;
    if (toStatus === '已取消') updateData.cancelled_at = eventTime;
    if (toStatus === '已退款') updateData.refunded_at = eventTime;
    if (toStatus === '争议') updateData.disputed_at = eventTime;
    if (toStatus === '已结算') {
      if (!deal.written_off_dcu || deal.settlement_unit_price == null || deal.settlement_amount == null) {
        throw new AppError('已结算需通过核销及结算确认流程完成');
      }
    }
    if (deal.status === '争议') {
      if (toStatus !== deal.dispute_from_status && toStatus !== '已退款') {
        throw new AppError('争议处理后只能恢复原状态或转为已退款');
      }
      updateData.dispute_from_status = null;
    }
    if (toStatus === '已退款') updateData.dispute_from_status = null;
    await deal.update(updateData, { transaction });
    const event = await AuctionEvent.create({
      deal_id: deal.id,
      from_status: deal.status,
      to_status: toStatus,
      event_type: 'transition',
      occurred_at: eventTime,
      remark: remark || null,
      customer_visible_remark: publicRemark || null,
      customer_visible: !!customerVisible,
      operator_id: req.user.id,
    }, { transaction });
    if (contractFile) {
      await AuctionAttachment.create({
        deal_id: deal.id,
        event_id: event.id,
        type: 'customer_contract',
        file_name: contractFile.fileName,
        object_key: contractFile.objectKey,
        customer_visible: false,
        uploaded_by: req.user.id,
      }, { transaction });
    }
    await transaction.commit();
    const updated = await AuctionDeal.findByPk(deal.id, { include: dealDetailInclude });
    ok(res, formatDeal(updated, { includePrivate: true }));
  } catch (error) {
    await transaction.rollback();
    next(error);
  }
});

router.post('/deals/:id/corrections', ...staff, async (req, res, next) => {
  const transaction = await sequelize.transaction();
  try {
    const deal = await AuctionDeal.findByPk(req.params.id, { transaction, lock: transaction.LOCK.UPDATE });
    if (!deal) throw new AppError('交易不存在', 404);
    const {
      event_id: eventId,
      reason,
      corrected_status: requestedCorrectedStatus,
      correction_data: correctionData,
    } = req.body || {};
    const correctedStatus = toDatabaseStatus(requestedCorrectedStatus, '更正状态');
    if (!eventId || !String(reason || '').trim()) throw new AppError('请选择原事件并填写更正原因');
    const original = await AuctionEvent.findOne({ where: { id: eventId, deal_id: deal.id }, transaction });
    if (!original) throw new AppError('原事件不存在');
    if (correctedStatus) {
      await deal.update({ status: correctedStatus, version: deal.version + 1 }, { transaction });
    }
    const event = await AuctionEvent.create({
      deal_id: deal.id,
      from_status: original.to_status,
      to_status: correctedStatus || deal.status,
      event_type: 'correction',
      occurred_at: new Date(),
      remark: reason,
      customer_visible: !!req.body.customer_visible,
      customer_visible_remark: req.body.customer_visible_remark || null,
      correction_of_event_id: original.id,
      correction_data: correctionData || null,
      operator_id: req.user.id,
    }, { transaction });
    await transaction.commit();
    ok(res, formatEventStatuses(event));
  } catch (error) {
    await transaction.rollback();
    next(error);
  }
});

router.post('/deals/:id/attachments', ...staff, upload.single('file'), async (req, res, next) => {
  let objectKey;
  try {
    if (!req.file) throw new AppError('请选择附件');
    const deal = await AuctionDeal.findByPk(req.params.id);
    if (!deal) throw new AppError('交易不存在', 404);
    objectKey = await uploadObject(req.file, 'auction');
    const row = await AuctionAttachment.create({
      deal_id: deal.id,
      event_id: req.body.event_id || null,
      type: req.body.type || 'general',
      file_name: req.file.originalname,
      object_key: objectKey,
      content_hash: createHash('sha256').update(req.file.buffer).digest('hex'),
      customer_visible: req.body.customer_visible === 'true',
      uploaded_by: req.user.id,
    });
    const prefix = config.publicPathPrefix || '';
    ok(res, {
      ...row.toJSON(),
      download_url: `${prefix}/api/auction/deals/${deal.id}/attachments/${row.id}/download`,
    });
  } catch (error) {
    if (objectKey) await deleteObject(objectKey).catch(() => {});
    next(error);
  }
});

router.get('/deals/:id/attachments/:attachmentId/download', authRequired, async (req, res, next) => {
  try {
    assertDealReadAccess(req);
    const deal = await getAccessibleDeal(req, req.params.id);
    const attachment = await AuctionAttachment.findOne({
      where: { id: req.params.attachmentId, deal_id: deal.id },
    });
    const canReadAttachment = attachment && (
      isStaff(req)
      || (attachment.type === 'customer_contract'
        ? req.user.role === 'customer'
        : attachment.customer_visible)
    );
    if (!canReadAttachment) throw new AppError('附件不存在', 404);
    if (isOssObjectKey(attachment.object_key)) {
      const { stream } = await getObjectStream(attachment.object_key);
      res.attachment(attachment.file_name);
      stream.on('error', (error) => {
        if (res.headersSent) res.destroy(error);
        else next(error);
      });
      stream.pipe(res);
      return;
    }
    const filePath = path.join(config.uploadDir, path.basename(attachment.object_key));
    res.download(filePath, attachment.file_name);
  } catch (error) {
    next(error);
  }
});

router.post('/deals/:id/usages', ...staff, async (req, res, next) => {
  try {
    const deal = await AuctionDeal.findByPk(req.params.id);
    if (!deal) throw new AppError('交易不存在', 404);
    const { period, provider_dcu: providerDcu, platform_dcu: platformDcu, accepted_dcu: acceptedDcu } = req.body || {};
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(period || '')) throw new AppError('用量周期需为 YYYY-MM');
    assertPositiveOrNull(providerDcu, '上游 DCU');
    assertPositiveOrNull(platformDcu, '平台 DCU');
    assertPositiveOrNull(acceptedDcu, '采信 DCU');
    const upstream = Number(providerDcu);
    const platform = Number(platformDcu);
    const diff = upstream - platform;
    const accepted = acceptedDcu == null || acceptedDcu === '' ? upstream : Number(acceptedDcu);
    const [usage, created] = await AuctionUsage.findOrCreate({
      where: { deal_id: deal.id, period },
      defaults: {
        deal_id: deal.id,
        period,
        provider_dcu: upstream,
        platform_dcu: platform,
        diff_dcu: diff,
        diff_rate: upstream === 0 ? null : Math.abs(diff) / upstream,
        accepted_dcu: accepted,
      },
    });
    if (!created) {
      if (usage.status === 'confirmed') throw new AppError('已确认用量不可覆盖');
      await usage.update({
        provider_dcu: upstream,
        platform_dcu: platform,
        diff_dcu: diff,
        diff_rate: upstream === 0 ? null : Math.abs(diff) / upstream,
        accepted_dcu: accepted,
      });
    }
    ok(res, usage);
  } catch (error) {
    next(error);
  }
});

router.post('/deals/:id/usages/:usageId/confirm', ...staff, async (req, res, next) => {
  const transaction = await sequelize.transaction();
  try {
    const deal = await AuctionDeal.findByPk(req.params.id, { transaction, lock: transaction.LOCK.UPDATE });
    if (!deal) throw new AppError('交易不存在', 404);
    const usage = await AuctionUsage.findOne({ where: { id: req.params.usageId, deal_id: deal.id }, transaction, lock: transaction.LOCK.UPDATE });
    if (!usage) throw new AppError('用量记录不存在', 404);
    if (usage.status === 'confirmed') {
      await transaction.commit();
      return ok(res, usage);
    }
    await usage.update({ status: 'confirmed', confirmed_by: req.user.id, confirmed_at: new Date() }, { transaction });
    if (deal.status === '使用中') {
      await deal.update({ status: '待核销', version: deal.version + 1 }, { transaction });
      await AuctionEvent.create({
        deal_id: deal.id, from_status: '使用中', to_status: '待核销', event_type: 'transition',
        occurred_at: new Date(), remark: `用量周期 ${usage.period} 已核对`,
        customer_visible: true, customer_visible_remark: `用量周期 ${usage.period} 已登记`,
        operator_id: req.user.id,
      }, { transaction });
    }
    await transaction.commit();
    ok(res, usage);
  } catch (error) {
    await transaction.rollback();
    next(error);
  }
});

router.post('/deals/:id/usages/:usageId/writeoff', ...staff, async (req, res, next) => {
  const transaction = await sequelize.transaction();
  try {
    const deal = await AuctionDeal.findByPk(req.params.id, { transaction, lock: transaction.LOCK.UPDATE });
    if (!deal) throw new AppError('交易不存在', 404);
    if (!['待核销', '已核销'].includes(deal.status)) throw new AppError('当前交易状态不可核销');
    const usage = await AuctionUsage.findOne({
      where: { id: req.params.usageId, deal_id: deal.id, status: 'confirmed' },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!usage) throw new AppError('请先确认用量记录');
    const fromStatus = deal.status;
    await deal.update({
      status: '已核销',
      written_off_dcu: usage.accepted_dcu,
      version: deal.version + 1,
    }, { transaction });
    await AuctionEvent.create({
      deal_id: deal.id,
      from_status: fromStatus,
      to_status: '已核销',
      event_type: 'transition',
      occurred_at: new Date(),
      remark: `核销周期 ${usage.period}，核销量 ${usage.accepted_dcu} DCU`,
      customer_visible: true,
      customer_visible_remark: `已核销 ${usage.accepted_dcu} DCU`,
      operator_id: req.user.id,
    }, { transaction });
    await transaction.commit();
    ok(res, { usage, deal_id: deal.id, status: toApiStatus('已核销') });
  } catch (error) {
    await transaction.rollback();
    next(error);
  }
});

router.post('/deals/:id/settlements', ...staff, async (req, res, next) => {
  try {
    const deal = await AuctionDeal.findByPk(req.params.id);
    if (!deal) throw new AppError('交易不存在', 404);
    // 结算仅可从「已核销」经专用流程创建，禁止从待开拍/竞价中等早期状态直接跳到结算
    if (deal.status !== '已核销') throw new AppError('仅已核销交易可创建结算单');
    const { usage_id: usageId, unit_price: unitPrice, tax_note: taxNote } = req.body || {};
    const usage = await AuctionUsage.findOne({ where: { id: usageId, deal_id: deal.id, status: 'confirmed' } });
    if (!usage) throw new AppError('请先选择已确认的用量记录');
    const price = unitPrice == null || unitPrice === '' ? Number(deal.settlement_unit_price || 0) : Number(unitPrice);
    if (!Number.isFinite(price) || price < 0) throw new AppError('结算单价无效');
    if (deal.provider_id && unitPrice == null && !deal.settlement_unit_price) {
      throw new AppError('请填写供应商结算单价');
    }
    const amount = Math.round(Number(usage.accepted_dcu) * price * 100) / 100;
    const settlement = await AuctionSettlement.create({
      deal_id: deal.id,
      writeoff_dcu: usage.accepted_dcu,
      unit_price: price,
      amount,
      tax_note: taxNote || deal.settlement_tax_note || null,
    });
    await deal.update({ settlement_unit_price: price, settlement_tax_note: taxNote || deal.settlement_tax_note || null });
    ok(res, settlement);
  } catch (error) {
    next(error);
  }
});

router.post('/deals/:id/settlements/:settlementId/confirm', ...staff, async (req, res, next) => {
  const transaction = await sequelize.transaction();
  try {
    const deal = await AuctionDeal.findByPk(req.params.id, { transaction, lock: transaction.LOCK.UPDATE });
    if (!deal) throw new AppError('交易不存在', 404);
    const settlement = await AuctionSettlement.findOne({
      where: { id: req.params.settlementId, deal_id: deal.id },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!settlement) throw new AppError('结算单不存在', 404);
    if (settlement.status === 'confirmed') {
      await transaction.commit();
      return ok(res, settlement);
    }
    // 与常规状态机一致：结算确认只能从「已核销」推进到「已结算」
    if (deal.status !== '已核销') throw new AppError('仅已核销交易可确认结算');
    await settlement.update({ status: 'confirmed', confirmed_by: req.user.id, settled_at: new Date() }, { transaction });
    await deal.update({
      status: '已结算',
      written_off_dcu: settlement.writeoff_dcu,
      settlement_unit_price: settlement.unit_price,
      settlement_amount: settlement.amount,
      version: deal.version + 1,
    }, { transaction });
    await AuctionEvent.create({
      deal_id: deal.id, from_status: deal.status, to_status: '已结算', event_type: 'transition',
      occurred_at: new Date(), remark: '供应商结算已确认',
      customer_visible: true, customer_visible_remark: '结算已完成',
      operator_id: req.user.id,
    }, { transaction });
    await transaction.commit();
    ok(res, settlement);
  } catch (error) {
    await transaction.rollback();
    next(error);
  }
});

router.get('/export', authRequired, async (req, res, next) => {
  try {
    // 与列表使用同一套筛选条件，避免导出忽略 status/source/keyword/from/to（M-2）
    const where = buildDealWhere(req);
    const rows = await AuctionDeal.findAll({ where, include: dealInclude, order: [['id', 'DESC']] });
    // 供应商视图在详情中已隐藏客户名称，导出同样不返回该列；成交价为公开字段保留（M-2）
    const columns = ['deal_no', 'title', 'customer_name_snapshot', 'source', 'dcu_amount', 'deal_price', 'status', 'updated_at'];
    if (isSupplier(req)) columns.splice(columns.indexOf('customer_name_snapshot'), 1);
    const csv = [
      columns.join(','),
      ...rows.map((row) => columns.map((field) => {
        const value = field === 'status' ? toApiStatus(row[field]) : row[field];
        return `"${String(value ?? '').replaceAll('"', '""')}"`;
      }).join(',')),
    ].join('\r\n');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="auction-deals.csv"');
    res.send(`\uFEFF${csv}`);
  } catch (error) {
    next(error);
  }
});

export default router;
