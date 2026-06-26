<template>
  <div class="user-owner-relations-view">
    <PageHeader title="用户归属关系" description="管理用户与区域、门店、经销商的归属关系" />

    <a-card :bordered="false">
      <div class="toolbar">
        <a-button type="primary" @click="showAddModal">
          <template #icon><PlusOutlined /></template>
          新增褰掑睘鍏崇郴
        </a-button>
      </div>

      <a-table
        :data-source="relationList"
        :columns="columns"
        :loading="loading"
        :pagination="pagination"
        row-key="id"
        @change="handleTableChange"
      >
        <template #bodyCell="{ column, record }">
          <template v-if="column.key === 'action'">
            <a-popconfirm title="确定删除该归属关系?" @confirm="handleDelete(record)">
              <a-button type="link" size="small" danger>删除</a-button>
            </a-popconfirm>
          </template>
        </template>
        <template #emptyText>
          <a-empty description="暂无归属关系" />
        </template>
      </a-table>
    </a-card>

    <a-modal
      v-model:visible="modalVisible"
      title="新增褰掑睘鍏崇郴"
      :confirm-loading="modalLoading"
      @ok="handleModalOk"
      @cancel="handleModalCancel"
    >
      <a-form :model="formState" layout="vertical" ref="formRef">
        <a-form-item label="选择用户" name="userId">
          <a-select v-model:value="formState.userId" placeholder="请选择用户">
            <a-select-option value="u-1">寮犱笁</a-select-option>
            <a-select-option value="u-2">鏉庡洓</a-select-option>
            <a-select-option value="u-3">鐜嬩簲</a-select-option>
          </a-select>
        </a-form-item>
        <a-form-item label="归属类型" name="ownerType">
          <a-select v-model:value="formState.ownerType" placeholder="请选择归属类型">
            <a-select-option value="region">区域</a-select-option>
            <a-select-option value="store">门店</a-select-option>
            <a-select-option value="dealer">经销商</a-select-option>
          </a-select>
        </a-form-item>
        <a-form-item label="描述">
          <a-input v-model:value="formState.ownerCode" placeholder="请输入编码" />
        </a-form-item>
        <a-form-item label="褰掑睘瀵硅薄名称">
          <a-input v-model:value="formState.ownerName" placeholder="请输入名称" />
        </a-form-item>
        <a-form-item label="鏈夋晥鏈">
          <a-range-picker v-model:value="formState.validDateRange" style="width: 100%" />
        </a-form-item>
      </a-form>
    </a-modal>
  </div>
</template>

<script setup lang="ts">
import { ref, reactive, onMounted } from 'vue';
import { PlusOutlined } from '@ant-design/icons-vue';
import { message } from 'ant-design-vue';
import type { Dayjs } from 'dayjs';
import dayjs from 'dayjs';
import { get, post, del } from '@/utils/request';
import PageHeader from '../components/PageHeader.vue';

interface RelationItem {
  id: string;
  userName: string;
  ownerType: string;
  ownerCode: string;
  ownerName: string;
  validFrom: string;
  validTo: string;
}

const loading = ref(false);
const relationList = ref<RelationItem[]>([]);

const columns = [
  { title: '用户名', dataIndex: 'userName', key: 'userName' },
  { title: '归属类型', dataIndex: 'ownerType', key: 'ownerType' },
  { title: '归属编码', dataIndex: 'ownerCode', key: 'ownerCode' },
  { title: '归属名称', dataIndex: 'ownerName', key: 'ownerName' },
  { title: '生效时间', dataIndex: 'validFrom', key: 'validFrom' },
  { title: '失效时间', dataIndex: 'validTo', key: 'validTo' },
  { title: '操作', key: 'action' },
];

const pagination = reactive({
  current: 1,
  pageSize: 20,
  total: 0,
  showSizeChanger: true,
  showTotal: (total: number) => `共 ${total} 条`,
});

const modalVisible = ref(false);
const modalLoading = ref(false);
const formRef = ref();

interface FormState {
  userId: string;
  ownerType: string;
  ownerCode: string;
  ownerName: string;
  validDateRange: [Dayjs, Dayjs] | null;
}

const formState = reactive<FormState>({
  userId: undefined as unknown as string,
  ownerType: undefined as unknown as string,
  ownerCode: '',
  ownerName: '',
  validDateRange: null,
});

async function fetchData() {
  loading.value = true;
  try {
    const result = await get<{ list: RelationItem[]; total: number }>('/api/admin/user-owner-relations?pageNo=' + pagination.current + '&pageSize=' + pagination.pageSize);
    if (Array.isArray(result)) {
      relationList.value = result;
      pagination.total = result.length;
    } else {
      relationList.value = result.list;
      pagination.total = result.total;
    }
  } catch (error) {
    message.error('操作失败');
  } finally {
    loading.value = false;
  }
}

function handleTableChange(pag: { current: number; pageSize: number }) {
  pagination.current = pag.current;
  pagination.pageSize = pag.pageSize;
  fetchData();
}

function showAddModal() {
  formState.userId = undefined as unknown as string;
  formState.ownerType = undefined as unknown as string;
  formState.ownerCode = '';
  formState.ownerName = '';
  formState.validDateRange = null;
  modalVisible.value = true;
}

async function handleModalOk() {
  try {
    await formRef.value?.validate();
    modalLoading.value = true;
    const validFrom = formState.validDateRange ? dayjs(formState.validDateRange[0]).format('YYYY-MM-DD') : '';
    const validTo = formState.validDateRange ? dayjs(formState.validDateRange[1]).format('YYYY-MM-DD') : '';
    await post('/api/admin/user-owner-relations', {
      userId: formState.userId,
      ownerType: formState.ownerType,
      ownerCode: formState.ownerCode,
      ownerName: formState.ownerName,
      validFrom,
      validTo,
    });
    message.success('操作成功');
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

async function handleDelete(record: RelationItem) {
  try {
    await del('/api/admin/user-owner-relations/' + record.id);
    message.success('归属关系已删除');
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
</style>
