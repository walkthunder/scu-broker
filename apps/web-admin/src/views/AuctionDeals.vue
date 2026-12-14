<script setup>
import { onMounted, reactive, ref } from 'vue';
import { ElMessage } from 'element-plus';
import { Delete } from '@element-plus/icons-vue';
import { api } from '../api';

const rows = ref([]);
const customers = ref([]);
const providers = ref([]);
const platforms = ref([]);
const loading = ref(false);
const dialog = ref(false);
const detail = ref(null);
const transitionDialog = ref(false);
const transitionRow = ref(null);
const allowedTransitionStatuses = ref([]);
const transitionTarget = ref('');
const transitionRemark = ref('');
const transitionSaving = ref(false);
const transitionFields = reactive({});
const attachmentInput = ref(null);
const contractInput = ref(null);
const contractFile = ref(null);
const filter = reactive({ status: '', listing_platform_id: '', customer_user_id: '', from: '', to: '', keyword: '' });
const form = reactive({});
// 状态转换表由后端 /auction/transitions 单一来源提供，避免前后端硬编码漂移
const statusTransitions = ref({});
const statusLabels = Object.freeze({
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

function statusLabel(status) {
  return statusLabels[status] || status || '—';
}

function resetForm() {
  Object.assign(form, {
    id: null, customer_user_id: null, provider_id: null, listing_platform_id: null, source_auction_id: '',
    source_url: '', title: '', auction_method: '', usage_period_months: '',
    dcu_amount: '', start_price: '', deposit: '',
    auction_start_at: '', auction_end_at: '', status: 'pending_auction', note: '',
  });
}

async function load() {
  loading.value = true;
  try {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(filter)) if (value) params.set(key, value);
    const [dealResult, customerResult, providerResult, platformResult, transitionsResult] = await Promise.all([
      api(`/auction/deals?${params}`),
      api('/auction/admin/customers'),
      api('/auction/admin/providers'),
      api('/admin/listing-center/platforms'),
      api('/auction/transitions'),
    ]);
    rows.value = dealResult.data || [];
    customers.value = customerResult.data || [];
    providers.value = providerResult.data || [];
    platforms.value = platformResult.data || [];
    statusTransitions.value = transitionsResult.data || {};
  } catch (error) {
    ElMessage.error(error.message || '加载失败');
  } finally {
    loading.value = false;
  }
}

onMounted(load);

function openCreate() {
  resetForm();
  dialog.value = true;
}

async function openEdit(row) {
  try {
    const latest = (await api(`/auction/deals/${row.id}`)).data;
    Object.assign(form, {
      ...latest,
      auction_start_at: latest.auction_start_at || '',
      auction_end_at: latest.auction_end_at || '',
    });
    dialog.value = true;
  } catch (error) {
    ElMessage.error(error.message || '加载交易详情失败');
  }
}

async function save() {
  const requiredListingFields = [
    ['title', '标的名称'],
    ['listing_platform_id', '挂牌渠道'],
    ['source_url', '拍卖链接'],
    ['source_auction_id', '挂牌编号'],
    ['auction_method', '竞价方式'],
    ['usage_period_months', '使用期'],
    ['dcu_amount', 'DCU'],
    ['start_price', '起拍价'],
    ['deposit', '保证金'],
    ['auction_start_at', '开拍时间'],
    ['auction_end_at', '结束时间'],
  ];
  const missingField = requiredListingFields.find(([field]) =>
    form[field] === null || form[field] === undefined || String(form[field]).trim() === '',
  );
  if (missingField) {
    ElMessage.warning(`请填写${missingField[1]}`);
    return;
  }
  if (!['总价拍卖', '单价拍卖'].includes(form.auction_method)) {
    ElMessage.warning('请选择有效的竞价方式');
    return;
  }
  const usagePeriodMonths = Number(form.usage_period_months);
  if (
    !/^\d+$/.test(String(form.usage_period_months).trim())
    || !Number.isSafeInteger(usagePeriodMonths)
    || usagePeriodMonths < 1
    || usagePeriodMonths > 4294967295
  ) {
    ElMessage.warning('使用期必须为正整数月');
    return;
  }
  if (!isValidMoneyAmount(form.start_price)) {
    ElMessage.warning('起拍价必须为非负数，最多两位小数且不超过 12 位整数');
    return;
  }
  for (const [field, label] of [['deal_price', '成交价'], ['payment_amount', '付款金额']]) {
    if (!hasValue(form[field])) continue;
    if (!isValidMoneyAmount(form[field])) {
      ElMessage.warning(`${label}必须为有效金额`);
      return;
    }
    if (!isMoneyAmountGreater(form[field], form.start_price)) {
      ElMessage.warning(`起拍价必须小于${label}`);
      return;
    }
  }
  if (Number(form.dcu_amount) < 0 || Number(form.start_price) < 0 || Number(form.deposit) < 0) {
    ElMessage.warning('DCU、起拍价和保证金不能小于 0');
    return;
  }
  if (new Date(form.auction_end_at) <= new Date(form.auction_start_at)) {
    ElMessage.warning('结束时间必须晚于开拍时间');
    return;
  }
  try {
    const isEdit = !!form.id;
    const body = { ...form };
    delete body.deal_price;
    delete body.deal_at;
    delete body.payment_amount;
    delete body.paid_at;
    await api(isEdit ? `/auction/deals/${form.id}` : '/auction/deals', {
      method: isEdit ? 'PUT' : 'POST',
      body,
    });
    ElMessage.success(isEdit ? '交易已更新' : '交易已创建');
    dialog.value = false;
    await load();
  } catch (error) {
    ElMessage.error(error.message);
  }
}

async function showDetail(row) {
  try {
    detail.value = (await api(`/auction/deals/${row.id}`)).data;
  } catch (error) {
    ElMessage.error(error.message);
  }
}

async function uploadAttachment(event) {
  const file = event.target.files?.[0];
  if (!file || !detail.value) return;
  const body = new FormData();
  body.append('file', file);
  body.append('type', 'general');
  body.append('customer_visible', 'false');
  try {
    await api(`/auction/deals/${detail.value.id}/attachments`, { method: 'POST', body });
    detail.value = (await api(`/auction/deals/${detail.value.id}`)).data;
    ElMessage.success('附件已上传');
  } catch (error) {
    ElMessage.error(error.message || '附件上传失败');
  } finally {
    event.target.value = '';
  }
}

async function downloadAttachment(dealId, attachment) {
  try {
    const response = await fetch(
      `${import.meta.env.VITE_API_BASE || '/api'}/auction/deals/${dealId}/attachments/${attachment.id}/download`,
      { headers: { Authorization: `Bearer ${localStorage.getItem('comprix_admin_token')}` } },
    );
    if (!response.ok) throw new Error('附件下载失败');
    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = attachment.file_name;
    anchor.click();
    URL.revokeObjectURL(url);
  } catch (error) {
    ElMessage.error(error.message || '附件下载失败');
  }
}

function getAllowedTransitions(row) {
  return row.status === 'disputed'
    ? [row.dispute_from_status, 'refunded'].filter(Boolean)
    : statusTransitions.value[row.status] || [];
}

function canTransition(row) {
  return getAllowedTransitions(row).length > 0;
}

async function transition(row) {
  const allowed = getAllowedTransitions(row);
  if (!allowed.length) return;
  transitionRow.value = row;
  allowedTransitionStatuses.value = allowed;
  transitionTarget.value = '';
  transitionRemark.value = '';
  contractFile.value = null;
  if (contractInput.value) contractInput.value.value = '';
  Object.keys(transitionFields).forEach((key) => delete transitionFields[key]);
  transitionDialog.value = true;
}

function onTransitionTargetChange(target) {
  Object.keys(transitionFields).forEach((key) => delete transitionFields[key]);
  contractFile.value = null;
  if (contractInput.value) contractInput.value.value = '';
  const defaults = {
    sold: {
      deal_price: transitionRow.value?.deal_price ?? null,
      deal_at: transitionRow.value?.deal_at || '',
      customer_user_id: transitionRow.value?.customer_user_id || null,
      provider_id: transitionRow.value?.provider_id || null,
    },
    paid: {
      payment_amount: transitionRow.value?.payment_amount ?? null,
      paid_at: transitionRow.value?.paid_at || '',
    },
    delivered: {
      provider_id: transitionRow.value?.provider_id || null,
      delivered_dcu: transitionRow.value?.delivered_dcu ?? null,
    },
    in_use: { started_at: '' },
  };
  Object.assign(transitionFields, defaults[target] || {});
}

function selectContractFile(event) {
  const file = event.target.files?.[0] || null;
  event.target.value = '';
  if (!file) return;
  contractFile.value = null;
  const extension = file.name.split('.').pop()?.toLowerCase();
  if (!['doc', 'docx', 'pdf', 'jpg', 'jpeg', 'png', 'gif', 'webp'].includes(extension)) {
    ElMessage.warning('仅支持 Word、PDF、JPG、PNG、GIF 或 WebP 文件');
    return;
  }
  if (file.size > 10 * 1024 * 1024) {
    ElMessage.warning('客户合同不能超过 10 MB');
    return;
  }
  contractFile.value = file;
}

async function submitTransition() {
  const row = transitionRow.value;
  const target = transitionTarget.value;
  if (!row || !allowedTransitionStatuses.value.includes(target)) {
    ElMessage.warning('请选择允许的目标状态');
    return;
  }
  const remarkRequired = ['unsold', 'cancelled', 'refunded', 'disputed'].includes(target);
  const remark = transitionRemark.value.trim();
  if (remarkRequired && !remark) {
    ElMessage.warning('请填写处理原因');
    return;
  }
  for (const value of Object.values(transitionFields)) {
    if (value === '' || value === null || value === undefined) {
      ElMessage.warning('请完整填写本次状态登记信息');
      return;
    }
  }
  if (target === 'delivered' && !transitionFields.provider_id && !transitionRow.value?.provider_id) {
    ElMessage.warning('请先选择供应商');
    return;
  }
  if (target === 'sold' && !transitionFields.customer_user_id && !transitionRow.value?.customer_user_id) {
    ElMessage.warning('已成交前必须指派客户账号');
    return;
  }
  if (target === 'sold' && !transitionFields.provider_id && !transitionRow.value?.provider_id) {
    ElMessage.warning('已成交前必须指派供应商');
    return;
  }
  if (target === 'sold' && !isValidMoneyAmount(transitionFields.deal_price)) {
    ElMessage.warning('成交价必须为非负数，最多两位小数且不超过 12 位整数');
    return;
  }
  if (
    target === 'sold'
    && !isMoneyAmountGreater(transitionFields.deal_price, transitionRow.value?.start_price)
  ) {
    ElMessage.warning('起拍价必须小于成交价');
    return;
  }
  if (target === 'paid' && !isValidMoneyAmount(transitionFields.payment_amount)) {
    ElMessage.warning('付款金额必须为非负数，最多两位小数且不超过 12 位整数');
    return;
  }
  if (
    target === 'paid'
    && !isMoneyAmountGreater(transitionFields.payment_amount, transitionRow.value?.start_price)
  ) {
    ElMessage.warning('起拍价必须小于付款金额');
    return;
  }
  transitionSaving.value = true;
  try {
    let uploadedContract = null;
    if (target === 'sold' && contractFile.value) {
      const uploadBody = new FormData();
      uploadBody.append('file', contractFile.value);
      uploadedContract = (await api('/uploads', { method: 'POST', body: uploadBody })).data;
    }
    const result = await api(`/auction/deals/${row.id}/transition`, {
      method: 'POST',
      body: {
        ...transitionFields,
        to_status: target,
        version: row.version,
        remark,
        customer_visible: !!remark,
        customer_visible_remark: remark,
        ...(uploadedContract ? { customer_contract: uploadedContract } : {}),
      },
    });
    if (result.data) {
      rows.value = rows.value.map((item) => item.id === result.data.id ? { ...item, ...result.data } : item);
    }
    transitionDialog.value = false;
    contractFile.value = null;
    ElMessage.success('状态已更新');
    await load();
  } catch (error) {
    ElMessage.error(error.message);
  } finally {
    transitionSaving.value = false;
  }
}

function customerLabel(user) {
  if (!user) return '未指派';
  return [user.company_name, user.name, user.email || user.phone].filter(Boolean).join(' · ');
}

function hasDealPrice(deal) {
  return deal?.deal_price !== null && deal?.deal_price !== undefined && deal?.deal_price !== '';
}

function attachmentTypeLabel(attachment) {
  return attachment?.type === 'customer_contract' ? '客户合同' : attachment?.type || '附件';
}

function hasValue(value) {
  return value !== null && value !== undefined && value !== '';
}

function customerOptionLabel(user) {
  return user.company_name || user.name || '未命名客户';
}

function legacySourceLabel(source) {
  return ({ jd: '京东拍卖', ali: '阿里拍卖', other: '其他' })[source] || source || '—';
}

function platformLabel(deal) {
  return deal.listing_platform?.name || legacySourceLabel(deal.source);
}

function fmt(value) {
  return value ? new Date(value).toLocaleString('zh-CN', { hour12: false }) : '—';
}

function formatMoneyInput(value) {
  const raw = String(value ?? '').replaceAll(',', '');
  if (!raw || raw === '-') return raw;
  const match = raw.match(/^(-?)(\d*)(?:\.(\d*))?$/);
  if (!match) return raw;
  const [, sign, integer, fraction] = match;
  const grouped = integer.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${sign}${grouped}${raw.includes('.') ? `.${fraction ?? ''}` : ''}`;
}

function parseMoneyInput(value) {
  return String(value ?? '').replaceAll(',', '').trim();
}

function isValidMoneyAmount(value) {
  const amount = String(value ?? '').trim();
  if (!/^\d+(?:\.\d{1,2})?$/.test(amount)) return false;
  const integerPart = amount.split('.')[0].replace(/^0+/, '') || '0';
  return integerPart.length <= 12 && Number.isFinite(Number(amount));
}

function isMoneyAmountGreater(value, otherValue) {
  if (!isValidMoneyAmount(value) || !isValidMoneyAmount(otherValue)) return false;
  return Math.round(Number(value) * 100) > Math.round(Number(otherValue) * 100);
}

function formatAmount(value) {
  return hasValue(value)
    ? `${Number(value).toLocaleString('zh-CN', { maximumFractionDigits: 2 })} 元`
    : '—';
}
</script>

<template>
  <div class="auction-page">
    <div class="page-head">
      <div>
        <h2>拍卖交易</h2>
      </div>
      <el-button type="primary" @click="openCreate">新建交易</el-button>
    </div>

    <div class="auction-toolbar">
      <el-select v-model="filter.status" class="auction-filter-select" clearable placeholder="全部状态" @change="load">
        <el-option v-for="status in Object.keys(statusTransitions)" :key="status" :label="statusLabel(status)" :value="status" />
      </el-select>
      <el-select v-model="filter.listing_platform_id" class="auction-filter-select" clearable placeholder="全部挂牌渠道" @change="load">
        <el-option v-for="platform in platforms" :key="platform.id" :label="platform.name" :value="platform.id" />
      </el-select>
      <el-select v-model="filter.customer_user_id" class="auction-filter-select" clearable filterable placeholder="全部客户" @change="load">
        <el-option v-for="user in customers" :key="user.id" :label="customerOptionLabel(user)" :value="user.id" />
      </el-select>
      <el-date-picker v-model="filter.from" type="date" value-format="YYYY-MM-DD" placeholder="开始日期" @change="load" />
      <el-date-picker v-model="filter.to" type="date" value-format="YYYY-MM-DD" placeholder="结束日期" @change="load" />
      <el-input v-model="filter.keyword" clearable placeholder="标的名称或交易号" @change="load" />
      <el-button type="primary" @click="load">查询</el-button>
    </div>

    <el-table v-loading="loading" :data="rows" size="small" :fit="false" stripe class="auction-deals-table">
      <el-table-column prop="deal_no" label="交易号" width="170" show-overflow-tooltip />
      <el-table-column prop="title" label="标的" width="230" show-overflow-tooltip />
      <el-table-column label="客户" width="150" show-overflow-tooltip>
        <template #default="{ row }">{{ row.customer_name_snapshot || customerLabel(row.customer) }}</template>
      </el-table-column>
      <el-table-column label="挂牌渠道" width="130" show-overflow-tooltip>
        <template #default="{ row }">{{ platformLabel(row) }}</template>
      </el-table-column>
      <el-table-column prop="dcu_amount" label="DCU" width="100" />
      <el-table-column label="状态" width="100">
        <template #default="{ row }"><el-tag>{{ statusLabel(row.status) }}</el-tag></template>
      </el-table-column>
      <el-table-column label="状态修改时间" width="190">
        <template #default="{ row }">{{ fmt(row.status_changed_at) }}</template>
      </el-table-column>
      <el-table-column label="操作" width="220" fixed="right">
        <template #default="{ row }">
          <el-button link type="primary" @click="showDetail(row)">详情</el-button>
          <el-button link type="primary" @click="openEdit(row)">编辑</el-button>
          <el-button v-if="canTransition(row)" link type="warning" @click="transition(row)">
            登记状态
          </el-button>
        </template>
      </el-table-column>
    </el-table>

    <el-dialog v-model="dialog" :title="form.id ? '编辑拍卖交易' : '新建拍卖交易'" width="min(960px, 94vw)">
      <el-form label-width="92px" class="auction-deal-form">
        <div class="auction-form-section-title">标的信息</div>
        <el-row :gutter="20" class="auction-form-grid">
          <el-col :span="12"><el-form-item label="标的名称" required><el-input v-model="form.title" /></el-form-item></el-col>
          <el-col :span="12">
            <el-form-item label="挂牌渠道" required>
              <el-select v-model="form.listing_platform_id" clearable placeholder="选择挂牌渠道">
                <el-option v-for="platform in platforms" :key="platform.id" :label="platform.name" :value="platform.id" />
              </el-select>
            </el-form-item>
          </el-col>
          <el-col :span="12"><el-form-item label="拍卖链接" required><el-input v-model="form.source_url" /></el-form-item></el-col>
          <el-col :span="12"><el-form-item label="挂牌编号" required><el-input v-model="form.source_auction_id" /></el-form-item></el-col>
          <el-col :span="12">
            <el-form-item label="竞价方式" required>
              <el-select v-model="form.auction_method" clearable placeholder="选择竞价方式">
                <el-option label="总价拍卖" value="总价拍卖" />
                <el-option label="单价拍卖" value="单价拍卖" />
              </el-select>
            </el-form-item>
          </el-col>
          <el-col :span="12">
            <el-form-item label="使用期" required>
              <el-input v-model="form.usage_period_months" inputmode="numeric" placeholder="填写正整数">
                <template #append>个月</template>
              </el-input>
            </el-form-item>
          </el-col>
          <el-col :span="12"><el-form-item label="DCU" required><el-input v-model="form.dcu_amount" inputmode="decimal" /></el-form-item></el-col>
          <el-col :span="12">
            <el-form-item label="起拍价" required>
              <el-input v-model="form.start_price" inputmode="decimal" :formatter="formatMoneyInput" :parser="parseMoneyInput">
                <template #append>元</template>
              </el-input>
            </el-form-item>
          </el-col>
          <el-col :span="12">
            <el-form-item label="保证金" required>
              <el-input v-model="form.deposit" inputmode="decimal" :formatter="formatMoneyInput" :parser="parseMoneyInput">
                <template #append>元</template>
              </el-input>
            </el-form-item>
          </el-col>
          <el-col :span="12"><el-form-item label="开拍时间" required><el-date-picker v-model="form.auction_start_at" type="datetime" value-format="YYYY-MM-DDTHH:mm:ss" /></el-form-item></el-col>
          <el-col :span="12"><el-form-item label="结束时间" required><el-date-picker v-model="form.auction_end_at" type="datetime" value-format="YYYY-MM-DDTHH:mm:ss" /></el-form-item></el-col>
          <el-col :span="24"><el-form-item label="备注"><el-input v-model="form.note" type="textarea" :rows="2" /></el-form-item></el-col>
        </el-row>

        <div class="auction-form-section-title">客户与供应商</div>
        <el-row :gutter="20" class="auction-form-grid">
          <el-col :span="12">
            <el-form-item label="客户">
              <el-select v-model="form.customer_user_id" clearable filterable placeholder="选择客户">
                <el-option v-for="user in customers" :key="user.id" :label="customerOptionLabel(user)" :value="user.id" />
              </el-select>
            </el-form-item>
          </el-col>
          <el-col :span="12">
            <el-form-item label="供应商">
              <el-select v-model="form.provider_id" clearable placeholder="选择供应商">
                <el-option v-for="provider in providers" :key="provider.id" :label="provider.display_name || provider.name" :value="provider.id" />
              </el-select>
            </el-form-item>
          </el-col>
        </el-row>

        <el-row :gutter="20" class="auction-form-grid">
          <el-col :span="12">
            <el-form-item label="交易状态">
              <el-tag>{{ statusLabel(form.status || 'pending_auction') }}</el-tag>
            </el-form-item>
          </el-col>
        </el-row>
      </el-form>
      <template #footer><el-button @click="dialog = false">取消</el-button><el-button type="primary" @click="save">保存</el-button></template>
    </el-dialog>

    <el-drawer
      v-model="transitionDialog"
      title="登记状态"
      size="min(480px, 94vw)"
      :close-on-click-modal="!transitionSaving"
      :close-on-press-escape="!transitionSaving"
    >
      <div class="transition-current-status">当前状态：{{ statusLabel(transitionRow?.status) }}</div>
      <el-descriptions
        v-if="transitionRow"
        title="交易信息"
        :column="1"
        border
        size="small"
        :label-width="120"
        class="transition-deal-summary"
      >
        <el-descriptions-item label="交易号">{{ transitionRow.deal_no || '—' }}</el-descriptions-item>
        <el-descriptions-item label="标的名称">{{ transitionRow.title || '—' }}</el-descriptions-item>
        <el-descriptions-item label="挂牌渠道">{{ platformLabel(transitionRow) }}</el-descriptions-item>
        <el-descriptions-item label="挂牌编号">{{ transitionRow.source_auction_id || '—' }}</el-descriptions-item>
        <el-descriptions-item label="DCU">{{ transitionRow.dcu_amount ?? '—' }}</el-descriptions-item>
        <el-descriptions-item label="竞价方式 / 使用期">
          {{ transitionRow.auction_method || '—' }} / {{ transitionRow.usage_period_months ? `${transitionRow.usage_period_months} 个月` : '—' }}
        </el-descriptions-item>
        <el-descriptions-item label="客户">
          {{ transitionRow.customer_name_snapshot || customerLabel(transitionRow.customer) }}
        </el-descriptions-item>
        <el-descriptions-item label="供应商">
          {{ transitionRow.provider_name_snapshot || transitionRow.provider?.display_name || transitionRow.provider?.name || '未指派' }}
        </el-descriptions-item>
        <el-descriptions-item label="起拍价 / 保证金">
          {{ formatAmount(transitionRow.start_price) }} / {{ formatAmount(transitionRow.deposit) }}
        </el-descriptions-item>
        <el-descriptions-item v-if="hasDealPrice(transitionRow)" label="成交价">
          {{ formatAmount(transitionRow.deal_price) }}
        </el-descriptions-item>
        <el-descriptions-item
          v-if="hasValue(transitionRow.payment_amount)"
          label="付款金额"
        >
          {{ formatAmount(transitionRow.payment_amount) }}
        </el-descriptions-item>
        <el-descriptions-item v-if="hasValue(transitionRow.delivered_dcu)" label="交付 DCU">
          {{ transitionRow.delivered_dcu }}
        </el-descriptions-item>
      </el-descriptions>
      <el-form class="transition-form-grid" label-position="top">
        <el-form-item label="目标状态" required>
          <el-select v-model="transitionTarget" placeholder="请选择目标状态" @change="onTransitionTargetChange">
            <el-option
              v-for="status in allowedTransitionStatuses"
              :key="status"
              :label="statusLabel(status)"
              :value="status"
            />
          </el-select>
        </el-form-item>
        <el-form-item v-if="transitionTarget === 'sold'" label="成交价" required>
          <el-input v-model="transitionFields.deal_price" inputmode="decimal" :formatter="formatMoneyInput" :parser="parseMoneyInput">
            <template #append>元</template>
          </el-input>
        </el-form-item>
        <el-form-item v-if="transitionTarget === 'sold'" label="成交时间" required>
          <el-date-picker v-model="transitionFields.deal_at" type="datetime" value-format="YYYY-MM-DDTHH:mm:ss" />
        </el-form-item>
        <el-form-item v-if="transitionTarget === 'sold'" label="客户账号" required>
          <el-select v-model="transitionFields.customer_user_id" clearable filterable placeholder="选择客户账号">
            <el-option v-for="user in customers" :key="user.id" :label="customerOptionLabel(user)" :value="user.id" />
          </el-select>
        </el-form-item>
        <el-form-item v-if="transitionTarget === 'sold'" label="供应商" required>
          <el-select v-model="transitionFields.provider_id" clearable placeholder="选择供应商">
            <el-option v-for="provider in providers" :key="provider.id" :label="provider.display_name || provider.name" :value="provider.id" />
          </el-select>
        </el-form-item>
        <el-form-item
          v-if="transitionTarget === 'sold'"
          class="contract-upload-form-item"
          label="客户合同（支持 Word、PDF 和常见图片，最大 10 MB）"
        >
          <div class="contract-upload-control">
            <input
              ref="contractInput"
              type="file"
              hidden
              accept=".doc,.docx,.pdf,.jpg,.jpeg,.png,.gif,.webp"
              @change="selectContractFile"
            />
            <div class="contract-file-info">
              <span v-if="contractFile" class="contract-file-name" :title="contractFile.name">{{ contractFile.name }}</span>
              <span v-else class="contract-file-hint">未选择文件</span>
              <el-button
                v-if="contractFile"
                class="contract-remove-button"
                link
                circle
                :disabled="transitionSaving"
                aria-label="删除已选合同"
                title="删除已选合同"
                @click="contractFile = null"
              >
                <el-icon><Delete /></el-icon>
              </el-button>
            </div>
            <el-button
              class="contract-select-button"
              type="primary"
              plain
              :disabled="transitionSaving"
              @click="contractInput?.click()"
            >上传文件</el-button>
          </div>
        </el-form-item>
        <el-form-item v-if="transitionTarget === 'paid'" label="付款金额" required>
          <el-input v-model="transitionFields.payment_amount" inputmode="decimal" :formatter="formatMoneyInput" :parser="parseMoneyInput">
            <template #append>元</template>
          </el-input>
        </el-form-item>
        <el-form-item v-if="transitionTarget === 'paid'" label="付款时间" required>
          <el-date-picker v-model="transitionFields.paid_at" type="datetime" value-format="YYYY-MM-DDTHH:mm:ss" />
        </el-form-item>
        <el-form-item v-if="transitionTarget === 'delivered' && !transitionRow?.provider_id" label="供应商" required>
          <el-select v-model="transitionFields.provider_id" clearable placeholder="选择供应商">
            <el-option v-for="provider in providers" :key="provider.id" :label="provider.display_name || provider.name" :value="provider.id" />
          </el-select>
        </el-form-item>
        <el-form-item v-if="transitionTarget === 'delivered'" label="交付 DCU" required>
          <el-input v-model="transitionFields.delivered_dcu" inputmode="decimal" />
        </el-form-item>
        <el-form-item v-if="transitionTarget === 'in_use'" label="开始使用时间" required>
          <el-date-picker v-model="transitionFields.started_at" type="datetime" value-format="YYYY-MM-DDTHH:mm:ss" />
        </el-form-item>
        <el-form-item v-if="['unsold', 'cancelled', 'refunded', 'disputed'].includes(transitionTarget)" label="处理原因" required>
          <el-input v-model="transitionRemark" type="textarea" :rows="3" placeholder="请填写处理原因" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button :disabled="transitionSaving" @click="transitionDialog = false">取消</el-button>
        <el-button type="primary" :loading="transitionSaving" @click="submitTransition">确认登记</el-button>
      </template>
    </el-drawer>

    <el-drawer v-model="detail" title="拍卖交易详情" size="min(900px, 94vw)">
      <template v-if="detail">
        <el-descriptions :column="2" border>
          <el-descriptions-item label="交易号">{{ detail.deal_no }}</el-descriptions-item>
          <el-descriptions-item label="状态">{{ statusLabel(detail.status) }}</el-descriptions-item>
          <el-descriptions-item label="标的">{{ detail.title }}</el-descriptions-item>
          <el-descriptions-item label="客户">{{ detail.customer_name_snapshot || '未指派' }}</el-descriptions-item>
          <el-descriptions-item label="挂牌渠道">{{ platformLabel(detail) }}</el-descriptions-item>
          <el-descriptions-item label="挂牌编号">{{ detail.source_auction_id || '—' }}</el-descriptions-item>
          <el-descriptions-item label="拍卖链接">
            <a v-if="detail.source_url" :href="detail.source_url" target="_blank" rel="noopener noreferrer">打开拍卖页面</a>
            <span v-else>—</span>
          </el-descriptions-item>
          <el-descriptions-item label="DCU">{{ detail.dcu_amount ?? '—' }}</el-descriptions-item>
          <el-descriptions-item label="竞价方式">{{ detail.auction_method || '—' }}</el-descriptions-item>
          <el-descriptions-item label="使用期">{{ detail.usage_period_months ? `${detail.usage_period_months} 个月` : '—' }}</el-descriptions-item>
          <el-descriptions-item label="起拍价 / 保证金">{{ formatAmount(detail.start_price) }} / {{ formatAmount(detail.deposit) }}</el-descriptions-item>
          <el-descriptions-item label="开拍时间">{{ fmt(detail.auction_start_at) }}</el-descriptions-item>
          <el-descriptions-item label="结束时间">{{ fmt(detail.auction_end_at) }}</el-descriptions-item>
          <el-descriptions-item label="成交价 / 成交时间">{{ formatAmount(detail.deal_price) }} / {{ fmt(detail.deal_at) }}</el-descriptions-item>
          <el-descriptions-item label="付款金额 / 付款时间">{{ formatAmount(detail.payment_amount) }} / {{ fmt(detail.paid_at) }}</el-descriptions-item>
          <el-descriptions-item label="备注">{{ detail.note || '—' }}</el-descriptions-item>
          <el-descriptions-item label="供应商">{{ detail.provider_name_snapshot || detail.provider?.display_name || detail.provider?.name || '未指派' }}</el-descriptions-item>
          <el-descriptions-item label="交付 DCU / 开始使用">{{ detail.delivered_dcu ?? '—' }} / {{ fmt(detail.started_at) }}</el-descriptions-item>
          <el-descriptions-item label="更新时间">{{ fmt(detail.updated_at) }}</el-descriptions-item>
        </el-descriptions>
        <h3 class="section-title">附件</h3>
        <el-empty v-if="!detail.attachments?.length" description="暂无附件" />
        <el-table v-else :data="detail.attachments" size="small">
          <el-table-column prop="file_name" label="文件名" min-width="180" />
          <el-table-column label="类型" width="120">
            <template #default="{ row }">{{ attachmentTypeLabel(row) }}</template>
          </el-table-column>
          <el-table-column label="客户访问权限" width="150">
            <template #default="{ row }">
              {{ row.type === 'customer_contract' ? '所属客户可见' : row.customer_visible ? '是' : '否' }}
            </template>
          </el-table-column>
          <el-table-column label="操作" width="90">
            <template #default="{ row }">
              <el-button link type="primary" @click="downloadAttachment(detail.id, row)">下载</el-button>
            </template>
          </el-table-column>
        </el-table>
        <input ref="attachmentInput" type="file" hidden @change="uploadAttachment" />
        <el-button class="attachment-upload" @click="attachmentInput?.click()">上传附件</el-button>
        <h3 class="section-title">状态时间线</h3>
        <el-timeline>
          <el-timeline-item
            v-for="event in detail.events || []"
            :key="event.id"
            :timestamp="fmt(event.created_at || event.occurred_at)"
            color="var(--el-color-primary)"
          >
            <template v-if="event.from_status && event.from_status !== event.to_status">
              {{ event.event_type === 'correction' ? '更正：' : '' }}
              {{ statusLabel(event.from_status) }} →
              {{ event.to_status ? statusLabel(event.to_status) : '新建' }}
              · {{ event.operator?.name || '运营' }}
              <template v-if="event.remark"> · {{ event.remark }}</template>
            </template>
            <template v-else>
              {{ event.to_status ? statusLabel(event.to_status) : '新建' }}
            </template>
          </el-timeline-item>
        </el-timeline>
      </template>
    </el-drawer>
  </div>
</template>

<style scoped>
.auction-page { display: grid; gap: 16px; }
.auction-page .page-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; margin-bottom: 0; }
.auction-toolbar { display: flex; flex-wrap: wrap; gap: 10px; }
.auction-toolbar .auction-filter-select { width: 220px; flex: 0 0 220px; }
.auction-toolbar .el-input { width: 240px; }
.auction-deals-table :deep(.el-table__cell) { padding: 6px 0; }
.auction-deals-table :deep(.cell) { white-space: nowrap; }
.auction-form-section-title { margin: 4px 0 14px; padding-left: 10px; border-left: 3px solid var(--el-color-primary); color: var(--el-text-color-primary); font-size: 15px; font-weight: 600; }
.auction-form-section-title:not(:first-child) { margin-top: 20px; }
.auction-form-grid :deep(.el-select), .auction-form-grid :deep(.el-input-number), .auction-form-grid :deep(.el-date-editor) { width: 100%; }
.auction-form-grid :deep(.el-form-item) { margin-bottom: 16px; }
.transition-current-status { margin-bottom: 18px; color: var(--el-text-color-secondary); }
.transition-deal-summary { margin-bottom: 22px; }
.transition-deal-summary :deep(.el-descriptions__label) { white-space: nowrap; }
.transition-deal-summary :deep(.el-descriptions__content) { overflow-wrap: anywhere; }
.transition-current-status + .el-form :deep(.el-select) { width: 100%; }
.transition-form-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); column-gap: 16px; }
.transition-form-grid :deep(.el-form-item) { min-width: 0; margin-bottom: 16px; }
.transition-form-grid :deep(.el-form-item__content), .transition-form-grid :deep(.el-select), .transition-form-grid :deep(.el-input), .transition-form-grid :deep(.el-date-editor) { width: 100%; min-width: 0; }
.transition-form-grid :deep(.contract-upload-form-item) { grid-column: 1 / -1; }
.contract-upload-control { display: flex; align-items: center; justify-content: space-between; gap: 16px; width: 100%; min-height: 56px; padding: 8px 10px 8px 16px; border: 1px solid var(--el-border-color); border-radius: 8px; background: var(--el-fill-color-lighter); transition: border-color .2s, background-color .2s; }
.contract-upload-control:hover { border-color: var(--el-border-color-hover); background: var(--el-fill-color-light); }
.contract-file-info { display: flex; align-items: center; gap: 6px; min-width: 0; }
.contract-file-name { overflow: hidden; max-width: min(460px, 52vw); color: var(--el-text-color-primary); font-size: 14px; text-overflow: ellipsis; white-space: nowrap; }
.contract-file-hint { color: var(--el-text-color-placeholder); font-size: 14px; }
.contract-remove-button { flex: 0 0 auto; }
.contract-select-button { flex: 0 0 auto; margin-left: auto; }
.section-title { margin: 24px 0 16px; font-size: 15px; }
.attachment-upload { margin-top: 12px; }
@media (max-width: 700px) {
  .auction-form-grid > .el-col { max-width: 100%; flex: 0 0 100%; }
  .transition-form-grid { grid-template-columns: minmax(0, 1fr); column-gap: 0; }
  .transition-form-grid :deep(.contract-upload-form-item) { grid-column: auto; }
  .contract-upload-control { gap: 10px; padding-left: 12px; }
  .contract-file-name { max-width: calc(100vw - 210px); }
}
</style>
