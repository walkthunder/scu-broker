<script setup>
import { onMounted, reactive, ref } from 'vue';
import { ElMessage } from 'element-plus';
import { api, getUser } from '../api';

const TYPE_LABEL = { auction: '拍卖企业', exchange: '产权交易机构', other: '其他' };

const isAdmin = getUser()?.role === 'admin';
const list = ref([]);
const loading = ref(false);
const visible = ref(false);
const saving = ref(false);
const form = reactive({
  id: null,
  name: '',
  type: 'auction',
  website: '',
  contact_name: '',
  contact_phone: '',
  active: true,
  note: '',
});

async function load() {
  loading.value = true;
  try {
    list.value = (await api('/admin/listing-center/platforms')).data;
  } finally {
    loading.value = false;
  }
}

onMounted(load);

function open(row) {
  Object.assign(
    form,
    row
      ? { ...row }
      : { id: null, name: '', type: 'auction', website: '', contact_name: '', contact_phone: '', active: true, note: '' },
  );
  visible.value = true;
}

async function save() {
  if (!form.name.trim()) {
    ElMessage.warning('请填写机构名称');
    return;
  }
  saving.value = true;
  try {
    if (form.id) {
      await api(`/admin/listing-center/platforms/${form.id}`, { method: 'PUT', body: form });
    } else {
      await api('/admin/listing-center/platforms', { method: 'POST', body: form });
    }
    ElMessage.success('已保存');
    visible.value = false;
    load();
  } catch (e) {
    ElMessage.error(e.message);
  } finally {
    saving.value = false;
  }
}

async function deletePlatform(platform) {
  try {
    await api(`/admin/listing-center/platforms/${platform.id}`, { method: 'DELETE' });
    ElMessage.success('挂牌渠道已逻辑删除');
    await load();
  } catch (error) {
    ElMessage.error(error.message || '删除挂牌渠道失败');
  }
}
</script>

<template>
  <div class="platform-page">
    <div class="page-head">
      <h2>挂牌渠道</h2>
      <el-button type="primary" @click="open(null)">新增机构</el-button>
    </div>

    <el-table v-loading="loading" :data="list">
      <el-table-column prop="name" label="机构名称" min-width="160" />
      <el-table-column label="类型" width="130">
        <template #default="{ row }">{{ TYPE_LABEL[row.type] || row.type }}</template>
      </el-table-column>
      <el-table-column prop="website" label="官网 / 场内链接" min-width="180">
        <template #default="{ row }">
          <a v-if="row.website" :href="row.website" target="_blank" rel="noopener">{{ row.website }}</a>
          <span v-else>—</span>
        </template>
      </el-table-column>
      <el-table-column prop="contact_name" label="联系人" width="110" />
      <el-table-column prop="contact_phone" label="联系电话" width="140" />
      <el-table-column label="状态" width="90">
        <template #default="{ row }">
          <el-tag :type="row.active ? 'success' : 'info'">{{ row.active ? '合作中' : '停用' }}</el-tag>
        </template>
      </el-table-column>
      <el-table-column prop="note" label="备注" min-width="140" />
      <el-table-column label="操作" width="160" fixed="right">
        <template #default="{ row }">
          <el-button link type="primary" @click="open(row)">编辑</el-button>
          <el-popconfirm
            v-if="isAdmin"
            title="仅删除渠道资料，历史挂牌和交易记录会保留。确认删除？"
            confirm-button-text="删除"
            cancel-button-text="取消"
            @confirm="deletePlatform(row)"
          >
            <template #reference><el-button link type="danger">删除</el-button></template>
          </el-popconfirm>
        </template>
      </el-table-column>
    </el-table>

    <el-dialog v-model="visible" :title="form.id ? '编辑机构' : '新增机构'" width="520px">
      <el-form label-width="110px">
        <el-form-item label="机构名称" required>
          <el-input v-model="form.name" placeholder="如：阿里拍卖" />
        </el-form-item>
        <el-form-item label="机构类型">
          <el-select v-model="form.type" style="width: 200px">
            <el-option label="拍卖企业" value="auction" />
            <el-option label="产权交易机构" value="exchange" />
            <el-option label="其他" value="other" />
          </el-select>
        </el-form-item>
        <el-form-item label="官网/链接"><el-input v-model="form.website" /></el-form-item>
        <el-form-item label="联系人"><el-input v-model="form.contact_name" /></el-form-item>
        <el-form-item label="联系电话"><el-input v-model="form.contact_phone" /></el-form-item>
        <el-form-item label="状态">
          <el-switch v-model="form.active" active-text="合作中" inactive-text="停用" />
        </el-form-item>
        <el-form-item label="备注"><el-input v-model="form.note" type="textarea" :rows="2" /></el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="visible = false">取消</el-button>
        <el-button type="primary" :loading="saving" @click="save">保存</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<style scoped>
.platform-page { display: grid; gap: 16px; }
.platform-page .page-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; margin-bottom: 0; }
</style>
