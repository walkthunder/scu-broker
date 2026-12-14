<script setup>
import { onMounted, reactive, ref } from 'vue';
import { ElMessage } from 'element-plus';
import { api, getUser } from '../api';
import { PASSWORD_HELP_TEXT, passwordValidationMessage } from '../password-policy';

const isAdmin = getUser()?.role === 'admin';
const list = ref([]);
const skuOptions = ref([]);
const visible = ref(false);
const showMore = ref(false);
const skuIds = ref([]);
const accountsDrawer = ref(false);
const accountDialog = ref(false);
const bindDialog = ref(false);
const selectedSupplier = ref(null);
const supplierAccounts = ref([]);
const unboundAccounts = ref([]);
const bindForm = reactive({ user_id: null });
const accountForm = reactive({
  name: '',
  email: '',
  phone: '',
  password: '',
});
const form = reactive({
  id: null,
  name: '',
  display_name: '',
  contact_name: '',
  contact_phone: '',
  wechat: '',
  skus: '',
  price_style: '中等',
  reliability: '一般',
  settlement_unit_price: '',
  status: 'active',
  note: '',
});

async function load() {
  list.value = (await api('/admin/suppliers')).data;
}

async function loadSupplierAccounts() {
  if (!selectedSupplier.value) return;
  supplierAccounts.value = (await api(`/admin/suppliers/${selectedSupplier.value.id}/accounts`)).data || [];
}

onMounted(async () => {
  skuOptions.value = (await api('/admin/skus')).data || [];
  await load();
});

function open(row) {
  if (row) {
    Object.assign(form, {
      id: row.id,
      name: row.name,
      display_name: row.display_name || '',
      contact_name: row.contact_name || '',
      contact_phone: row.contact_phone || '',
      wechat: row.wechat || '',
      skus: row.skus || '',
      price_style: row.price_style || '中等',
      reliability: row.reliability || '一般',
      settlement_unit_price: row.settlement_unit_price ?? '',
      status: row.status || 'active',
      note: row.note || '',
    });
    skuIds.value = String(row.skus || '')
      .split(/[,，]/)
      .map((s) => s.trim())
      .filter(Boolean)
      .map((name) => skuOptions.value.find((s) => s.name === name)?.id)
      .filter(Boolean);
    showMore.value = !!(row.contact_name || row.contact_phone || row.wechat || row.note);
  } else {
    Object.assign(form, {
      id: null,
      name: '',
      display_name: '',
      contact_name: '',
      contact_phone: '',
      wechat: '',
      skus: '',
      price_style: '中等',
      reliability: '一般',
      settlement_unit_price: '',
      status: 'active',
      note: '',
    });
    skuIds.value = [];
    showMore.value = false;
  }
  visible.value = true;
}

async function openAccounts(row) {
  selectedSupplier.value = row;
  accountsDrawer.value = true;
  try {
    await loadSupplierAccounts();
  } catch (error) {
    ElMessage.error(error.message || '供应商账号加载失败');
  }
}

function openCreateAccount() {
  Object.assign(accountForm, { name: '', email: '', phone: '', password: '' });
  accountDialog.value = true;
}

async function createAccount() {
  if (!accountForm.email.trim() && !accountForm.phone.trim()) {
    ElMessage.warning('邮箱和手机号至少填写一项');
    return;
  }
  const passwordError = passwordValidationMessage(accountForm.password);
  if (passwordError) {
    ElMessage.warning(passwordError);
    return;
  }
  try {
    await api(`/admin/suppliers/${selectedSupplier.value.id}/accounts`, {
      method: 'POST',
      body: {
        name: accountForm.name.trim(),
        email: accountForm.email.trim(),
        phone: accountForm.phone.trim(),
        password: accountForm.password,
      },
    });
    accountDialog.value = false;
    ElMessage.success('供应商账号已创建并绑定');
    await loadSupplierAccounts();
  } catch (error) {
    ElMessage.error(error.message || '创建账号失败');
  }
}

async function openBindAccount() {
  bindForm.user_id = null;
  try {
    unboundAccounts.value = (await api('/admin/supplier-accounts?unbound=true')).data || [];
    bindDialog.value = true;
  } catch (error) {
    ElMessage.error(error.message || '未绑定账号加载失败');
  }
}

async function bindAccount() {
  if (!bindForm.user_id) {
    ElMessage.warning('请选择伙伴账号');
    return;
  }
  try {
    await api(`/admin/supplier-accounts/${bindForm.user_id}/supplier`, {
      method: 'PUT',
      body: { supplier_id: selectedSupplier.value.id },
    });
    bindDialog.value = false;
    ElMessage.success('供应商账号已绑定');
    await loadSupplierAccounts();
  } catch (error) {
    ElMessage.error(error.message || '绑定失败');
  }
}

async function unbindAccount(account) {
  try {
    await api(`/admin/supplier-accounts/${account.id}/supplier`, {
      method: 'PUT',
      body: { supplier_id: null },
    });
    ElMessage.success('账号已解绑');
    await loadSupplierAccounts();
  } catch (error) {
    ElMessage.error(error.message || '解绑失败');
  }
}

function accountLabel(account) {
  return [account.name, account.email || account.phone].filter(Boolean).join(' · ')
    || `账号 #${account.id}`;
}

async function save() {
  const name = String(form.name || '').trim();
  if (!name) {
    ElMessage.warning('请填写供应商名称');
    return;
  }
  const nameKey = name.toLowerCase();
  const currentNameKey = list.value
    .find((supplier) => supplier.id === form.id)?.name?.trim().toLowerCase();
  const nameChanged = !form.id || currentNameKey !== nameKey;
  const duplicate = nameChanged && list.value.some((supplier) =>
    supplier.id !== form.id && String(supplier.name || '').trim().toLowerCase() === nameKey,
  );
  if (duplicate) {
    ElMessage.warning('供应商名称已存在');
    return;
  }
  const names = skuIds.value
    .map((id) => skuOptions.value.find((s) => s.id === id)?.name)
    .filter(Boolean);
  const body = {
    ...form,
    name,
    display_name: String(form.display_name || form.name).trim(),
    skus: names.join(','),
  };
  try {
    if (form.id) await api(`/admin/suppliers/${form.id}`, { method: 'PUT', body });
    else await api('/admin/suppliers', { method: 'POST', body });
    ElMessage.success('已保存');
    visible.value = false;
    await load();
  } catch (e) {
    ElMessage.error(e.message);
  }
}

async function deleteSupplier(supplier) {
  try {
    await api(`/admin/suppliers/${supplier.id}`, { method: 'DELETE' });
    ElMessage.success('供应商资料已逻辑删除');
    if (selectedSupplier.value?.id === supplier.id) {
      accountsDrawer.value = false;
      selectedSupplier.value = null;
    }
    await load();
  } catch (error) {
    ElMessage.error(error.message || '删除供应商失败');
  }
}
</script>

<template>
  <div>
    <div class="page-head">
      <h2>供应商管理</h2>
      <el-button type="primary" @click="open()">新增</el-button>
    </div>
    <el-table :data="list" style="margin-top: 12px">
      <el-table-column prop="name" label="名称" />
      <el-table-column prop="display_name" label="脱敏名" />
      <el-table-column prop="contact_name" label="联系人" width="100" />
      <el-table-column prop="contact_phone" label="联系电话" width="130" />
      <el-table-column label="结算单价" width="130">
        <template #default="{ row }">
          {{ row.settlement_unit_price == null ? '—' : Number(row.settlement_unit_price).toLocaleString('zh-CN', { maximumFractionDigits: 4 }) }}
        </template>
      </el-table-column>
      <el-table-column label="状态" width="90">
        <template #default="{ row }">
          <el-tag :type="row.status === 'inactive' ? 'info' : 'success'" size="small">
            {{ row.status === 'inactive' ? '停用' : '正常' }}
          </el-tag>
        </template>
      </el-table-column>
      <el-table-column prop="skus" label="擅长 SKU" />
      <el-table-column prop="reliability" label="靠谱程度" width="100" />
      <el-table-column label="操作" width="230" fixed="right">
        <template #default="{ row }">
          <el-button link type="primary" @click="openAccounts(row)">账号管理</el-button>
          <el-button link type="primary" @click="open(row)">编辑</el-button>
          <el-popconfirm
            v-if="isAdmin"
            title="仅删除供应商资料，伙伴账号和历史业务记录会保留。确认删除？"
            confirm-button-text="删除"
            cancel-button-text="取消"
            @confirm="deleteSupplier(row)"
          >
            <template #reference><el-button link type="danger">删除</el-button></template>
          </el-popconfirm>
        </template>
      </el-table-column>
    </el-table>
    <el-dialog v-model="visible" :title="form.id ? '编辑供应商' : '新增供应商'" width="520px" destroy-on-close>
      <el-form label-width="90px">
        <el-form-item label="名称" required>
          <el-input v-model="form.name" placeholder="内部名称" />
        </el-form-item>
        <el-form-item label="脱敏名">
          <el-input
            v-model="form.display_name"
            :placeholder="form.name ? `默认：${form.name}` : '对客展示名，默认同名称'"
          />
        </el-form-item>
        <el-form-item label="擅长 SKU">
          <el-select v-model="skuIds" multiple filterable style="width: 100%" placeholder="可选">
            <el-option v-for="s in skuOptions" :key="s.id" :label="s.name" :value="s.id" />
          </el-select>
        </el-form-item>
        <el-form-item label="结算单价">
          <el-input v-model="form.settlement_unit_price" inputmode="decimal" />
        </el-form-item>
        <el-form-item label="状态">
          <el-select v-model="form.status" style="width: 160px">
            <el-option label="正常" value="active" />
            <el-option label="停用" value="inactive" />
          </el-select>
        </el-form-item>
        <el-form-item label="报价风格">
          <el-select v-model="form.price_style" style="width: 160px">
            <el-option label="偏高" value="偏高" />
            <el-option label="中等" value="中等" />
            <el-option label="偏低" value="偏低" />
          </el-select>
        </el-form-item>
        <el-form-item label="靠谱程度">
          <el-select v-model="form.reliability" style="width: 160px">
            <el-option label="靠谱" value="靠谱" />
            <el-option label="一般" value="一般" />
            <el-option label="需谨慎" value="需谨慎" />
          </el-select>
        </el-form-item>
        <el-divider content-position="left">
          <el-button link type="primary" @click="showMore = !showMore">
            {{ showMore ? '收起联系信息' : '展开联系信息（可选）' }}
          </el-button>
        </el-divider>
        <template v-if="showMore">
          <el-form-item label="联系人"><el-input v-model="form.contact_name" /></el-form-item>
          <el-form-item label="电话"><el-input v-model="form.contact_phone" /></el-form-item>
          <el-form-item label="微信"><el-input v-model="form.wechat" /></el-form-item>
          <el-form-item label="备注"><el-input v-model="form.note" type="textarea" /></el-form-item>
        </template>
      </el-form>
      <template #footer>
        <el-button @click="visible = false">取消</el-button>
        <el-button type="primary" @click="save">保存</el-button>
      </template>
    </el-dialog>

    <el-drawer v-model="accountsDrawer" title="供应商账号" size="min(760px, 94vw)">
      <template v-if="selectedSupplier">
        <div class="account-supplier-head">
          <div class="account-supplier-name">{{ selectedSupplier.name }}</div>
          <div class="account-actions">
            <el-button @click="openBindAccount">绑定已有账号</el-button>
            <el-button type="primary" @click="openCreateAccount">新增账号</el-button>
          </div>
        </div>
        <el-table :data="supplierAccounts" stripe>
          <el-table-column prop="name" label="姓名" min-width="120">
            <template #default="{ row }">{{ row.name || '—' }}</template>
          </el-table-column>
          <el-table-column prop="email" label="邮箱" min-width="190">
            <template #default="{ row }">{{ row.email || '—' }}</template>
          </el-table-column>
          <el-table-column prop="phone" label="手机号" min-width="130">
            <template #default="{ row }">{{ row.phone || '—' }}</template>
          </el-table-column>
          <el-table-column label="状态" width="100">
            <template #default="{ row }">
              <el-tag :type="row.blacklisted ? 'danger' : 'success'" size="small">
                {{ row.blacklisted ? '已停用' : '正常' }}
              </el-tag>
            </template>
          </el-table-column>
          <el-table-column label="操作" width="90" fixed="right">
            <template #default="{ row }">
              <el-popconfirm title="确认解除该账号的供应商绑定？" @confirm="unbindAccount(row)">
                <template #reference><el-button link type="danger">解绑</el-button></template>
              </el-popconfirm>
            </template>
          </el-table-column>
          <template #empty>
            <el-empty description="暂无绑定账号" />
          </template>
        </el-table>
      </template>
    </el-drawer>

    <el-dialog v-model="accountDialog" title="新增供应商账号" width="520px" destroy-on-close>
      <el-form label-width="100px">
        <el-form-item label="姓名">
          <el-input v-model="accountForm.name" maxlength="100" />
        </el-form-item>
        <el-form-item label="邮箱">
          <el-input v-model="accountForm.email" />
        </el-form-item>
        <el-form-item label="手机号">
          <el-input v-model="accountForm.phone" />
        </el-form-item>
        <el-form-item label="初始密码" required>
          <el-input v-model="accountForm.password" type="password" show-password maxlength="72" />
        </el-form-item>
        <div class="account-form-hint">{{ PASSWORD_HELP_TEXT }}</div>
      </el-form>
      <template #footer>
        <el-button @click="accountDialog = false">取消</el-button>
        <el-button type="primary" @click="createAccount">创建并绑定</el-button>
      </template>
    </el-dialog>

    <el-dialog v-model="bindDialog" title="绑定已有伙伴账号" width="520px" destroy-on-close>
      <el-form label-width="100px">
        <el-form-item label="伙伴账号" required>
          <el-select v-model="bindForm.user_id" filterable style="width: 100%" placeholder="请选择伙伴账号">
            <el-option
              v-for="account in unboundAccounts"
              :key="account.id"
              :label="accountLabel(account)"
              :value="account.id"
            />
          </el-select>
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="bindDialog = false">取消</el-button>
        <el-button type="primary" @click="bindAccount">绑定</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<style scoped>
.page-head { display: flex; align-items: center; justify-content: space-between; gap: 16px; }
.account-supplier-head { display: flex; align-items: center; justify-content: space-between; gap: 16px; margin-bottom: 16px; }
.account-supplier-name { font-size: 16px; font-weight: 600; }
.account-actions { display: flex; gap: 8px; }
@media (max-width: 600px) {
  .page-head { align-items: flex-start; }
  .account-supplier-head { align-items: flex-start; flex-direction: column; }
}
</style>
