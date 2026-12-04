import { DataTypes } from 'sequelize';
import { sequelize } from '../config/database.js';

export const AuctionDeal = sequelize.define(
  'AuctionDeal',
  {
    id: { type: DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
    deal_no: { type: DataTypes.STRING(40), allowNull: false, unique: true },
    customer_user_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
    provider_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
    listing_platform_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
    source: { type: DataTypes.ENUM('jd', 'ali', 'other'), allowNull: false, defaultValue: 'other' },
    source_auction_id: { type: DataTypes.STRING(100), allowNull: true },
    source_url: { type: DataTypes.STRING(1000), allowNull: true },
    title: { type: DataTypes.STRING(255), allowNull: false },
    card_model: { type: DataTypes.STRING(100), allowNull: true },
    dcu_amount: { type: DataTypes.DECIMAL(14, 4), allowNull: true },
    start_price: { type: DataTypes.DECIMAL(14, 2), allowNull: true },
    deposit: { type: DataTypes.DECIMAL(14, 2), allowNull: true },
    auction_start_at: { type: DataTypes.DATE, allowNull: true },
    auction_end_at: { type: DataTypes.DATE, allowNull: true },
    deal_price: { type: DataTypes.DECIMAL(14, 2), allowNull: true },
    deal_at: { type: DataTypes.DATE, allowNull: true },
    payment_amount: { type: DataTypes.DECIMAL(14, 2), allowNull: true },
    paid_at: { type: DataTypes.DATE, allowNull: true },
    delivered_dcu: { type: DataTypes.DECIMAL(14, 4), allowNull: true },
    used_dcu: { type: DataTypes.DECIMAL(14, 4), allowNull: true },
    written_off_dcu: { type: DataTypes.DECIMAL(14, 4), allowNull: true },
    settlement_unit_price: { type: DataTypes.DECIMAL(14, 4), allowNull: true },
    settlement_amount: { type: DataTypes.DECIMAL(14, 2), allowNull: true },
    settlement_tax_note: { type: DataTypes.STRING(100), allowNull: true },
    status: {
      type: DataTypes.ENUM(
        '待开拍',
        '竞价中',
        '已成交',
        '流拍',
        '已付款',
        '已交付',
        '使用中',
        '待核销',
        '已核销',
        '已结算',
        '已取消',
        '已退款',
        '争议',
      ),
      allowNull: false,
      defaultValue: '待开拍',
    },
    version: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0 },
    dispute_from_status: { type: DataTypes.STRING(20), allowNull: true },
    started_at: { type: DataTypes.DATE, allowNull: true },
    cancelled_at: { type: DataTypes.DATE, allowNull: true },
    refunded_at: { type: DataTypes.DATE, allowNull: true },
    disputed_at: { type: DataTypes.DATE, allowNull: true },
    customer_name_snapshot: { type: DataTypes.STRING(200), allowNull: true },
    provider_name_snapshot: { type: DataTypes.STRING(200), allowNull: true },
    note: { type: DataTypes.TEXT, allowNull: true },
    created_by: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
  },
  {
    tableName: 'auction_deals',
    indexes: [
      { fields: ['customer_user_id', 'status'] },
      { fields: ['status', 'updated_at'] },
    ],
  },
);

export const AuctionEvent = sequelize.define(
  'AuctionEvent',
  {
    id: { type: DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
    deal_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    from_status: { type: DataTypes.STRING(20), allowNull: true },
    to_status: { type: DataTypes.STRING(20), allowNull: true },
    event_type: {
      type: DataTypes.ENUM('transition', 'correction', 'note'),
      allowNull: false,
      defaultValue: 'transition',
    },
    occurred_at: { type: DataTypes.DATE, allowNull: false },
    remark: { type: DataTypes.TEXT, allowNull: true },
    customer_visible_remark: { type: DataTypes.TEXT, allowNull: true },
    customer_visible: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
    correction_of_event_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
    correction_data: { type: DataTypes.JSON, allowNull: true },
    operator_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
  },
  { tableName: 'auction_events', updatedAt: false, indexes: [{ fields: ['deal_id', 'created_at'] }] },
);

export const AuctionAttachment = sequelize.define(
  'AuctionAttachment',
  {
    id: { type: DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
    deal_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    event_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
    type: { type: DataTypes.STRING(50), allowNull: false, defaultValue: 'general' },
    file_name: { type: DataTypes.STRING(255), allowNull: false },
    object_key: { type: DataTypes.STRING(500), allowNull: false },
    content_hash: { type: DataTypes.STRING(64), allowNull: true },
    customer_visible: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
    uploaded_by: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
  },
  { tableName: 'auction_attachments', updatedAt: false, indexes: [{ fields: ['deal_id', 'event_id'] }] },
);

export const AuctionUsage = sequelize.define(
  'AuctionUsage',
  {
    id: { type: DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
    deal_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    period: { type: DataTypes.STRING(7), allowNull: false },
    provider_dcu: { type: DataTypes.DECIMAL(14, 4), allowNull: false },
    platform_dcu: { type: DataTypes.DECIMAL(14, 4), allowNull: false },
    diff_dcu: { type: DataTypes.DECIMAL(14, 4), allowNull: false },
    diff_rate: { type: DataTypes.DECIMAL(10, 6), allowNull: true },
    accepted_dcu: { type: DataTypes.DECIMAL(14, 4), allowNull: false },
    status: {
      type: DataTypes.ENUM('draft', 'confirmed'),
      allowNull: false,
      defaultValue: 'draft',
    },
    confirmed_by: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
    confirmed_at: { type: DataTypes.DATE, allowNull: true },
  },
  {
    tableName: 'auction_usages',
    indexes: [{ unique: true, fields: ['deal_id', 'period'] }],
  },
);

export const AuctionSettlement = sequelize.define(
  'AuctionSettlement',
  {
    id: { type: DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
    deal_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    writeoff_dcu: { type: DataTypes.DECIMAL(14, 4), allowNull: false },
    unit_price: { type: DataTypes.DECIMAL(14, 4), allowNull: false },
    amount: { type: DataTypes.DECIMAL(14, 2), allowNull: false },
    tax_note: { type: DataTypes.STRING(100), allowNull: true },
    status: {
      type: DataTypes.ENUM('draft', 'confirmed'),
      allowNull: false,
      defaultValue: 'draft',
    },
    settled_at: { type: DataTypes.DATE, allowNull: true },
    voucher_key: { type: DataTypes.STRING(500), allowNull: true },
    confirmed_by: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
  },
  { tableName: 'auction_settlements' },
);
