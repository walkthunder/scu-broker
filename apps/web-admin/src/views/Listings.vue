<script setup>
import { computed, onMounted, reactive, ref } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import { api } from '../api';

const STATUS_TABS = [
  { value: '', label: '全部' },
  { value: 'upcoming', label: '即将开始' },
  { value: 'bidding', label: '竞价中' },
  { value: 'ended', label: '待登记' },
  { value: 'deal', label: '已成交' },
  { value: 'unsold', label: '已流拍' },
  { value: 'draft', label: '草稿' },
];
const STATUS_TAG = {
  draft: 'info',
  upcoming: 'warning',
  bidding: 'primary',
  ended: 'danger',
  deal: 'success',
  unsold: 'info',
};
const VERIFY_TAG = { none: 'info', pending: 'warning', verified: 'success' };
const DEFAULT_DELAY_RULE = '自由竞价 24 小时，结束前 5 分钟出价延时 5 分钟';

const list = ref([]);
const platforms = ref([]);
const skus = ref([]);
const suppliers = ref([]);
const loading = ref(false);
const filter = reactive({ status: '', platform_id: '', keyword: '' });

const visible = ref(false);
const saving = ref(false);
const form = reactive({
  id: null,
  is_published: false,
  name: '',
  sku_id: null,
  supplier_id: null,
  card_model: '',
  card_count: null,
  interconnect: '',
  vram: '',
  cpu: '',
  storage: '',
  network: '',
  region: '',
  service_months: null,
  availability_threshold: null,
  dcu_capacity: null,
  verify_status: 'none',
  verify_periods: 0,
  note: '',
  channels: [],
});

const rows = computed(() => {
  const out = [];
  for (const l of list.value) {
    if (!l.channels?.length) {
      out.push({ listing: l, channel: null });
      continue;
    }
    for (const c of l.channels) out.push({ listing: l, channel: c });
  }
  return out;
});

async function load() {
  loading.value = true;
  try {
    const params = new URLSearchParams();
    if (filter.status) params.set('status', filter.status);
    if (filter.platform_id) params.set('platform_id', filter.platform_id);
    if (filter.keyword) params.set('keyword', filter.keyword);
    list.value = (await api(`/admin/listing-center/listings?${params}`)).data;
  } finally {
    loading.value = false;
  }
}

async function loadDicts() {
  const [p, s, sp] = await Promise.all([
    api('/admin/listing-center/platforms'),
    api('/admin/skus'),
    api('/admin/suppliers'),
  ]);
  platforms.value = p.data;
  skus.value = s.data;
  suppliers.value = sp.data;
}

onMounted(() => {
  load();
  loadDicts();
});

function fmt(t) {
  if (!t) return '—';
  const d = new Date(t);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

function money(n) {
  if (n == null || n === '') return '—';
  return `¥${Number(n).toLocaleString('zh-CN')}`;
}

function emptyChannel() {
  return {
    platform_id: null,
    venue_code: '',
    channel_label: '',
    start_price: null,
    deposit: null,
    bid_increment: null,
    bid_start_at: '',
    bid_end_at: '',
    delay_rule: DEFAULT_DELAY_RULE,
    current_price: null,
    bid_count: 0,
    result: 'none',
    deal_price: null,
    deal_at: '',
    referral_url: '',
    note: '',
  };
}

function resetForm() {
  Object.assign(form, {
    id: null,
    is_published: false,
    name: '',
    sku_id: null,
    supplier_id: null,
    card_model: '',
    card_count: null,
    interconnect: '',
    vram: '',
    cpu: '',
    storage: '',
    network: '',
    region: '',
    service_months: null,
    availability_threshold: null,
    dcu_capacity: null,
    verify_status: 'none',
    verify_periods: 0,
    note: '',
    channels: [emptyChannel()],
  });
}

function open(row) {
  if (row) {
    const l = row;
    Object.assign(form, {
      id: l.id,
      is_published: l.is_published,
      name: l.name,
      sku_id: l.sku_id,
      supplier_id: l.supplier_id,
      card_model: l.card_model || '',
      card_count: l.card_count,
      interconnect: l.interconnect || '',
      vram: l.vram || '',
      cpu: l.cpu || '',
      storage: l.storage || '',
      network: l.network || '',
      region: l.region || '',
      service_months: l.service_months,
      availability_threshold: l.availability_threshold ? Number(l.availability_threshold) : null,
      dcu_capacity: l.dcu_capacity ? Number(l.dcu_capacity) : null,
      verify_status: l.verify_status || 'none',
      verify_periods: l.verify_periods || 0,
      note: l.note || '',
      channels: (l.channels || []).map((c) => ({
        platform_id: c.platform_id,
        platform_name: c.platform?.name || '',
        venue_code: c.venue_code || '',
        channel_label: c.channel_label || '',
        start_price: c.start_price ? Number(c.start_price) : null,
        deposit: c.deposit ? Number(c.deposit) : null,
        bid_increment: c.bid_increment ? Number(c.bid_increment) : null,
        bid_start_at: c.bid_start_at || '',
        bid_end_at: c.bid_end_at || '',
        delay_rule: c.delay_rule || DEFAULT_DELAY_RULE,
        current_price: c.current_price ? Number(c.current_price) : null,
        bid_count: c.bid_count || 0,
        result: c.result || 'none',
        deal_price: c.deal_price ? Number(c.deal_price) : null,
        deal_at: c.deal_at || '',
        referral_url: c.referral_url || '',
        note: c.note || '',
      })),
    });
    if (!form.channels.length) form.channels = [emptyChannel()];
  } else {
    resetForm();
  }
  visible.value = true;
}

function applySku(skuId) {
  const sku = skus.value.find((s) => s.id === skuId);
  if (sku && !form.card_model) form.card_model = sku.name;
}

async function save(publish) {
  if (!form.name.trim()) {
    ElMessage.warning('请填写标的名称');
    return;
  }
  saving.value = true;
  try {
    const body = { ...form, publish };
    if (form.id) {
      await api(`/admin/listing-center/listings/${form.id}`, { method: 'PUT', body });
    } else {
      await api('/admin/listing-center/listings', { method: 'POST', body });
    }
    ElMessage.success(publish ? '已保存并发布' : '已保存');
    visible.value = false;
    load();
  } catch (e) {
    ElMessage.error(e.message);
  } finally {
    saving.value = false;
  }
}

async function publish(row) {
  await ElMessageBox.confirm('发布后规格字段将锁定，只能追加说明。确认发布？', '发布标的', {
    type: 'warning',
  });
  await api(`/admin/listing-center/listings/${row.listing.id}/publish`, { method: 'POST' });
  ElMessage.success('已发布');
  load();
}

async function remove(row) {
  await ElMessageBox.confirm(`确认删除草稿标的「${row.listing.name}」？`, '删除', {
    type: 'warning',
  });
  await api(`/admin/listing-center/listings/${row.listing.id}`, { method: 'DELETE' });
  ElMessage.success('已删除');
  load();
}
</script>

<template>
  <div>
    <div class="page-head">
      <h2>标的列表</h2>
      <p class="page-desc">
        规格字段由平台统一对齐（单一数据源）；价格、保证金与竞价规则由各挂牌机构维护，竞价在机构场内完成。
      </p>
    </div>

    <div class="listing-toolbar">
      <el-radio-group v-model="filter.status" @change="load">
        <el-radio-button v-for="t in STATUS_TABS" :key="t.value" :value="t.value">
          {{ t.label }}
        </el-radio-button>
      </el-radio-group>
      <el-select
        v-model="filter.platform_id"
        placeholder="全部挂牌机构"
        clearable
        style="width: 180px"
        @change="load"
      >
        <el-option v-for="p in platforms" :key="p.id" :label="p.name" :value="p.id" />
      </el-select>
      <el-input
        v-model="filter.keyword"
        placeholder="标的名称"
        clearable
        style="width: 200px"
        @change="load"
      />
      <el-button type="primary" style="margin-left: auto" @click="open(null)">新建标的</el-button>
    </div>

    <el-table
      v-loading="loading"
      :data="rows"
      element-loading-background="rgba(255, 255, 255, 0.78)"
    >
      <template #empty>
        <span>暂无标的</span>
      </template>
      <el-table-column label="挂牌机构 / 场内编号" width="170">
        <template #default="{ row }">
          <template v-if="row.channel">
            <div>{{ row.channel.platform?.name || '—' }}</div>
            <div class="cell-sub">{{ row.channel.venue_code || '—' }}</div>
            <div class="cell-sub">{{ row.channel.channel_label }}</div>
          </template>
          <span v-else class="cell-sub">未挂牌</span>
        </template>
      </el-table-column>
      <el-table-column label="标的与规格" min-width="260">
        <template #default="{ row }">
          <div class="cell-strong">{{ row.listing.name }}</div>
          <div class="cell-sub">{{ row.listing.spec_summary || '—' }}</div>
        </template>
      </el-table-column>
      <el-table-column label="竞价时间" width="185">
        <template #default="{ row }">
          <template v-if="row.channel">
            <div v-if="row.channel.status === 'deal'">{{ fmt(row.channel.deal_at) }} 成交</div>
            <template v-else>
              <div>{{ fmt(row.channel.bid_start_at) }}</div>
              <div class="cell-sub">至 {{ fmt(row.channel.bid_end_at) }}</div>
            </template>
          </template>
          <span v-else>—</span>
        </template>
      </el-table-column>
      <el-table-column label="价格" width="200">
        <template #default="{ row }">
          <template v-if="row.channel">
            <div v-if="row.channel.status === 'deal'" class="cell-strong">
              {{ money(row.channel.deal_price) }} 成交
              <span class="cell-sub">起拍 {{ money(row.channel.start_price) }}</span>
            </div>
            <div v-else-if="row.channel.status === 'bidding'" class="cell-strong">
              {{ money(row.channel.current_price || row.channel.start_price) }}
              <span class="cell-sub">已出价 {{ row.channel.bid_count }} 次</span>
            </div>
            <div v-else class="cell-strong">{{ money(row.channel.start_price) }} 起拍</div>
            <div v-if="row.channel.status !== 'deal'" class="cell-sub">
              保证金 {{ money(row.channel.deposit) }} · 加价幅度 {{ money(row.channel.bid_increment) }}
            </div>
          </template>
          <span v-else>—</span>
        </template>
      </el-table-column>
      <el-table-column label="状态" width="100">
        <template #default="{ row }">
          <el-tag v-if="row.channel" :type="STATUS_TAG[row.channel.status]">
            {{ row.channel.status_label }}
          </el-tag>
          <el-tag v-else :type="STATUS_TAG[row.listing.status]">{{ row.listing.status_label }}</el-tag>
        </template>
      </el-table-column>
      <el-table-column label="核验" width="110">
        <template #default="{ row }">
          <el-tag :type="VERIFY_TAG[row.listing.verify_status]">
            <template v-if="row.listing.verify_status === 'verified'">
              已核验 {{ row.listing.verify_periods }} 期
            </template>
            <template v-else>{{ row.listing.verify_label }}</template>
          </el-tag>
        </template>
      </el-table-column>
      <el-table-column label="操作" width="170" fixed="right">
        <template #default="{ row }">
          <el-button link type="primary" @click="open(row.listing)">编辑</el-button>
          <el-button v-if="!row.listing.is_published" link type="warning" @click="publish(row)">
            发布
          </el-button>
          <el-button v-if="!row.listing.is_published" link type="danger" @click="remove(row)">
            删除
          </el-button>
        </template>
      </el-table-column>
    </el-table>

    <el-dialog
      v-model="visible"
      :title="form.id ? (form.is_published ? '编辑标的（已发布）' : '编辑标的') : '新建标的'"
      width="860px"
      top="4vh"
    >
      <el-alert
        v-if="form.is_published"
        type="warning"
        :closable="false"
        title="标的已发布：规格字段已锁定，只能修改说明与渠道信息"
        style="margin-bottom: 16px"
      />
      <el-form label-width="110px">
        <div class="form-section">基本信息</div>
        <el-form-item label="标的名称" required>
          <el-input v-model="form.name" placeholder="如：DCU 算力服务 · 32 卡 · 华东" />
        </el-form-item>
        <el-form-item label="规格模板">
          <el-select v-model="form.sku_id" clearable placeholder="引用 SKU 带出规格" style="width: 240px" @change="applySku">
            <el-option v-for="s in skus" :key="s.id" :label="s.name" :value="s.id" />
          </el-select>
        </el-form-item>
        <el-form-item label="委托方">
          <el-select v-model="form.supplier_id" clearable placeholder="选择供应商" style="width: 240px">
            <el-option v-for="s in suppliers" :key="s.id" :label="s.display_name || s.name" :value="s.id" />
          </el-select>
        </el-form-item>
        <el-form-item label="核验状态">
          <el-select v-model="form.verify_status" style="width: 160px">
            <el-option label="未核验" value="none" />
            <el-option label="核验已受理" value="pending" />
            <el-option label="已核验" value="verified" />
          </el-select>
          <template v-if="form.verify_status === 'verified'">
            <span style="margin: 0 8px 0 16px">已核验期数</span>
            <el-input-number v-model="form.verify_periods" :min="0" />
          </template>
        </el-form-item>

        <div class="form-section">规格向量</div>
        <div class="spec-grid">
          <el-form-item label="卡型"><el-input v-model="form.card_model" :disabled="form.is_published" /></el-form-item>
          <el-form-item label="卡数量"><el-input-number v-model="form.card_count" :min="0" :disabled="form.is_published" /></el-form-item>
          <el-form-item label="互联"><el-input v-model="form.interconnect" placeholder="如 200G" :disabled="form.is_published" /></el-form-item>
          <el-form-item label="显存"><el-input v-model="form.vram" placeholder="如 64GB" :disabled="form.is_published" /></el-form-item>
          <el-form-item label="CPU"><el-input v-model="form.cpu" :disabled="form.is_published" /></el-form-item>
          <el-form-item label="存储"><el-input v-model="form.storage" :disabled="form.is_published" /></el-form-item>
          <el-form-item label="网络"><el-input v-model="form.network" :disabled="form.is_published" /></el-form-item>
          <el-form-item label="地域"><el-input v-model="form.region" placeholder="如 华东" :disabled="form.is_published" /></el-form-item>
          <el-form-item label="服务期(月)"><el-input-number v-model="form.service_months" :min="0" :disabled="form.is_published" /></el-form-item>
          <el-form-item label="可用率门限(%)"><el-input-number v-model="form.availability_threshold" :min="0" :max="100" :precision="2" :disabled="form.is_published" /></el-form-item>
          <el-form-item label="DCU 容量"><el-input-number v-model="form.dcu_capacity" :min="0" :precision="2" :disabled="form.is_published" /></el-form-item>
        </div>

        <div class="form-section">
          渠道与竞价要素
          <el-button link type="primary" style="margin-left: 12px" @click="form.channels.push(emptyChannel())">
            + 添加渠道
          </el-button>
        </div>
        <div v-for="(c, i) in form.channels" :key="i" class="channel-card">
          <div class="channel-card-head">
            <span>渠道 {{ i + 1 }}</span>
            <el-button
              v-if="form.channels.length > 1"
              link
              type="danger"
              @click="form.channels.splice(i, 1)"
            >
              移除
            </el-button>
          </div>
          <div class="spec-grid">
            <el-form-item label="挂牌机构" required>
              <el-select v-model="c.platform_id" placeholder="选择机构">
                <el-option
                  v-if="c.platform_name && !platforms.some((p) => p.id === c.platform_id)"
                  :label="`${c.platform_name}（已删除）`"
                  :value="c.platform_id"
                  disabled
                />
                <el-option v-for="p in platforms" :key="p.id" :label="p.name" :value="p.id" />
              </el-select>
            </el-form-item>
            <el-form-item label="场内编号"><el-input v-model="c.venue_code" /></el-form-item>
            <el-form-item label="频道/分类"><el-input v-model="c.channel_label" /></el-form-item>
            <el-form-item label="起拍价(元)"><el-input-number v-model="c.start_price" :min="0" :precision="2" /></el-form-item>
            <el-form-item label="保证金(元)"><el-input-number v-model="c.deposit" :min="0" :precision="2" /></el-form-item>
            <el-form-item label="加价幅度(元)"><el-input-number v-model="c.bid_increment" :min="0" :precision="2" /></el-form-item>
            <el-form-item label="竞价开始">
              <el-date-picker v-model="c.bid_start_at" type="datetime" value-format="YYYY-MM-DD HH:mm:ss" />
            </el-form-item>
            <el-form-item label="竞价结束">
              <el-date-picker v-model="c.bid_end_at" type="datetime" value-format="YYYY-MM-DD HH:mm:ss" />
            </el-form-item>
            <el-form-item label="延时规则"><el-input v-model="c.delay_rule" /></el-form-item>
            <el-form-item label="当前价(元)"><el-input-number v-model="c.current_price" :min="0" :precision="2" /></el-form-item>
            <el-form-item label="出价次数"><el-input-number v-model="c.bid_count" :min="0" /></el-form-item>
            <el-form-item label="成交登记">
              <el-select v-model="c.result">
                <el-option label="未结束" value="none" />
                <el-option label="已成交" value="deal" />
                <el-option label="已流拍" value="unsold" />
              </el-select>
            </el-form-item>
            <template v-if="c.result === 'deal'">
              <el-form-item label="成交价(元)"><el-input-number v-model="c.deal_price" :min="0" :precision="2" /></el-form-item>
              <el-form-item label="成交时间">
                <el-date-picker v-model="c.deal_at" type="datetime" value-format="YYYY-MM-DD HH:mm:ss" />
              </el-form-item>
            </template>
            <el-form-item label="导流链接"><el-input v-model="c.referral_url" placeholder="机构场内竞价页 URL" /></el-form-item>
          </div>
        </div>

        <el-form-item label="说明">
          <el-input v-model="form.note" type="textarea" :rows="2" placeholder="追加说明，已发布标的可继续补充" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="visible = false">取消</el-button>
        <el-button :loading="saving" @click="save(false)">保存草稿</el-button>
        <el-button v-if="!form.is_published" type="primary" :loading="saving" @click="save(true)">
          保存并发布
        </el-button>
      </template>
    </el-dialog>
  </div>
</template>

<style scoped>
.listing-toolbar {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 16px;
  flex-wrap: wrap;
}

.cell-strong {
  font-weight: 600;
  color: #1f2937;
}

.cell-sub {
  font-size: 12px;
  color: #6b7280;
  font-weight: 400;
}

.form-section {
  font-size: 13px;
  font-weight: 600;
  color: #374151;
  margin: 8px 0 14px;
  padding-bottom: 6px;
  border-bottom: 1px solid #ebeef5;
}

.spec-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  column-gap: 8px;
}

.spec-grid :deep(.el-form-item) {
  margin-bottom: 14px;
}

.spec-grid :deep(.el-form-item__label) {
  width: 110px !important;
}

.channel-card {
  border: 1px solid #ebeef5;
  border-radius: 6px;
  padding: 12px 12px 0;
  margin-bottom: 14px;
  background: #fafafa;
}

.channel-card-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: 13px;
  font-weight: 600;
  color: #4b5563;
  margin-bottom: 10px;
}
</style>
