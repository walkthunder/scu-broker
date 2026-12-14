<script setup>
import { computed, onMounted, reactive, ref } from 'vue';
import { ElMessage } from 'element-plus';
import { api, getUser } from '../api';
import { PASSWORD_HELP_TEXT, passwordValidationMessage } from '../password-policy';

const isAdmin = computed(() => getUser()?.role === 'admin');
const companies = ref([]);
const loading = ref(false);
const companyDialog = ref(false);
const accountDrawer = ref(false);
const accountDialog = ref(false);
const bindDialog = ref(false);
const currentCompanyId = ref(null);
const unboundAccounts = ref([]);

const companyForm = reactive({
  id: null,
  name: '',
  credit_code: '',
  contact_name: '',
  contact_phone: '',
});
const accountForm = reactive({
  name: '',
  email: '',
  phone: '',
  password: '',
});
const bindForm = reactive({ user_id: null });

const currentCompany = computed(() =>
  companies.value.find((company) => company.id === currentCompanyId.value) || null,
);

async function load() {
  loading.value = true;
  try {
    companies.value = (await api('/admin/customer-companies')).data || [];
  } catch (error) {
    ElMessage.error(error.message || '客户列表加载失败');
  } finally {
    loading.value = false;
  }
}

function openCompany(row = null) {
  Object.assign(companyForm, row
    ? {
        id: row.id,
        name: row.name || '',
        credit_code: row.credit_code || '',
        contact_name: row.contact_name || '',
        contact_phone: row.contact_phone || '',
      }
    : { id: null, name: '', credit_code: '', contact_name: '', contact_phone: '' });
  companyDialog.value = true;
}

async function saveCompany() {
  const name = companyForm.name.trim();
  if (!name) {
    ElMessage.warning('请填写客户名称');
    return;
  }
  const nameKey = name.toLowerCase();
  const currentNameKey = companies.value
    .find((company) => company.id === companyForm.id)?.name?.trim().toLowerCase();
  const nameChanged = !companyForm.id || currentNameKey !== nameKey;
  const duplicate = nameChanged && companies.value.some((company) =>
    company.id !== companyForm.id && String(company.name || '').trim().toLowerCase() === nameKey,
  );
  if (duplicate) {
    ElMessage.warning('客户名称已存在');
    return;
  }
  const body = {
    name,
    credit_code: companyForm.credit_code.trim(),
    contact_name: companyForm.contact_name.trim(),
    contact_phone: companyForm.contact_phone.trim(),
  };
  try {
    if (companyForm.id) {
      await api(`/admin/customer-companies/${companyForm.id}`, { method: 'PUT', body });
    } else {
      await api('/admin/customer-companies', { method: 'POST', body });
    }
    companyDialog.value = false;
    ElMessage.success('客户信息已保存');
    await load();
  } catch (error) {
    ElMessage.error(error.message || '保存失败');
  }
}

async function deleteCompany(company) {
  try {
    await api(`/admin/customer-companies/${company.id}`, { method: 'DELETE' });
    ElMessage.success('客户资料已逻辑删除');
    if (currentCompanyId.value === company.id) accountDrawer.value = false;
    await load();
  } catch (error) {
    ElMessage.error(error.message || '删除客户失败');
  }
}

function openAccounts(row) {
  currentCompanyId.value = row.id;
  accountDrawer.value = true;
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
    await api(`/admin/customer-companies/${currentCompanyId.value}/accounts`, {
      method: 'POST',
      body: {
        name: accountForm.name.trim(),
        email: accountForm.email.trim(),
        phone: accountForm.phone.trim(),
        password: accountForm.password,
      },
    });
    accountDialog.value = false;
    ElMessage.success('客户账号已创建并绑定');
    await load();
  } catch (error) {
    ElMessage.error(error.message || '创建账号失败');
  }
}

async function openBindAccount() {
  bindForm.user_id = null;
  try {
    unboundAccounts.value = (await api('/admin/customer-accounts?unbound=true')).data || [];
    bindDialog.value = true;
  } catch (error) {
    ElMessage.error(error.message || '未绑定账号加载失败');
  }
}

async function bindAccount() {
  if (!bindForm.user_id) {
    ElMessage.warning('请选择客户账号');
    return;
  }
  try {
    await api(`/admin/customer-accounts/${bindForm.user_id}/company`, {
      method: 'PUT',
      body: { customer_company_id: currentCompanyId.value },
    });
    bindDialog.value = false;
    ElMessage.success('客户账号已绑定');
    await load();
  } catch (error) {
    ElMessage.error(error.message || '绑定失败');
  }
}

async function unbindAccount(account) {
  try {
    await api(`/admin/customer-accounts/${account.id}/company`, {
      method: 'PUT',
      body: { customer_company_id: null },
    });
    ElMessage.success('账号已解绑');
    await load();
  } catch (error) {
    ElMessage.error(error.message || '解绑失败');
  }
}

function accountLabel(account) {
  return [account.name, account.email || account.phone].filter(Boolean).join(' · ') || `账号 #${account.id}`;
}

onMounted(load);
</script>

<template>
  <div>
    <div class="page-head">
      <h2>客户管理</h2>
      <el-button type="primary" @click="openCompany()">新增客户</el-button>
    </div>

    <el-table v-loading="loading" :data="companies" stripe>
      <el-table-column prop="name" label="客户名称" min-width="200" show-overflow-tooltip />
      <el-table-column prop="credit_code" label="统一社会信用代码" min-width="190">
        <template #default="{ row }">{{ row.credit_code || '—' }}</template>
      </el-table-column>
      <el-table-column label="联系人" min-width="180">
        <template #default="{ row }">
          {{ row.contact_name || '—' }}<span v-if="row.contact_phone"> · {{ row.contact_phone }}</span>
        </template>
      </el-table-column>
      <el-table-column label="绑定账号" min-width="220">
        <template #default="{ row }">
          <el-tag v-for="account in row.accounts || []" :key="account.id" size="small" class="account-tag">
            {{ account.name || account.email || account.phone || `#${account.id}` }}
          </el-tag>
          <span v-if="!row.accounts?.length" class="muted">暂无账号</span>
        </template>
      </el-table-column>
      <el-table-column label="操作" width="250" fixed="right">
        <template #default="{ row }">
          <el-button link type="primary" @click="openAccounts(row)">账号管理</el-button>
          <el-button link type="primary" @click="openCompany(row)">编辑</el-button>
          <el-popconfirm
            v-if="isAdmin"
            title="仅删除客户资料，已绑定账号和历史交易会保留。确认删除？"
            confirm-button-text="删除"
            cancel-button-text="取消"
            @confirm="deleteCompany(row)"
          >
            <template #reference><el-button link type="danger">删除</el-button></template>
          </el-popconfirm>
        </template>
      </el-table-column>
      <template #empty>
        <el-empty description="暂无客户" />
      </template>
    </el-table>

    <el-dialog v-model="companyDialog" :title="companyForm.id ? '编辑客户' : '新增客户'" width="520px" destroy-on-close>
      <el-form label-width="150px">
        <el-form-item label="客户名称" required>
          <el-input v-model="companyForm.name" maxlength="200" />
        </el-form-item>
        <el-form-item label="统一社会信用代码">
          <el-input v-model="companyForm.credit_code" maxlength="18" placeholder="18 位字母或数字" />
        </el-form-item>
        <el-form-item label="联系人">
          <el-input v-model="companyForm.contact_name" maxlength="100" />
        </el-form-item>
        <el-form-item label="联系电话">
          <el-input v-model="companyForm.contact_phone" maxlength="50" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="companyDialog = false">取消</el-button>
        <el-button type="primary" @click="saveCompany">保存</el-button>
      </template>
    </el-dialog>

    <el-drawer v-model="accountDrawer" title="客户账号" size="min(760px, 94vw)">
      <template v-if="currentCompany">
        <div class="account-company-head">
          <div>
            <div class="account-company-name">{{ currentCompany.name }}</div>
            <div class="muted">{{ currentCompany.credit_code || '未填写统一社会信用代码' }}</div>
          </div>
          <div class="account-actions">
            <el-button @click="openBindAccount">绑定已有账号</el-button>
            <el-button type="primary" @click="openCreateAccount">新增账号</el-button>
          </div>
        </div>
        <el-table :data="currentCompany.accounts || []" stripe>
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
              <el-popconfirm title="确认解除该账号的客户绑定？" @confirm="unbindAccount(row)">
                <template #reference><el-button link type="danger">解绑</el-button></template>
              </el-popconfirm>
            </template>
          </el-table-column>
          <template #empty>
            <el-empty description="该客户还没有绑定账号" />
          </template>
        </el-table>
      </template>
    </el-drawer>

    <el-dialog v-model="accountDialog" title="新增并绑定客户账号" width="520px" destroy-on-close>
      <el-form label-width="110px">
        <el-form-item label="姓名"><el-input v-model="accountForm.name" maxlength="100" /></el-form-item>
        <el-form-item label="登录邮箱">
          <el-input v-model="accountForm.email" type="email" autocomplete="off" />
        </el-form-item>
        <el-form-item label="手机号">
          <el-input v-model="accountForm.phone" maxlength="11" autocomplete="off" />
        </el-form-item>
        <el-form-item label="初始密码" required>
          <el-input v-model="accountForm.password" type="password" show-password maxlength="72" autocomplete="new-password" />
        </el-form-item>
        <div class="muted account-form-hint">邮箱和手机号至少填写一项；{{ PASSWORD_HELP_TEXT }}</div>
      </el-form>
      <template #footer>
        <el-button @click="accountDialog = false">取消</el-button>
        <el-button type="primary" @click="createAccount">创建账号</el-button>
      </template>
    </el-dialog>

    <el-dialog v-model="bindDialog" title="绑定已有客户账号" width="520px" destroy-on-close>
      <el-form label-width="110px">
        <el-form-item label="客户账号" required>
          <el-select v-model="bindForm.user_id" filterable clearable style="width: 100%" placeholder="选择尚未绑定客户的账号">
            <el-option
              v-for="account in unboundAccounts"
              :key="account.id"
              :label="accountLabel(account)"
              :value="account.id"
            />
          </el-select>
        </el-form-item>
        <div class="muted account-form-hint">每个客户账号只能绑定一个客户。</div>
      </el-form>
      <template #footer>
        <el-button @click="bindDialog = false">取消</el-button>
        <el-button type="primary" @click="bindAccount">绑定账号</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<style scoped>
.page-head { display: flex; align-items: center; justify-content: space-between; gap: 16px; }
.account-tag { margin: 2px 6px 2px 0; }
.muted { color: var(--el-text-color-secondary); font-size: 13px; }
.account-company-head { display: flex; justify-content: space-between; align-items: center; gap: 16px; margin-bottom: 18px; }
.account-company-name { margin-bottom: 4px; font-size: 16px; font-weight: 600; }
.account-actions { display: flex; gap: 8px; }
.account-form-hint { margin: -4px 0 0 110px; }
@media (max-width: 600px) {
  .page-head { align-items: flex-start; }
  .account-company-head { align-items: flex-start; flex-direction: column; }
  .account-form-hint { margin-left: 0; }
}
</style>
