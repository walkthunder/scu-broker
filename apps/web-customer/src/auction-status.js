export const AUCTION_STATUS_LABELS = Object.freeze({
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

export const AUCTION_STATUS_CODES = Object.freeze(Object.keys(AUCTION_STATUS_LABELS));

export function auctionStatusLabel(status) {
  return AUCTION_STATUS_LABELS[status] || status || '—';
}
