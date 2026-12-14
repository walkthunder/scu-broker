<script setup>
import { onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { api } from '../api';
import { auctionStatusLabel } from '../auction-status';

const route = useRoute();
const router = useRouter();
const deal = ref(null);
const error = ref('');
const downloadError = ref('');

onMounted(async () => {
  try {
    deal.value = (await api(`/auction/deals/${route.params.id}`)).data;
  } catch (requestError) {
    error.value = requestError.message || '无法加载交易';
  }
});

function fmt(value) {
  return value ? new Date(value).toLocaleString('zh-CN', { hour12: false }) : '—';
}

function latestStatusChangedAt() {
  const events = deal.value?.events || [];
  return events[events.length - 1]?.occurred_at || deal.value?.updated_at || deal.value?.updatedAt;
}

function customerLabel() {
  return deal.value?.customer?.company_name
    || deal.value?.customer?.name
    || deal.value?.customer_name_snapshot
    || '—';
}

function providerLabel() {
  return deal.value?.provider?.display_name
    || deal.value?.provider?.name
    || deal.value?.provider_name_snapshot
    || '—';
}

async function download(attachment) {
  downloadError.value = '';
  try {
    const token = localStorage.getItem('comprix_customer_token');
    const base = import.meta.env.VITE_API_BASE || '/api';
    const response = await fetch(`${base}/auction/deals/${deal.value.id}/attachments/${attachment.id}/download`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!response.ok) {
      const payload = await response.json().catch(() => ({}));
      throw new Error(payload.message || '附件下载失败，请刷新页面后重试');
    }
    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = attachment.file_name;
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch (requestError) {
    downloadError.value = requestError.message || '附件下载失败，请稍后重试';
  }
}
</script>

<template>
  <section class="auction-customer-page">
    <button class="btn-ghost back-button" @click="router.push('/auction-deals')">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19 12H5m7 7-7-7 7-7" /></svg>
      <span>返回</span>
    </button>
    <div v-if="error" class="panel detail-state">{{ error }}</div>
    <template v-else-if="deal">
      <header class="detail-heading panel">
        <div>
          <p class="auction-eyebrow">{{ deal.deal_no }}</p>
          <h1 class="page-title">{{ deal.title }}</h1>
          <p class="page-desc">{{ deal.dcu_amount || '—' }} DCU</p>
        </div>
        <span class="auction-status">{{ auctionStatusLabel(deal.status) }}</span>
      </header>

      <div class="detail-grid">
        <div class="detail-main">
          <section class="panel detail-section">
            <h2>交易信息</h2>
            <dl class="detail-fields">
              <div><dt>挂牌渠道</dt><dd>{{ deal.listing_platform?.name || ({ jd: '京东拍卖', ali: '阿里拍卖', other: '其他' })[deal.source] || '—' }}</dd></div>
              <div><dt>挂牌编号</dt><dd>{{ deal.source_auction_id || '—' }}</dd></div>
              <div><dt>客户</dt><dd>{{ customerLabel() }}</dd></div>
              <div><dt>供应商</dt><dd>{{ providerLabel() }}</dd></div>
              <div><dt>成交金额</dt><dd>{{ deal.deal_price ? `¥${Number(deal.deal_price).toLocaleString('zh-CN')}` : '—' }}</dd></div>
              <div><dt>成交时间</dt><dd>{{ fmt(deal.deal_at) }}</dd></div>
              <div><dt>付款时间</dt><dd>{{ fmt(deal.paid_at) }}</dd></div>
              <div><dt>交付 DCU</dt><dd>{{ deal.delivered_dcu || '—' }}</dd></div>
              <div><dt>最后更新</dt><dd>{{ fmt(latestStatusChangedAt()) }}</dd></div>
            </dl>
            <a v-if="deal.source_url" class="source-link" :href="deal.source_url" target="_blank" rel="noopener noreferrer">打开拍卖来源 ↗</a>
          </section>

          <section class="panel detail-section">
            <h2>用量与结算</h2>
            <div v-if="!(deal.usages || []).length" class="empty-note">暂无已确认用量记录</div>
            <div v-for="usage in deal.usages || []" :key="usage.id" class="usage-row">
              <strong>{{ usage.period }}</strong>
              <span>核销 {{ usage.accepted_dcu }} DCU</span>
              <span>差异 {{ usage.diff_dcu }} DCU</span>
            </div>
            <div v-for="settlement in deal.settlements || []" :key="settlement.id" class="usage-row">
              <strong>结算</strong><span>¥{{ settlement.amount }}</span><span>{{ settlement.tax_note || '税务口径按登记' }}</span>
            </div>
          </section>

          <section class="panel detail-section">
            <h2>附件</h2>
            <div v-if="!(deal.attachments || []).length" class="empty-note">暂无可查看凭证</div>
            <button v-for="attachment in deal.attachments || []" :key="attachment.id" class="attachment-link" @click="download(attachment)">
              {{ attachment.type === 'customer_contract' ? '客户合同 · ' : '' }}{{ attachment.file_name }} <span>下载</span>
            </button>
            <p v-if="downloadError" class="download-error">{{ downloadError }}</p>
          </section>
        </div>

        <aside class="panel detail-section timeline">
          <h2>状态时间线</h2>
          <ol>
            <li v-for="event in deal.events || []" :key="event.id">
              <span class="timeline-dot" />
              <time>{{ fmt(event.occurred_at) }}</time>
              <strong>{{ event.to_status ? auctionStatusLabel(event.to_status) : '更正' }}</strong>
            </li>
          </ol>
        </aside>
      </div>
      <p class="auction-disclaimer">交易信息以运营登记为准 · 更新于 {{ fmt(latestStatusChangedAt()) }}</p>
    </template>
  </section>
</template>

<style scoped>
.auction-customer-page { width: calc(100% - 64px); margin: 28px 32px; display: grid; gap: 16px; }
.back-button { display: inline-flex; align-items: center; justify-self: start; gap: 8px; padding-left: 0; }
.back-button:hover { color: var(--cx-accent); background: transparent; }
.back-button svg { width: 16px; height: 16px; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
.auction-eyebrow { margin: 0 0 8px; color: var(--cx-accent); font: 600 11px 'IBM Plex Mono', monospace; letter-spacing: .1em; }
.detail-heading { padding: 22px; display: flex; justify-content: space-between; gap: 16px; }
.auction-status { align-self: flex-start; border: 1px solid var(--cx-border); padding: 6px 10px; border-radius: 3px; font-size: 12px; }
.timeline-dot { width: 8px; height: 8px; border-radius: 50%; background: var(--cx-accent); flex: 0 0 auto; }
.detail-grid { display: grid; grid-template-columns: minmax(0, 1.6fr) minmax(260px, .8fr); gap: 16px; align-items: start; }
.detail-main { display: grid; gap: 16px; }
.detail-section { padding: 20px; }
.detail-section h2 { margin: 0 0 18px; font-size: 14px; }
.detail-fields { display: grid; grid-template-columns: repeat(2, 1fr); gap: 16px; margin: 0; }
.detail-fields div { min-width: 0; }
.detail-fields dt { color: var(--cx-muted); font-size: 11px; margin-bottom: 5px; }
.detail-fields dd { margin: 0; font-size: 13px; overflow-wrap: anywhere; }
.source-link { display: inline-block; margin-top: 20px; font-size: 12px; }
.empty-note { color: var(--cx-muted); font-size: 12px; }
.download-error { margin: 12px 0 0; color: #b42318; font-size: 12px; }
.usage-row, .attachment-link { display: flex; justify-content: space-between; gap: 12px; padding: 11px 0; border-top: 1px solid var(--cx-border-soft); color: var(--cx-text); font-size: 12px; }
.attachment-link { width: 100%; background: transparent; border-right: 0; border-left: 0; border-bottom: 0; text-align: left; cursor: pointer; }
.attachment-link span { color: var(--cx-accent); }
.timeline ol { margin: 0; padding: 0; list-style: none; }
.timeline li { position: relative; padding: 0 0 22px 20px; border-left: 1px solid var(--cx-border); display: grid; gap: 5px; font-size: 12px; }
.timeline li:last-child { border-left-color: transparent; }
.timeline-dot { position: absolute; left: -4px; top: 3px; width: 7px; height: 7px; }
.timeline time { color: var(--cx-muted); font: 11px 'IBM Plex Mono', monospace; }
.timeline p { margin: 0; color: var(--cx-muted); }
.auction-disclaimer { margin: 0; text-align: right; color: var(--cx-muted); font-size: 11px; }
.detail-state { padding: 24px; }
@media (max-width: 720px) {
  .auction-customer-page { width: calc(100% - 32px); margin: 20px 16px; }
  .detail-grid { grid-template-columns: 1fr; }
}
@media (max-width: 520px) { .detail-fields { grid-template-columns: 1fr 1fr; } .usage-row { flex-wrap: wrap; } }
</style>
