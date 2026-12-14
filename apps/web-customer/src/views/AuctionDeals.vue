<script setup>
import { computed, onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import { api } from '../api';
import { AUCTION_STATUS_CODES, auctionStatusLabel } from '../auction-status';

const router = useRouter();
const deals = ref([]);
const loading = ref(false);
const error = ref('');
const filters = ref({ status: '', platform: '', from: '', to: '', keyword: '' });
const appliedFilters = ref({ status: '', platform: '', from: '', to: '', keyword: '' });
const statuses = AUCTION_STATUS_CODES;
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
const rows = computed(() => {
  const keyword = appliedFilters.value.keyword;
  const from = appliedFilters.value.from ? new Date(`${appliedFilters.value.from}T00:00:00`).getTime() : null;
  const to = appliedFilters.value.to ? new Date(`${appliedFilters.value.to}T23:59:59.999`).getTime() : null;
  return deals.value.filter((deal) => {
    const createdAt = deal.created_at ? new Date(deal.created_at).getTime() : null;
    return (!appliedFilters.value.status || deal.status === appliedFilters.value.status) &&
      (!appliedFilters.value.platform || String(deal.listing_platform?.id ?? deal.source) === appliedFilters.value.platform) &&
      (from === null || (createdAt !== null && createdAt >= from)) &&
      (to === null || (createdAt !== null && createdAt <= to)) &&
      (!keyword || [deal.title, deal.deal_no].some((value) => value?.toLowerCase().includes(keyword)));
  });
});

async function load() {
  loading.value = true;
  error.value = '';
  try {
    deals.value = (await api('/auction/deals')).data || [];
  } catch (requestError) {
    error.value = requestError.message || '加载交易失败';
  } finally {
    loading.value = false;
  }
}

function submitFilters() {
  appliedFilters.value = {
    ...filters.value,
    keyword: filters.value.keyword.trim().toLowerCase(),
  };
}

function openDeal(deal) {
  router.push({ name: 'auction-deal-detail', params: { id: deal.id } });
}

function fmt(value) {
  return value ? new Date(value).toLocaleString('zh-CN', { hour12: false }) : '—';
}

function money(value) {
  return value == null ? '—' : `¥${Number(value).toLocaleString('zh-CN')}`;
}

function platformLabel(deal) {
  return deal.listing_platform?.name || ({ jd: '京东拍卖', ali: '阿里拍卖', other: '其他平台' })[deal.source] || '—';
}

function customerLabel(deal) {
  return deal.customer?.company_name || deal.customer?.name || deal.customer_name_snapshot || '—';
}

function providerLabel(deal) {
  return deal.provider?.display_name || deal.provider?.name || deal.provider_name_snapshot || '—';
}

onMounted(load);
</script>

<template>
  <section class="auction-customer-page">
    <header class="auction-page-heading">
      <div>
        <h1 class="page-title">我的交易</h1>
      </div>
    </header>

    <form class="auction-toolbar" @submit.prevent="submitFilters">
      <el-select v-model="filters.status" class="auction-filter-select" clearable :teleported="false" :fit-input-width="true" placeholder="全部状态">
        <el-option v-for="status in statuses" :key="status" :label="auctionStatusLabel(status)" :value="status" />
      </el-select>
      <el-select v-model="filters.platform" class="auction-filter-select" clearable :teleported="false" :fit-input-width="true" placeholder="全部挂牌渠道">
        <el-option v-for="platform in platforms" :key="platform.value" :label="platform.label" :value="platform.value" />
      </el-select>
      <el-date-picker v-model="filters.from" type="date" value-format="YYYY-MM-DD" placeholder="开始日期" />
      <el-date-picker v-model="filters.to" type="date" value-format="YYYY-MM-DD" placeholder="结束日期" />
      <el-input v-model="filters.keyword" clearable placeholder="标的名称或交易号" />
      <button type="submit" class="btn-primary">查询</button>
    </form>

    <div v-if="error" class="auction-state panel">
      {{ error }}
      <button class="btn-secondary" @click="load">重试</button>
    </div>
    <div v-else-if="!loading && !deals.length" class="auction-state panel">
      <strong>还没有指派给你的交易</strong>
      <span>只有指派给当前登录账号的交易才会显示；如确认已指派，请运营核对客户账号是否匹配。</span>
    </div>
    <div v-else class="auction-table-wrap">
      <el-table v-loading="loading" :data="rows" size="small" stripe :fit="false" class="auction-deals-table">
        <el-table-column prop="deal_no" label="交易号" width="180" show-overflow-tooltip />
        <el-table-column prop="title" label="标的" min-width="240" show-overflow-tooltip />
        <el-table-column label="挂牌渠道" width="150" show-overflow-tooltip>
          <template #default="{ row }">{{ platformLabel(row) }}</template>
        </el-table-column>
        <el-table-column label="客户" width="180" show-overflow-tooltip>
          <template #default="{ row }">{{ customerLabel(row) }}</template>
        </el-table-column>
        <el-table-column label="供应商" width="180" show-overflow-tooltip>
          <template #default="{ row }">{{ providerLabel(row) }}</template>
        </el-table-column>
        <el-table-column prop="dcu_amount" label="DCU" width="120" />
        <el-table-column label="成交价" width="150">
          <template #default="{ row }">{{ money(row.deal_price) }}</template>
        </el-table-column>
        <el-table-column label="状态" width="110">
          <template #default="{ row }"><el-tag type="primary" effect="light">{{ auctionStatusLabel(row.status) }}</el-tag></template>
        </el-table-column>
        <el-table-column label="状态修改时间" width="190">
          <template #default="{ row }">{{ fmt(row.status_changed_at || row.updated_at) }}</template>
        </el-table-column>
        <el-table-column label="操作" width="90" fixed="right">
          <template #default="{ row }">
            <el-button link type="primary" @click="openDeal(row)">详情</el-button>
          </template>
        </el-table-column>
        <template #empty>
          <span>{{ loading ? '正在加载交易…' : '暂无符合条件的交易' }}</span>
        </template>
      </el-table>
    </div>

    <p class="auction-disclaimer">交易信息以运营登记为准。</p>
  </section>
</template>

<style scoped>
.auction-customer-page { width: calc(100% - 64px); margin: 28px 32px; display: grid; gap: 16px; }
.auction-page-heading { display: flex; justify-content: space-between; align-items: end; gap: 16px; }
.auction-count { color: var(--cx-muted); font: 12px 'IBM Plex Mono', monospace; padding-bottom: 5px; }
.auction-toolbar { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
.auction-filter-select { width: 220px; flex: 0 0 220px; }
.auction-toolbar > .el-input { width: 240px; }
.auction-toolbar :deep(.el-select__wrapper),
.auction-toolbar :deep(.el-input__wrapper) { min-height: 40px; }
.auction-toolbar :deep(.el-date-editor) { width: 200px; height: 40px; }
.auction-toolbar button { height: 40px; min-height: 40px; padding-top: 0; padding-bottom: 0; }
.auction-table-wrap { min-width: 0; overflow-x: auto; }
.auction-deals-table { width: 100%; }
.auction-deals-table :deep(.el-table__cell) { padding: 8px 0; }
.auction-deals-table :deep(.cell) { white-space: nowrap; }
.auction-state { min-height: 160px; display: grid; place-content: center; justify-items: center; gap: 12px; color: var(--cx-muted); padding: 28px; text-align: center; }
.auction-state strong { color: var(--cx-text); font-size: 15px; }
.auction-disclaimer { margin: 0; color: var(--cx-muted); text-align: right; font-size: 12px; }
@media (max-width: 720px) {
  .auction-customer-page { width: calc(100% - 32px); margin: 20px 16px; }
  .auction-page-heading { align-items: flex-start; }
  .auction-filter-select, .auction-toolbar > .el-input, .auction-toolbar :deep(.el-date-editor) { flex: 1 1 180px; width: auto; }
}
</style>
