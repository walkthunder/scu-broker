import { Router } from 'express';
import { Op } from 'sequelize';
import { Sku, Supplier, ListingPlatform, Listing, ListingChannel } from '../models/index.js';
import { authRequired, requireRoles } from '../middleware/auth.js';
import { AppError, ok } from '../utils/errors.js';
import { presentListing, specChangeAgainst, SPEC_FIELDS } from '../services/listing.js';

const router = Router();
const staff = [authRequired, requireRoles('broker', 'admin')];

const LISTING_INCLUDE = [
  { model: Sku, as: 'sku', attributes: ['id', 'name', 'type', 'unit'] },
  { model: Supplier, as: 'supplier', attributes: ['id', 'name', 'display_name'] },
  {
    model: ListingChannel,
    as: 'channels',
    include: [{ model: ListingPlatform, as: 'platform' }],
  },
];

const CHANNEL_FIELDS = [
  'platform_id',
  'venue_code',
  'channel_label',
  'start_price',
  'deposit',
  'bid_increment',
  'bid_start_at',
  'bid_end_at',
  'delay_rule',
  'current_price',
  'bid_count',
  'result',
  'deal_price',
  'deal_at',
  'referral_url',
  'note',
];

const BODY_FIELDS = [
  'name',
  'sku_id',
  'supplier_id',
  ...SPEC_FIELDS,
  'dcu_capacity',
  'verify_status',
  'verify_periods',
  'note',
];

function pick(body, fields) {
  const out = {};
  for (const f of fields) {
    if (f in body) out[f] = body[f] === '' ? null : body[f];
  }
  return out;
}

// —— 挂牌机构 ——
router.get('/platforms', ...staff, async (_req, res, next) => {
  try {
    const rows = await ListingPlatform.findAll({ order: [['id', 'ASC']] });
    ok(res, rows);
  } catch (e) {
    next(e);
  }
});

router.post('/platforms', ...staff, async (req, res, next) => {
  try {
    const { name } = req.body || {};
    if (!name) throw new AppError('机构名称必填');
    const row = await ListingPlatform.create(
      pick(req.body, ['name', 'type', 'website', 'contact_name', 'contact_phone', 'active', 'note']),
    );
    ok(res, row);
  } catch (e) {
    next(e);
  }
});

router.put('/platforms/:id', ...staff, async (req, res, next) => {
  try {
    const row = await ListingPlatform.findByPk(req.params.id);
    if (!row) throw new AppError('机构不存在', 404);
    await row.update(
      pick(req.body, ['name', 'type', 'website', 'contact_name', 'contact_phone', 'active', 'note']),
    );
    ok(res, row);
  } catch (e) {
    next(e);
  }
});

// —— 标的 ——
router.get('/listings', ...staff, async (req, res, next) => {
  try {
    const { status, platform_id, keyword } = req.query;
    const where = {};
    if (keyword) where.name = { [Op.like]: `%${keyword}%` };
    const rows = await Listing.findAll({
      where,
      include: LISTING_INCLUDE,
      order: [['id', 'DESC']],
    });
    let list = rows.map((r) => presentListing(r));
    if (platform_id) {
      const pid = Number(platform_id);
      list = list.filter((l) => l.channels.some((c) => c.platform_id === pid));
    }
    if (status) list = list.filter((l) => l.status === status);
    ok(res, list);
  } catch (e) {
    next(e);
  }
});

router.get('/listings/:id', ...staff, async (req, res, next) => {
  try {
    const row = await Listing.findByPk(req.params.id, { include: LISTING_INCLUDE });
    if (!row) throw new AppError('标的不存在', 404);
    ok(res, presentListing(row));
  } catch (e) {
    next(e);
  }
});

async function replaceChannels(listing, channels) {
  if (!Array.isArray(channels)) return;
  await ListingChannel.destroy({ where: { listing_id: listing.id } });
  for (const c of channels) {
    if (!c.platform_id) throw new AppError('渠道必须选择挂牌机构');
    await ListingChannel.create({ ...pick(c, CHANNEL_FIELDS), listing_id: listing.id });
  }
}

router.post('/listings', ...staff, async (req, res, next) => {
  try {
    const { name, publish } = req.body || {};
    if (!name) throw new AppError('标的名称必填');
    const row = await Listing.create({
      ...pick(req.body, BODY_FIELDS),
      created_by: req.user.id,
    });
    await replaceChannels(row, req.body.channels);
    if (publish) await row.update({ is_published: true, published_at: new Date() });
    const full = await Listing.findByPk(row.id, { include: LISTING_INCLUDE });
    ok(res, presentListing(full));
  } catch (e) {
    next(e);
  }
});

router.put('/listings/:id', ...staff, async (req, res, next) => {
  try {
    const row = await Listing.findByPk(req.params.id, { include: LISTING_INCLUDE });
    if (!row) throw new AppError('标的不存在', 404);
    // 发布后规格字段锁定，只能追加说明
    if (row.is_published) {
      const changed = specChangeAgainst(row, req.body || {});
      if (changed) throw new AppError(`标的已发布，${changed}不可修改，只能追加说明`);
    }
    await row.update(pick(req.body, BODY_FIELDS));
    await replaceChannels(row, req.body.channels);
    if (req.body.publish && !row.is_published) {
      await row.update({ is_published: true, published_at: new Date() });
    }
    const full = await Listing.findByPk(row.id, { include: LISTING_INCLUDE });
    ok(res, presentListing(full));
  } catch (e) {
    next(e);
  }
});

router.post('/listings/:id/publish', ...staff, async (req, res, next) => {
  try {
    const row = await Listing.findByPk(req.params.id);
    if (!row) throw new AppError('标的不存在', 404);
    if (!row.is_published) await row.update({ is_published: true, published_at: new Date() });
    ok(res, row);
  } catch (e) {
    next(e);
  }
});

router.delete('/listings/:id', ...staff, async (req, res, next) => {
  try {
    const row = await Listing.findByPk(req.params.id);
    if (!row) throw new AppError('标的不存在', 404);
    if (row.is_published) throw new AppError('已发布的标的不能删除');
    await ListingChannel.destroy({ where: { listing_id: row.id } });
    await row.destroy();
    ok(res, { id: row.id });
  } catch (e) {
    next(e);
  }
});

export default router;
