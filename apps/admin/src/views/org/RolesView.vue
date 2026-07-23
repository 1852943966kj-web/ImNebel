<template>
  <div class="roles-view">
    <PageHeader title="角色管理" description="管理系统角色，配置角色权限" />

    <a-card :bordered="false">
      <div class="toolbar">
        <a-button type="primary" @click="showAddModal">
          <template #icon><PlusOutlined /></template>
          新增角色
        </a-button>
      </div>

      <PageStatePanel
        :state="pageState"
        @action="showAddModal"
        @retry="fetchData"
        @login="handleLogin"
      >
      <a-table
        class="product-table"
        :data-source="roleList"
        :columns="columns"
        :loading="loading"
        :pagination="false"
        row-key="id"
      >
        <template #bodyCell="{ column, record }">
          <template v-if="column.key === 'roleType'">
            <a-tag :color="record.roleType === 'system' ? 'blue' : 'default'">
              {{ record.roleType === 'system' ? '系统角色' : '自定义角色' }}
            </a-tag>
          </template>
          <template v-if="column.key === 'status'">
            <a-tag :color="isActiveStatus(record.status) ? 'green' : 'red'">
              {{ isActiveStatus(record.status) ? '正常' : '停用' }}
            </a-tag>
          </template>
          <template v-if="column.key === 'action'">
            <a-space>
              <a-button type="link" size="small" @click="handleEdit(record)">编辑</a-button>
              <a-popconfirm
                :title="isActiveStatus(record.status) ? '确定停用该角色？' : '确定启用该角色？'"
                @confirm="handleToggleStatus(record)"
              >
                <a-button type="link" size="small">{{ isActiveStatus(record.status) ? '停用' : '启用' }}</a-button>
              </a-popconfirm>
              <a-popconfirm title="确定删除该角色?" @confirm="handleDelete(record)">
                <a-button type="link" size="small" danger>删除</a-button>
              </a-popconfirm>
            </a-space>
          </template>
        </template>
        <template #emptyText>
          <a-empty description="暂无角色" />
        </template>
      </a-table>
      </PageStatePanel>
    </a-card>

    <a-modal
      v-model:open="modalVisible"
      :title="isEditing ? '编辑角色' : '新增角色'"
      :confirm-loading="modalLoading"
      @ok="handleModalOk"
      @cancel="handleModalCancel"
    >
      <a-form :model="formState" :rules="formRules" layout="vertical" ref="formRef">
        <a-form-item label="角色编码" name="roleCode">
          <a-input v-model:value="formState.roleCode" placeholder="请输入编码" :disabled="isEditing" />
        </a-form-item>
        <a-form-item label="名称" name="roleName">
          <a-input v-model:value="formState.roleName" placeholder="请输入名称" />
        </a-form-item>
        <a-form-item label="角色类型" name="roleType">
          <a-select v-model:value="formState.roleType" placeholder="请选择类型">
            <a-select-option value="system">系统角色</a-select-option>
            <a-select-option value="custom">自定义角色</a-select-option>
          </a-select>
        </a-form-item>
        <a-form-item label="描述">
          <a-textarea v-model:value="formState.description" placeholder="请输入描述" :rows="3" />
        </a-form-item>
      </a-form>
    </a-modal>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, reactive, onMounted } from 'vue';
import { useRouter } from 'vue-router';
import { PlusOutlined } from '@ant-design/icons-vue';
import { message } from 'ant-design-vue';
import PageHeader from '../components/PageHeader.vue';
import PageStatePanel from '@shared/components/PageStatePanel.vue';
import { resolvePageState } from '@shared/pageState';
import { get, post, put, patch, del } from '@/utils/request';

interface RoleItem {
  id: string;
  roleCode: string;
  roleName: string;
  roleType: string;
  description: string;
  status: string;
}

const router = useRouter();
const loading = ref(true);
const pageError = ref<unknown>();
const roleList = ref<RoleItem[]>([]);
const pageState = computed(() => resolvePageState({
  pending: loading.value,
  authorized: Boolean(localStorage.getItem('accessToken')),
  error: pageError.value,
  itemCount: roleList.value.length,
  emptyTitle: '暂无角色',
  emptyDescription: '新增角色后即可配置成员和功能权限',
  emptyActionLabel: '新增角色',
}));

const columns = [
  { title: '角色编码', dataIndex: 'roleCode', key: 'roleCode' },
  { title: '角色名称', dataIndex: 'roleName', key: 'roleName' },
  { title: '', dataIndex: 'roleType', key: 'roleType' },
  { title: '', dataIndex: 'description', key: 'description' },
  { title: '状态', dataIndex: 'status', key: 'status' },
  { title: '操作', key: 'action' },
];

const modalVisible = ref(false);
const modalLoading = ref(false);
const isEditing = ref(false);
const formRef = ref();

const editingId = ref('');

interface FormState {
  roleCode: string;
  roleName: string;
  roleType: string;
  description: string;
}

const formState = reactive<FormState>({
  roleCode: '',
  roleName: '',
  roleType: undefined as unknown as string,
  description: '',
});

const formRules = {
  roleCode: [{ required: true, message: '请输入编码', trigger: 'blur' }],
  roleName: [{ required: true, message: '请输入名称', trigger: 'blur' }],
  roleType: [{ required: true, message: '请选择类型', trigger: 'change' }],
};

async function fetchData() {
  loading.value = true;
  pageError.value = undefined;
  try {
    const result = await get<{ list: RoleItem[]; total: number }>('/api/admin/roles?pageNo=1&pageSize=100');
    roleList.value = result.list;
  } catch (error) {
    pageError.value = error;
    message.error('操作失败');
  } finally {
    loading.value = false;
  }
}

function handleLogin() {
  void router.push({ name: 'login' });
}

function isActiveStatus(status: string) {
  return String(status).toLowerCase() === 'active';
}

function showAddModal() {
  isEditing.value = false;
  editingId.value = '';
  formState.roleCode = '';
  formState.roleName = '';
  formState.roleType = undefined as unknown as string;
  formState.description = '';
  modalVisible.value = true;
}

function handleEdit(record: RoleItem) {
  isEditing.value = true;
  editingId.value = record.id;
  formState.roleCode = record.roleCode;
  formState.roleName = record.roleName;
  formState.roleType = record.roleType;
  formState.description = record.description;
  modalVisible.value = true;
}

async function handleModalOk() {
  try {
    await formRef.value?.validate();
    modalLoading.value = true;
    if (isEditing.value) {
      await put(`/api/admin/roles/${editingId.value}`, formState);
      message.success('操作成功');
    } else {
      await post('/api/admin/roles', formState);
      message.success('操作成功');
    }
    modalVisible.value = false;
    fetchData();
  } catch (error) {
    if (error && (error as Record<string, unknown>).errorFields) return;
    message.error('操作失败');
  } finally {
    modalLoading.value = false;
  }
}

function handleModalCancel() {
  modalVisible.value = false;
}

async function handleDelete(record: RoleItem) {
  try {
    await del(`/api/admin/roles/${record.id}`);
    message.success('角色已删除');
    fetchData();
  } catch (error) {
    message.error('操作失败');
  }
}

async function handleToggleStatus(record: RoleItem) {
  try {
    if (isActiveStatus(record.status)) {
      await patch(`/api/admin/roles/${record.id}/disable`);
      message.success('角色已停用');
    } else {
      await patch(`/api/admin/roles/${record.id}/enable`);
      message.success('角色已启用');
    }
    fetchData();
  } catch (error) {
    message.error('操作失败');
  }
}

onMounted(() => {
  fetchData();
});
</script>

<style scoped>
.toolbar {
  display: flex;
  justify-content: flex-end;
  margin-bottom: 16px;
}

.roles-view {
  color: var(--product-text-primary);
}
</style>
