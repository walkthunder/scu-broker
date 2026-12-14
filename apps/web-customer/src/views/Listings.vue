<script setup>
import { computed, onMounted, ref } from 'vue';
import { api } from '../api';
import { AUCTION_STATUS_CODES, auctionStatusLabel } from '../auction-status';

const deals = ref([]);
const loading = ref(true);
const error = ref('');
const filters = ref({ status: '', platform: '', keyword: '' });
const appliedFilters = ref({ status: '', platform: '', keyword: '' });
const statuses = AUCTION_STATUS_CODES.filter((status) => status !== 'cancelled');
const platforms = computed(() => {
  const unique = new Map();
  for (const deal of deals.value) {
    if (deal.listing_platform) {
      unique.set(String(deal.listing_platform.id), {
        value: String(deal.listing_platform.id),
        label: deal.listing_platform.name,
      });
    } else if (deal.source) {
      const sourceLabels = { jd: '京东拍卖', ali: '阿里拍卖', other: '其他平台' };
      unique.set(deal.source, { value: deal.source, label: sourceLabels[deal.source] || '其他平台' });
    }
  }
  return [...unique.values()];
});
const rows = computed(() => deals.value.filter((deal) =>
  (!appliedFilters.value.status || deal.status === appliedFilters.value.status) &&
  (!appliedFilters.value.platform || String(deal.listing_platform?.id ?? deal.source) === appliedFilters.value.platform) &&
  (!appliedFilters.value.keyword || [deal.title, deal.deal_no, deal.source_auction_id]
    .some((value) => value?.toLowerCase().includes(appliedFilters.value.keyword))),
));

function submitFilters() {
  appliedFilters.value = {
    ...filters.value,
    keyword: filters.value.keyword.trim().toLowerCase(),
  };
}

async function load() {
  loading.value = true;
  error.value = '';
  try {
    deals.value = (await api('/auction/listings')).data || [];
  } catch (requestError) {
    error.value = requestError.message || '加载标的失败';
  } finally {
    loading.value = false;
  }
}

function money(value) {
  return value == null
    ? '—'
    : `¥${Number(value).toLocaleString('zh-CN', { maximumFractionDigits: 2 })}`;
}

function quantity(value) {
  return value == null
    ? '—'
    : Number(value).toLocaleString('zh-CN', { maximumFractionDigits: 4 });
}

function date(value) {
  return value
    ? new Date(value).toLocaleString('zh-CN', {
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      })
    : '—';
}

function platformLabel(deal) {
  return deal.listing_platform?.name || ({ jd: '京东拍卖', ali: '阿里拍卖', other: '其他平台' })[deal.source] || '其他平台';
}

function safeUrl(value) {
  try {
    const url = new URL(value);
    return ['http:', 'https:'].includes(url.protocol) ? url.href : null;
  } catch {
    return null;
  }
}

onMounted(load);
</script>

<template>
  <section class="listings-page">
    <header class="listings-heading">
      <h1 class="page-title">标的列表</h1>
    </header>
    <form class="listings-filters" @submit.prevent="submitFilters">
      <el-select v-model="filters.status" aria-label="筛选交易状态" clearable placeholder="全部状态">
        <el-option label="全部状态" value="" />
        <el-option v-for="item in statuses" :key="item" :label="auctionStatusLabel(item)" :value="item" />
      </el-select>
      <el-select v-model="filters.platform" aria-label="筛选挂牌机构" clearable placeholder="全部挂牌机构">
        <el-option label="全部挂牌机构" value="" />
        <el-option v-for="item in platforms" :key="item.value" :label="item.label" :value="item.value" />
      </el-select>
      <input v-model="filters.keyword" aria-label="搜索标的名称" placeholder="搜索标的名称或编号" />
      <button type="submit" class="btn-primary">查询</button>
    </form>
    <div class="panel listings-panel">
      <p v-if="loading" class="listings-empty">正在加载标的…</p>
      <p v-else-if="error" class="listings-empty">{{ error }} <button class="btn-secondary" @click="load">重试</button></p>
      <div v-else class="table-scroll">
        <table class="data-table">
          <thead><tr><th>挂牌机构</th><th>标的与竞价信息</th><th>数量</th><th>开拍 / 结束</th><th>价格</th><th>状态</th><th>操作</th></tr></thead>
          <tbody>
            <tr v-for="deal in rows" :key="deal.id">
              <td>{{ platformLabel(deal) }}<small>{{ deal.source_auction_id || deal.deal_no }}</small></td>
              <td>
                <strong>{{ deal.title }}</strong>
                <small v-if="deal.auction_method || deal.usage_period_months">
                  {{ [deal.auction_method, deal.usage_period_months ? `使用期 ${deal.usage_period_months} 个月` : ''].filter(Boolean).join(' · ') }}
                </small>
              </td>
              <td>{{ quantity(deal.dcu_amount) }}<small>DCU</small></td>
              <td>{{ date(deal.auction_start_at) }}<small>至 {{ date(deal.auction_end_at) }}</small></td>
              <td class="listing-price">
                <strong>起拍 {{ money(deal.start_price) }}</strong>
                <small v-if="deal.deal_price != null">成交 {{ money(deal.deal_price) }}<template v-if="deal.deal_at"> · {{ date(deal.deal_at) }}</template></small>
                <small v-if="deal.deposit != null">保证金 {{ money(deal.deposit) }}</small>
              </td>
              <td><span class="listing-tag">{{ auctionStatusLabel(deal.status) }}</span></td>
              <td><a v-if="safeUrl(deal.source_url)" :href="safeUrl(deal.source_url)" target="_blank" rel="noopener noreferrer">前往查看 ↗</a><span v-else>—</span></td>
            </tr>
          </tbody>
        </table>
        <p v-if="!rows.length" class="listings-empty">暂无符合条件的标的</p>
      </div>
    </div>
  </section>
</template>

<style scoped>
.listings-page { max-width: 1280px; margin: 0 auto; padding: 28px 24px; display: grid; gap: 16px; }
.listings-heading { margin-bottom: 0; }
.listings-panel { border-radius: 4px; overflow: hidden; }
.listings-filters { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
.listings-filters .el-select { width: 220px; }
.listings-filters :deep(.el-select__wrapper) { height: 40px; min-height: 40px; }
.listings-filters input { width: 240px; height: 40px; min-height: 40px; padding-top: 0; padding-bottom: 0; box-sizing: border-box; }
.listings-filters button { height: 40px; min-height: 40px; padding-top: 0; padding-bottom: 0; box-sizing: border-box; }
.data-table { width: 100%; min-width: 1040px; border-collapse: collapse; }
.data-table thead { background: #f5f7fa; color: #667085; }
.data-table th { padding: 10px 12px; font-size: 13px; font-weight: 600; white-space: nowrap; }
.data-table td { padding: 9px 12px; vertical-align: middle; line-height: 1.45; }
.data-table tbody tr:nth-child(even) { background: #fafafa; }
.data-table tbody tr:hover { background: #f3f6fb; }
.data-table small { display: block; margin-top: 3px; color: #6b7280; font-size: 12px; line-height: 1.4; }
.listing-price { min-width: 175px; }
.listing-price strong { white-space: nowrap; }
.listing-tag { display: inline-block; border: 1px solid #c0d2fe; background: #eff4ff; color: #2563eb; padding: 4px 10px; border-radius: 4px; white-space: nowrap; }
.listings-empty { text-align: center; padding: 36px 12px; color: #6b7280; }
.data-table a { color: #2563eb; white-space: nowrap; }
@media (max-width: 640px) { .listings-page { padding: 20px 16px; } .listings-filters .el-select, .listings-filters input { flex: 1 1 140px; width: auto; } }
</style>
