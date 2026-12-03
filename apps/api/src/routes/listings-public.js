import { Router } from 'express';
import { ListingPlatform, Listing, ListingChannel } from '../models/index.js';
import { ok } from '../utils/errors.js';
import { presentChannel, specSummary, VERIFY_STATUS } from '../services/listing.js';

const router = Router();

/** 挂牌标的聚合（公开）：按机构分组，只展示已发布标的；无报价与收款入口 */
router.get('/listings/aggregated', async (_req, res, next) => {
  try {
    const platforms = await ListingPlatform.findAll({
      where: { active: true },
      order: [['id', 'ASC']],
    });
    const listings = await Listing.findAll({
      where: { is_published: true },
      order: [['id', 'DESC']],
      include: [
        {
          model: ListingChannel,
          as: 'channels',
          include: [{ model: ListingPlatform, as: 'platform' }],
        },
      ],
    });
    const groups = platforms.map((p) => {
      const items = [];
      for (const l of listings) {
        for (const ch of l.channels || []) {
          if (ch.platform_id !== p.id) continue;
          items.push({
            listing_id: l.id,
            name: l.name,
            region: l.region,
            dcu_capacity: l.dcu_capacity,
            spec_summary: specSummary(l),
            verify_status: l.verify_status,
            verify_label: VERIFY_STATUS[l.verify_status] || l.verify_status,
            verify_periods: l.verify_periods,
            channel: presentChannel(ch),
          });
        }
      }
      return { platform: p, items };
    });
    ok(res, groups.filter((g) => g.items.length));
  } catch (e) {
    next(e);
  }
});

export default router;
