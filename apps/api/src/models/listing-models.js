import { DataTypes } from 'sequelize';
import { sequelize } from '../config/database.js';

/** 标的模块（挂牌聚合）扩展表，关联在 models/index.js 中挂接 */

/** 挂牌机构主数据（拍卖企业 / 产权交易机构等持牌机构） */
export const ListingPlatform = sequelize.define(
  'ListingPlatform',
  {
    id: { type: DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
    name: { type: DataTypes.STRING(100), allowNull: false },
    type: {
      type: DataTypes.ENUM('auction', 'exchange', 'other'),
      allowNull: false,
      defaultValue: 'auction',
    },
    website: { type: DataTypes.STRING(255), allowNull: true },
    contact_name: { type: DataTypes.STRING(100), allowNull: true },
    contact_phone: { type: DataTypes.STRING(50), allowNull: true },
    active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
    note: { type: DataTypes.STRING(255), allowNull: true },
    deleted_at: { type: DataTypes.DATE, allowNull: true },
  },
  { tableName: 'listing_platforms' },
);

/** 标的：算力服务容量使用权，规格字段由平台统一对齐（单一数据源） */
export const Listing = sequelize.define(
  'Listing',
  {
    id: { type: DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
    name: { type: DataTypes.STRING(200), allowNull: false },
    sku_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
    supplier_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
    // 规格向量（发布后不可单方修改）
    card_model: { type: DataTypes.STRING(100), allowNull: true },
    card_count: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
    interconnect: { type: DataTypes.STRING(100), allowNull: true },
    vram: { type: DataTypes.STRING(50), allowNull: true },
    cpu: { type: DataTypes.STRING(100), allowNull: true },
    storage: { type: DataTypes.STRING(100), allowNull: true },
    network: { type: DataTypes.STRING(100), allowNull: true },
    region: { type: DataTypes.STRING(50), allowNull: true },
    service_months: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
    availability_threshold: { type: DataTypes.DECIMAL(5, 2), allowNull: true },
    dcu_capacity: { type: DataTypes.DECIMAL(14, 4), allowNull: true },
    // 核验状态（M2–M4 未上线前手工维护）
    verify_status: {
      type: DataTypes.ENUM('none', 'pending', 'verified'),
      allowNull: false,
      defaultValue: 'none',
    },
    verify_periods: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0 },
    is_published: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
    published_at: { type: DataTypes.DATE, allowNull: true },
    note: { type: DataTypes.TEXT, allowNull: true },
    created_by: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
  },
  { tableName: 'listings' },
);

/** 挂牌渠道：同一标的可在多家机构挂牌，价格与竞价要素由各机构维护 */
export const ListingChannel = sequelize.define(
  'ListingChannel',
  {
    id: { type: DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
    listing_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    platform_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    venue_code: { type: DataTypes.STRING(100), allowNull: true },
    channel_label: { type: DataTypes.STRING(100), allowNull: true },
    start_price: { type: DataTypes.DECIMAL(14, 2), allowNull: true },
    deposit: { type: DataTypes.DECIMAL(14, 2), allowNull: true },
    bid_increment: { type: DataTypes.DECIMAL(14, 2), allowNull: true },
    bid_start_at: { type: DataTypes.DATE, allowNull: true },
    bid_end_at: { type: DataTypes.DATE, allowNull: true },
    delay_rule: {
      type: DataTypes.STRING(255),
      allowNull: true,
      defaultValue: '自由竞价 24 小时，结束前 5 分钟出价延时 5 分钟',
    },
    current_price: { type: DataTypes.DECIMAL(14, 2), allowNull: true },
    bid_count: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0 },
    result: {
      type: DataTypes.ENUM('none', 'deal', 'unsold'),
      allowNull: false,
      defaultValue: 'none',
    },
    deal_price: { type: DataTypes.DECIMAL(14, 2), allowNull: true },
    deal_at: { type: DataTypes.DATE, allowNull: true },
    referral_url: { type: DataTypes.STRING(500), allowNull: true },
    note: { type: DataTypes.STRING(255), allowNull: true },
  },
  {
    tableName: 'listing_channels',
    indexes: [{ fields: ['listing_id'] }, { fields: ['platform_id'] }],
  },
);
