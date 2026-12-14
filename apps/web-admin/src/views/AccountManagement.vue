<script setup>
import { onMounted, reactive, ref } from 'vue';
import { ElMessage } from 'element-plus';
import { api } from '../api';
import { PASSWORD_HELP_TEXT, passwordValidationMessage } from '../password-policy';

const ROLE_LABELS = {
  customer: '客户',
  partner: '供应商',
  broker: 'Broker',
  admin: 'Admin',
};

const accounts = ref([]);
const loading = ref(false);
const saving = ref(false);
const total = ref(0);
const page = ref(1);
const pageSize = ref(20);
const filter = reactive({ role: '', keyword: '' });
const accountDialog = ref(false);
const passwordDialog = ref(false);
const editingId = ref(null);
const passwordTarget = ref(null);
const form = reactive({
  name: '',
  email: '',
  phone: '',
  role: 'customer',
  password: '',
});
const passwordForm = reactive({ password: '', confirm: '' });

async function load() {
  loading.value = true;
  try {
    const params = new URLSearchParams({
      page: String(page.value),
      page_size: String(pageSize.value),
    });
    if (filter.role) params.set('role', filter.role);
    if (filter.keyword.trim()) params.set('keyword', filter.keyword.trim());
    const result = (await api(`/admin/accounts?${params}`)).data;
    accounts.value = result?.rows || [];
    total.value = result?.total || 0;
  } catch (error) {
    ElMessage.error(error.message || '账号列表加载失败');
  } finally {
    loading.value = false;
  }
}

function search() {
  page.value = 1;
  load();
}

function openCreate() {
  editingId.value = null;
  Object.assign(form, {
    name: '',
    email: '',
    phone: '',
    role: 'customer',
    password: '',
  });
  accountDialog.value = true;
}

function openEdit(row) {
  editingId.value = row.id;
  Object.assign(form, {
    name: row.name || '',
    email: row.email || '',
    phone: row.phone || '',
    role: row.role,
    password: '',
  });
  accountDialog.value = true;
}

async function saveAccount() {
  if (!form.name.trim()) {
    ElMessage.warning('请填写姓名');
    return;
  }
  if (!form.email.trim() && !form.phone.trim()) {
    ElMessage.warning('邮箱和手机号至少填写一项');
    return;
  }
  if (!editingId.value) {
    const passwordError = passwordValidationMessage(form.password);
    if (passwordError) {
      ElMessage.warning(passwordError);
      return;
    }
  }

  saving.value = true;
  try {
    const body = {
      name: form.name.trim(),
      email: form.email.trim(),
      phone: form.phone.trim(),
    };
    if (!editingId.value) {
      body.role = form.role;
      body.password = form.password;
    }
    if (editingId.value) {
      await api(`/admin/accounts/${editingId.value}`, { method: 'PUT', body });
      ElMessage.success('账号资料已更新');
    } else {
      await api('/admin/accounts', { method: 'POST', body });
      ElMessage.success('账号已创建');
    }
    accountDialog.value = false;
    await load();
  } catch (error) {
    ElMessage.error(error.message || '保存账号失败');
  } finally {
    saving.value = false;
  }
}

function openResetPassword(row) {
  passwordTarget.value = row;
  Object.assign(passwordForm, { password: '', confirm: '' });
  passwordDialog.value = true;
}

async function resetPassword() {
  const passwordError = passwordValidationMessage(passwordForm.password);
  if (passwordError) {
    ElMessage.warning(passwordError);
    return;
  }
  if (passwordForm.password !== passwordForm.confirm) {
    ElMessage.warning('两次输入的密码不一致');
    return;
  }
  saving.value = true;
  try {
    await api(`/admin/accounts/${passwordTarget.value.id}/reset-password`, {
      method: 'POST',
      body: { password: passwordForm.password },
    });
    passwordDialog.value = false;
    ElMessage.success('密码已重置');
  } catch (error) {
    ElMessage.error(error.message || '重置密码失败');
  } finally {
    saving.value = false;
  }
}

async function deleteAccount(row) {
  try {
    await api(`/admin/accounts/${row.id}`, { method: 'DELETE' });
    ElMessage.success('账号已逻辑删除');
    if (accounts.value.length === 1 && page.value > 1) page.value -= 1;
    await load();
  } catch (error) {
    ElMessage.error(error.message || '删除账号失败');
  }
}

function formatCreatedAt(value) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString('zh-CN', { hour12: false });
}

onMounted(load);
</script>

<template>
  <div>
    <div class="page-head account-page-head">
      <h2>账号管理</h2>
      <el-button type="primary" @click="openCreate">新增账号</el-button>
    </div>

    <div class="account-toolbar">
      <el-select v-model="filter.role" clearable placeholder="全部账号类型" style="width: 170px" @change="search">
        <el-option v-for="(label, role) in ROLE_LABELS" :key="role" :label="label" :value="role" />
      </el-select>
      <el-input
        v-model="filter.keyword"
        clearable
        placeholder="搜索姓名、邮箱或手机号"
        style="width: min(360px, 100%)"
        @keyup.enter="search"
        @clear="search"
      />
      <el-button type="primary" @click="search">搜索</el-button>
    </div>

    <el-table v-loading="loading" :data="accounts" stripe>
      <el-table-column prop="name" label="姓名" min-width="140">
        <template #default="{ row }">{{ row.name || '—' }}</template>
      </el-table-column>
      <el-table-column prop="email" label="邮箱" min-width="210">
        <template #default="{ row }">{{ row.email || '—' }}</template>
      </el-table-column>
      <el-table-column prop="phone" label="手机号" min-width="140">
        <template #default="{ row }">{{ row.phone || '—' }}</template>
      </el-table-column>
      <el-table-column label="账号类型" width="120">
        <template #default="{ row }">{{ ROLE_LABELS[row.role] || row.role }}</template>
      </el-table-column>
      <el-table-column prop="created_at" label="创建时间" min-width="180">
        <template #default="{ row }">{{ formatCreatedAt(row.created_at) }}</template>
      </el-table-column>
      <el-table-column label="操作" width="220" fixed="right">
        <template #default="{ row }">
          <el-button link type="primary" @click="openEdit(row)">编辑</el-button>
          <el-button link type="primary" @click="openResetPassword(row)">重置密码</el-button>
          <el-popconfirm
            title="删除后该账号不能再登录，历史业务记录会保留。确认删除？"
            confirm-button-text="删除"
            cancel-button-text="取消"
            @confirm="deleteAccount(row)"
          >
            <template #reference><el-button link type="danger">删除</el-button></template>
          </el-popconfirm>
        </template>
      </el-table-column>
      <template #empty>
        <el-empty description="暂无账号" />
      </template>
    </el-table>

    <div class="account-pagination">
      <el-pagination
        v-model:current-page="page"
        v-model:page-size="pageSize"
        :total="total"
        :page-sizes="[10, 20, 50, 100]"
        layout="total, sizes, prev, pager, next"
        @current-change="load"
        @size-change="search"
      />
    </div>

    <el-dialog
      v-model="accountDialog"
      :title="editingId ? '编辑账号' : '新增账号'"
      width="520px"
      destroy-on-close
    >
      <el-form label-width="110px">
        <el-form-item v-if="!editingId" label="账号类型" required>
          <el-select v-model="form.role" style="width: 100%">
            <el-option v-for="(label, role) in ROLE_LABELS" :key="role" :label="label" :value="role" />
          </el-select>
        </el-form-item>
        <el-form-item label="姓名" required>
          <el-input v-model="form.name" maxlength="100" />
        </el-form-item>
        <el-form-item label="邮箱">
          <el-input v-model="form.email" type="email" maxlength="200" autocomplete="off" />
        </el-form-item>
        <el-form-item label="手机号">
          <el-input v-model="form.phone" maxlength="11" autocomplete="off" />
        </el-form-item>
        <el-form-item v-if="!editingId" label="初始密码" required>
          <el-input
            v-model="form.password"
            type="password"
            show-password
            maxlength="72"
            autocomplete="new-password"
          />
        </el-form-item>
        <div v-if="!editingId" class="account-form-hint">{{ PASSWORD_HELP_TEXT }}</div>
      </el-form>
      <template #footer>
        <el-button @click="accountDialog = false">取消</el-button>
        <el-button type="primary" :loading="saving" @click="saveAccount">保存</el-button>
      </template>
    </el-dialog>

    <el-dialog v-model="passwordDialog" title="重置密码" width="460px" destroy-on-close>
      <el-form label-width="100px">
        <el-form-item label="账号">
          <span>{{ passwordTarget?.name || passwordTarget?.email || passwordTarget?.phone }}</span>
        </el-form-item>
        <el-form-item label="新密码" required>
          <el-input
            v-model="passwordForm.password"
            type="password"
            show-password
            maxlength="72"
            autocomplete="new-password"
          />
        </el-form-item>
        <el-form-item label="确认密码" required>
          <el-input
            v-model="passwordForm.confirm"
            type="password"
            show-password
            maxlength="72"
            autocomplete="new-password"
          />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="passwordDialog = false">取消</el-button>
        <el-button type="primary" :loading="saving" @click="resetPassword">确认重置</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<style scoped>
.account-page-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
}

.account-toolbar {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  margin-bottom: 16px;
}

.account-pagination {
  display: flex;
  justify-content: flex-end;
  margin-top: 16px;
}

.account-form-hint {
  margin: -4px 0 0 110px;
  color: #909399;
  font-size: 12px;
  line-height: 1.5;
}

@media (max-width: 640px) {
  .account-pagination {
    justify-content: flex-start;
    overflow-x: auto;
  }
}
</style>
