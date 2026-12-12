import { sequelize } from '../src/config/database.js';
import {
  Sku,
  Supplier,
  ListingPlatform,
  Listing,
  ListingChannel,
} from '../src/models/index.js';

const DAY = 24 * 3600 * 1000;

async function run() {
  await sequelize.authenticate();

  const platformDefs = [
    { name: '阿里拍卖', type: 'auction', website: 'https://sf.taobao.com' },
    { name: '京东拍卖', type: 'auction', website: 'https://auction.jd.com' },
    { name: '上海产权交易机构', type: 'exchange' },
    { name: '某持牌拍卖机构', type: 'auction' },
  ];
  const platforms = {};
  for (const def of platformDefs) {
    const [p] = await ListingPlatform.findOrCreate({ where: { name: def.name }, defaults: def });
    platforms[def.name] = p;
  }

  let supplier = await Supplier.findOne({ order: [['id', 'ASC']] });
  if (!supplier) {
    supplier = await Supplier.create({ name: '某智算中心', display_name: '某智算中心' });
  }
  const h100 = await Sku.findOne({ where: { name: 'H100' } });

  const now = Date.now();
  const specs = {
    interconnect: '200G',
    vram: '64GB',
    availability_threshold: 99.5,
    service_months: 3,
  };

  const listings = [
    {
      name: 'DCU 算力服务 · 32 卡 · 华东',
      region: '华东',
      card_model: '海光深算 DCU',
      card_count: 32,
      dcu_capacity: 32,
      verify_status: 'verified',
      verify_periods: 3,
      sku_id: h100?.id || null,
      channels: [
        {
          platform: '阿里拍卖',
          venue_code: 'ZC-2026-1105-0317',
          channel_label: '资产处置频道',
          start_price: 216000,
          deposit: 21600,
          bid_increment: 2000,
          bid_start_at: new Date(now + 2 * DAY),
          bid_end_at: new Date(now + 3 * DAY),
        },
      ],
    },
    {
      name: 'DCU 算力服务 · 64 卡 · 西部',
      region: '西部',
      card_model: '海光深算 DCU',
      card_count: 64,
      dcu_capacity: 64,
      verify_status: 'verified',
      verify_periods: 5,
      channels: [
        {
          platform: '京东拍卖',
          venue_code: 'JD-2026-1103-0092',
          channel_label: '资产频道',
          start_price: 684000,
          bid_increment: 5000,
          current_price: 712000,
          bid_count: 7,
          bid_start_at: new Date(now - 1 * DAY),
          bid_end_at: new Date(now + 1 * DAY),
        },
      ],
    },
    {
      name: 'DCU 算力服务 · 128 卡 · 华北',
      region: '华北',
      card_model: '海光深算 DCU',
      card_count: 128,
      dcu_capacity: 128,
      verify_status: 'verified',
      verify_periods: 2,
      channels: [
        {
          platform: '上海产权交易机构',
          venue_code: 'SH-2026-1108-0021',
          channel_label: '公开挂牌',
          start_price: 1920000,
          deposit: 192000,
          bid_increment: 10000,
          bid_start_at: new Date(now + 5 * DAY),
          bid_end_at: new Date(now + 6 * DAY),
        },
      ],
    },
    {
      name: 'DCU 算力服务 · 256 卡 · 西部',
      region: '西部',
      card_model: '海光深算 DCU',
      card_count: 256,
      dcu_capacity: 256,
      verify_status: 'pending',
      channels: [
        {
          platform: '某持牌拍卖机构',
          venue_code: 'PM-2026-1112-0458',
          channel_label: '公开竞价',
          start_price: 3540000,
          deposit: 354000,
          bid_increment: 20000,
          bid_start_at: new Date(now + 9 * DAY),
          bid_end_at: new Date(now + 10 * DAY),
        },
      ],
    },
    {
      name: 'DCU 算力服务 · 16 卡 · 华东',
      region: '华东',
      card_model: '海光深算 DCU',
      card_count: 16,
      dcu_capacity: 16,
      verify_status: 'verified',
      verify_periods: 1,
      channels: [
        {
          platform: '阿里拍卖',
          venue_code: 'ZC-2026-1028-0174',
          channel_label: '资产处置频道',
          start_price: 74800,
          bid_start_at: new Date(now - 30 * DAY),
          bid_end_at: new Date(now - 29 * DAY),
          result: 'deal',
          deal_price: 82800,
          deal_at: new Date(now - 29 * DAY),
        },
      ],
    },
  ];

  for (const def of listings) {
    const exists = await Listing.findOne({ where: { name: def.name } });
    if (exists) continue;
    const { channels, ...fields } = def;
    const listing = await Listing.create({
      ...specs,
      ...fields,
      supplier_id: supplier.id,
      is_published: true,
      published_at: new Date(),
    });
    for (const c of channels || []) {
      const { platform, ...rest } = c;
      await ListingChannel.create({
        ...rest,
        listing_id: listing.id,
        platform_id: platforms[platform].id,
      });
    }
  }

  const count = await Listing.count();
  console.log(`[seed-listings] done, listings=${count}`);
  await sequelize.close();
}

run().catch((e) => {
  console.error(e);
  process.exit(1);
});
