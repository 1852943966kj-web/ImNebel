<template>
  <div class="user-owner-relations-view">
    <PageHeader title="用户归属关系" description="维护用户与区域、门店、经销商、客户、渠道的业务归属" />

    <a-card :bordered="false">
      <div class="toolbar">
        <a-button type="primary" @click="showAddModal">
          <template #icon><PlusOutlined /></template>
          新增归属关系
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
        :data-source="relationList"
        :columns="columns"
        :loading="loading"
        :pagination="pagination"
        row-key="id"
        @change="handleTableChange"
      >
        <template #bodyCell="{ column, record }">
          <template v-if="column.key === 'ownerType'">
            <a-tag>{{ ownerTypeLabel(record.ownerType) }}</a-tag>
          </template>
          <template v-else-if="column.key === 'effectiveFrom'">
            {{ formatDate(record.effectiveFrom) || '-' }}
          </template>
          <template v-else-if="column.key === 'effectiveTo'">
            {{ formatDate(record.effectiveTo) || '-' }}
          </template>
          <template v-else-if="column.key === 'action'">
            <a-popconfirm title="确定删除该归属关系？" @confirm="handleDelete(record)">
              <a-button type="link" size="small" danger>删除</a-button>
            </a-popconfirm>
          </template>
        </template>
        <template #emptyText>
          <a-empty description="暂无归属关系" />
        </template>
      </a-table>
      </PageStatePanel>
    </a-card>

    <a-modal
      v-model:open="modalVisible"
      title="新增归属关系"
      :confirm-loading="modalLoading"
      @ok="handleModalOk"
      @cancel="handleModalCancel"
    >
      <a-form ref="formRef" :model="formState" :rules="formRules" layout="vertical">
        <a-form-item label="选择用户" name="userId">
          <a-select
            v-model:value="formState.userId"
            placeholder="请选择用户"
            show-search
            option-filter-prop="label"
          >
            <a-select-option
              v-for="user in userOptions"
              :key="user.id"
              :value="user.id"
              :label="user.username"
            >
              {{ user.username }}（{{ user.userCode }}）
            </a-select-option>
          </a-select>
        </a-form-item>
        <a-form-item label="归属类型" name="ownerType">
          <a-select v-model:value="formState.ownerType" placeholder="请选择归属类型">
            <a-select-option value="region">区域</a-select-option>
            <a-select-option value="store">门店</a-select-option>
            <a-select-option value="dealer">经销商</a-select-option>
            <a-select-option value="customer">客户</a-select-option>
            <a-select-option value="channel">渠道</a-select-option>
          </a-select>
        </a-form-item>
        <a-form-item label="归属编码" name="ownerObjectCode">
          <a-input v-model:value="formState.ownerObjectCode" placeholder="请输入区域、门店或经销商编码" />
        </a-form-item>
        <a-form-item label="归属名称" name="ownerObjectName">
          <a-input v-model:value="formState.ownerObjectName" placeholder="请输入归属对象名称" />
        </a-form-item>
        <a-form-item label="生效时间">
          <a-range-picker v-model:value="formState.validDateRange" style="width: 100%" />
        </a-form-item>
      </a-form>
    </a-modal>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue';
import { useRouter } from 'vue-router';
import { PlusOutlined } from '@ant-design/icons-vue';
import { message } from 'ant-design-vue';
import type { Dayjs } from 'dayjs';
import dayjs from 'dayjs';
import { del, get, post } from '@/utils/request';
import PageHeader from '../components/PageHeader.vue';
import PageStatePanel from '@shared/components/PageStatePanel.vue';
import { resolvePageState } from '@shared/pageState';

interface RelationItem {
  id: string;
  userId: string;
  userName?: string;
  username?: string;
  ownerType: string;
  ownerObjectCode: string;
  ownerObjectName: string;
  effectiveFrom: string | null;
  effectiveTo: string | null;
}

interface UserOption {
  id: string;
  userCode: string;
  username: string;
}

interface FormState {
  userId: string | undefined;
  ownerType: string | undefined;
  ownerObjectCode: string;
  ownerObjectName: string;
  validDateRange: [Dayjs, Dayjs] | null;
}

const router = useRouter();
const loading = ref(true);
const pageError = ref<unknown>();
const relationList = ref<RelationItem[]>([]);
const userOptions = ref<UserOption[]>([]);
const modalVisible = ref(false);
const modalLoading = ref(false);
const formRef = ref();
const pageState = computed(() => resolvePageState({
  pending: loading.value,
  authorized: Boolean(localStorage.getItem('accessToken')),
  error: pageError.value,
  itemCount: pagination.total,
  emptyTitle: '暂无归属关系',
  emptyDescription: '新增归属关系后，可按区域、门店、经销商、客户或渠道限制数据范围',
  emptyActionLabel: '新增归属关系',
}));

const columns = [
  { title: '用户', dataIndex: 'username', key: 'username' },
  { title: '归属类型', dataIndex: 'ownerType', key: 'ownerType' },
  { title: '归属编码', dataIndex: 'ownerObjectCode', key: 'ownerObjectCode' },
  { title: '归属名称', dataIndex: 'ownerObjectName', key: 'ownerObjectName' },
  { title: '生效时间', dataIndex: 'effectiveFrom', key: 'effectiveFrom' },
  { title: '失效时间', dataIndex: 'effectiveTo', key: 'effectiveTo' },
  { title: '操作', key: 'action', width: 90 },
];

const pagination = reactive({
  current: 1,
  pageSize: 20,
  total: 0,
  showSizeChanger: true,
  showTotal: (total: number) => `共 ${total} 条`,
});

const formState = reactive<FormState>({
  userId: undefined,
  ownerType: undefined,
  ownerObjectCode: '',
  ownerObjectName: '',
  validDateRange: null,
});

const formRules = {
  userId: [{ required: true, message: '请选择用户', trigger: 'change' }],
  ownerType: [{ required: true, message: '请选择归属类型', trigger: 'change' }],
  ownerObjectCode: [{ required: true, message: '请输入归属编码', trigger: 'blur' }],
  ownerObjectName: [{ required: true, message: '请输入归属名称', trigger: 'blur' }],
};

async function fetchUsers() {
  try {
    const result = await get<{ list: UserOption[]; total: number }>('/api/admin/users?pageNo=1&pageSize=100');
    userOptions.value = result.list;
  } catch (error) {
    userOptions.value = [];
    message.error(errorMessage(error, '加载用户列表失败，归属关系仍会展示用户 ID'));
  }
}

async function fetchData() {
  loading.value = true;
  pageError.value = undefined;
  try {
    const result = await get<RelationItem[] | { list: RelationItem[]; total: number }>('/api/admin/user-owner-relations');
    const list = Array.isArray(result) ? result : result.list;
    relationList.value = list.map((item) => ({
      ...item,
      username: item.username || item.userName || userOptions.value.find((user) => user.id === item.userId)?.username || item.userId,
    }));
    pagination.total = Array.isArray(result) ? result.length : result.total;
  } catch (error) {
    pageError.value = error;
    message.error(errorMessage(error, '加载归属关系失败'));
  } finally {
    loading.value = false;
  }
}

function handleLogin() {
  void router.push({ name: 'login' });
}

function handleTableChange(pag: { current: number; pageSize: number }) {
  pagination.current = pag.current;
  pagination.pageSize = pag.pageSize;
  fetchData();
}

function showAddModal() {
  formState.userId = undefined;
  formState.ownerType = undefined;
  formState.ownerObjectCode = '';
  formState.ownerObjectName = '';
  formState.validDateRange = null;
  modalVisible.value = true;
}

async function handleModalOk() {
  try {
    await formRef.value?.validate();
    modalLoading.value = true;
    await post('/api/admin/user-owner-relations', {
      userId: formState.userId,
      ownerType: formState.ownerType,
      ownerObjectCode: formState.ownerObjectCode,
      ownerObjectName: formState.ownerObjectName,
      effectiveFrom: formState.validDateRange ? dayjs(formState.validDateRange[0]).format('YYYY-MM-DD') : undefined,
      effectiveTo: formState.validDateRange ? dayjs(formState.validDateRange[1]).format('YYYY-MM-DD') : undefined,
    });
    message.success('归属关系已保存');
    modalVisible.value = false;
    await fetchData();
  } catch (error) {
    if (error && (error as Record<string, unknown>).errorFields) return;
    message.error(errorMessage(error, '保存归属关系失败'));
  } finally {
    modalLoading.value = false;
  }
}

function handleModalCancel() {
  modalVisible.value = false;
}

async function handleDelete(record: RelationItem) {
  try {
    await del('/api/admin/user-owner-relations/' + record.id);
    message.success('归属关系已删除');
    await fetchData();
  } catch (error) {
    message.error(errorMessage(error, '删除归属关系失败'));
  }
}

function ownerTypeLabel(type: string) {
  const map: Record<string, string> = {
    region: '区域',
    store: '门店',
    dealer: '经销商',
    customer: '客户',
    channel: '渠道',
  };
  return map[type] || type;
}

function formatDate(value?: string | null) {
  return value ? dayjs(value).format('YYYY-MM-DD') : '';
}

function errorMessage(error: unknown, fallback: string) {
  if (error instanceof Error && error.message) return error.message;
  return fallback;
}

onMounted(async () => {
  await fetchUsers();
  await fetchData();
});
</script>

<style scoped>
.toolbar {
  display: flex;
  justify-content: flex-end;
  margin-bottom: 16px;
}

.user-owner-relations-view {
  color: var(--product-text-primary);
}
</style>
