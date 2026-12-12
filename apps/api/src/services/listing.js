/** 标的模块：状态推导与展示装配 */

export const LISTING_STATUS = {
  draft: '草稿',
  upcoming: '即将开始',
  bidding: '竞价中',
  ended: '待登记',
  deal: '已成交',
  unsold: '已流拍',
};

/** 渠道状态：人工登记（成交/流拍）优先，否则按竞价时间推导 */
export function channelStatus(ch, now = new Date()) {
  if (ch.result === 'deal') return 'deal';
  if (ch.result === 'unsold') return 'unsold';
  const start = ch.bid_start_at ? new Date(ch.bid_start_at) : null;
  const end = ch.bid_end_at ? new Date(ch.bid_end_at) : null;
  if (start && now < start) return 'upcoming';
  if (start && (!end || now <= end)) return 'bidding';
  if (end && now > end) return 'ended';
  return 'upcoming';
}

/** 标的整体状态：草稿只看发布标记；已发布按渠道聚合 */
export function listingStatus(listing, now = new Date()) {
  if (!listing.is_published) return 'draft';
  const channels = listing.channels || [];
  if (!channels.length) return 'upcoming';
  const statuses = channels.map((c) => channelStatus(c, now));
  for (const s of ['bidding', 'upcoming', 'ended', 'deal', 'unsold']) {
    if (statuses.includes(s)) return s;
  }
  return 'upcoming';
}

const SPEC_LABELS = [
  ['card_model', '卡型'],
  ['card_count', '卡数量'],
  ['interconnect', '互联'],
  ['vram', '显存'],
  ['cpu', 'CPU'],
  ['storage', '存储'],
  ['network', '网络'],
  ['region', '地域'],
  ['service_months', '服务期'],
  ['availability_threshold', '可用率门限'],
];

export const SPEC_FIELDS = SPEC_LABELS.map(([k]) => k);
const labelOf = Object.fromEntries(SPEC_LABELS);

export const VERIFY_STATUS = {
  none: '未核验',
  pending: '核验已受理',
  verified: '已核验',
};

export function specSummary(l) {
  const parts = [];
  if (l.card_model) parts.push(l.card_count ? `${l.card_model} ${l.card_count} 卡` : l.card_model);
  if (l.interconnect) parts.push(`互联 ${l.interconnect}`);
  if (l.vram) parts.push(`显存 ${l.vram}`);
  if (l.service_months) parts.push(`服务期 ${l.service_months} 个月`);
  if (l.availability_threshold) parts.push(`可用率门限 ${l.availability_threshold}%`);
  return parts.join(' · ');
}

export function presentChannel(ch, now = new Date()) {
  const j = ch.toJSON ? ch.toJSON() : ch;
  return { ...j, status: channelStatus(j, now), status_label: LISTING_STATUS[channelStatus(j, now)] };
}

export function presentListing(l, now = new Date()) {
  const j = l.toJSON ? l.toJSON() : l;
  const channels = (j.channels || []).map((c) => presentChannel(c, now));
  const status = listingStatus({ ...j, channels }, now);
  return {
    ...j,
    channels,
    status,
    status_label: LISTING_STATUS[status],
    verify_label: VERIFY_STATUS[j.verify_status] || j.verify_status,
    spec_summary: specSummary(j),
  };
}

/** 已发布标的的规格字段不可修改；返回第一个被改动的字段中文名，未改动返回 null */
export function specChangeAgainst(listing, body) {
  for (const f of [...SPEC_FIELDS, 'sku_id']) {
    if (!(f in body)) continue;
    const before = listing[f] == null ? null : String(listing[f]);
    const after = body[f] == null || body[f] === '' ? null : String(body[f]);
    if (before !== after) return labelOf[f] || '规格模板';
  }
  return null;
}
