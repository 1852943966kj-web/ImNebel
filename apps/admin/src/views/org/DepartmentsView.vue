<template>
  <div class="departments-view">
    <PageHeader title="部门管理" description="管理组织架构中的部门信息" />

    <PageStatePanel
      :state="pageState"
      @action="showAddModal"
      @retry="fetchData"
      @login="handleLogin"
    >
    <a-row :gutter="16">
      <a-col :span="6">
        <a-card title="部门结构" :bordered="false">
          <a-tree
            v-if="deptTreeData.length > 0"
            :tree-data="deptTreeData"
            :default-expand-all="true"
            v-model:selectedKeys="selectedDeptKeys"
            @select="handleTreeSelect"
          />
          <a-empty v-else description="暂无部门" />
        </a-card>
      </a-col>
      <a-col :span="18">
        <a-card :bordered="false">
          <div class="toolbar">
            <div class="selected-hint">
              {{ selectedDeptName ? '当前：' + selectedDeptName : '全部部门' }}
            </div>
            <a-button type="primary" @click="showAddModal">
              <template #icon><PlusOutlined /></template>
              新增部门
            </a-button>
          </div>

          <a-table
            class="product-table"
            :data-source="deptList"
            :columns="columns"
            :loading="loading"
            :pagination="false"
            row-key="id"
          >
            <template #bodyCell="{ column, record }">
              <template v-if="column.key === 'status'">
                <a-tag :color="isActiveStatus(record.status) ? 'green' : 'red'">
                  {{ isActiveStatus(record.status) ? '正常' : '停用' }}
                </a-tag>
              </template>
              <template v-if="column.key === 'action'">
                <a-space>
                  <a-button type="link" size="small" @click="handleEdit(record)">编辑</a-button>
                  <a-popconfirm
                    :title="isActiveStatus(record.status) ? '确定停用该部门？' : '确定启用该部门？'"
                    @confirm="handleToggleStatus(record)"
                  >
                    <a-button type="link" size="small">{{ isActiveStatus(record.status) ? '停用' : '启用' }}</a-button>
                  </a-popconfirm>
                  <a-popconfirm title="确定删除该部门?" @confirm="handleDelete(record)">
                    <a-button type="link" size="small" danger>删除</a-button>
                  </a-popconfirm>
                </a-space>
              </template>
            </template>
            <template #emptyText>
              <a-empty description="暂无部门" />
            </template>
          </a-table>
        </a-card>
      </a-col>
    </a-row>
    </PageStatePanel>

    <a-modal
      v-model:open="modalVisible"
      :title="isEditing ? '编辑部门' : '新增部门'"
      :confirm-loading="modalLoading"
      @ok="handleModalOk"
      @cancel="handleModalCancel"
    >
      <a-form :model="formState" :rules="formRules" layout="vertical" ref="formRef">
        <a-form-item label="部门编码" name="deptCode">
          <a-input v-model:value="formState.deptCode" placeholder="请输入编码" :disabled="isEditing" />
        </a-form-item>
        <a-form-item label="名称" name="deptName">
          <a-input v-model:value="formState.deptName" placeholder="请输入名称" />
        </a-form-item>
        <a-form-item label="上级部门" name="parentId">
          <a-tree-select
            v-model:value="formState.parentId"
            :tree-data="deptTreeData"
            placeholder="请选择上级部门"
            allow-clear
            tree-default-expand-all
          />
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
import type { Department } from '@/types/data-center';
import PageHeader from '../components/PageHeader.vue';
import PageStatePanel from '@shared/components/PageStatePanel.vue';
import { resolvePageState } from '@shared/pageState';
import { del, get, post, put, patch } from '@/utils/request';

const router = useRouter();
const loading = ref(true);
const pageError = ref<unknown>();
const allDeptList = ref<Department[]>([]);
const deptList = ref<Department[]>([]);
const deptTreeData = ref<any[]>([]);
const selectedDeptKeys = ref<string[]>([]);
const selectedDeptName = ref('');
const pageState = computed(() => resolvePageState({
  pending: loading.value,
  authorized: Boolean(localStorage.getItem('accessToken')),
  error: pageError.value,
  itemCount: allDeptList.value.length,
  emptyTitle: '暂无部门',
  emptyDescription: '新增首个部门后即可建立组织层级和用户归属',
  emptyActionLabel: '新增部门',
}));

const columns = [
  { title: '部门编码', dataIndex: 'deptCode', key: 'deptCode' },
  { title: '部门名称', dataIndex: 'deptName', key: 'deptName' },
  { title: '上级部门', dataIndex: 'parentId', key: 'parentId' },
  { title: '状态', dataIndex: 'status', key: 'status' },
  { title: '操作', key: 'action' },
];

const modalVisible = ref(false);
const modalLoading = ref(false);
const isEditing = ref(false);
const formRef = ref();

const editingId = ref('');

interface FormState {
  deptCode: string;
  deptName: string;
  parentId: string | undefined;
}

const formState = reactive<FormState>({
  deptCode: '',
  deptName: '',
  parentId: undefined,
});

const formRules = {
  deptCode: [{ required: true, message: '请输入编码', trigger: 'blur' }],
  deptName: [{ required: true, message: '请输入名称', trigger: 'blur' }],
};

function buildTreeData(list: Department[]): any[] {
  const map = new Map<string, any>();
  const roots: any[] = [];
  list.forEach((item) => {
    map.set(item.id, { ...item, key: item.id, title: item.deptName, value: item.id, children: [] });
  });
  list.forEach((item) => {
    const node = map.get(item.id);
    if (item.parentId && map.has(item.parentId)) {
      map.get(item.parentId).children.push(node);
    } else {
      roots.push(node);
    }
  });
  return roots;
}

async function fetchData() {
  loading.value = true;
  pageError.value = undefined;
  try {
    const result = await get<{ list: Department[]; total: number }>('/api/admin/departments?pageNo=1&pageSize=100');
    allDeptList.value = result.list;
    deptTreeData.value = buildTreeData(result.list);
    applyDeptFilter();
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

function handleTreeSelect(selectedKeys: any[]) {
  selectedDeptKeys.value = selectedKeys.map(String);
  applyDeptFilter();
}

function applyDeptFilter() {
  const selectedId = selectedDeptKeys.value[0];
  if (!selectedId) {
    deptList.value = allDeptList.value;
    selectedDeptName.value = '';
    return;
  }

  const allowedIds = new Set<string>([selectedId]);
  let changed = true;
  while (changed) {
    changed = false;
    allDeptList.value.forEach((dept) => {
      if (dept.parentId && allowedIds.has(dept.parentId) && !allowedIds.has(dept.id)) {
        allowedIds.add(dept.id);
        changed = true;
      }
    });
  }

  selectedDeptName.value = allDeptList.value.find((dept) => dept.id === selectedId)?.deptName || '';
  deptList.value = allDeptList.value.filter((dept) => allowedIds.has(dept.id));
}

function isActiveStatus(status: string) {
  return String(status).toLowerCase() === 'active';
}

function showAddModal() {
  isEditing.value = false;
  editingId.value = '';
  formState.deptCode = '';
  formState.deptName = '';
  formState.parentId = undefined;
  modalVisible.value = true;
}

function handleEdit(record: Department) {
  isEditing.value = true;
  editingId.value = record.id;
  formState.deptCode = record.deptCode;
  formState.deptName = record.deptName;
  formState.parentId = record.parentId || undefined;
  modalVisible.value = true;
}

async function handleModalOk() {
  try {
    await formRef.value?.validate();
    modalLoading.value = true;
    if (isEditing.value) {
      await put(`/api/admin/departments/${editingId.value}`, formState);
      message.success('操作成功');
    } else {
      await post('/api/admin/departments', formState);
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

async function handleDelete(record: Department) {
  try {
    await del(`/api/admin/departments/${record.id}`);
    message.success('部门已删除');
    if (selectedDeptKeys.value.includes(record.id)) {
      selectedDeptKeys.value = [];
      selectedDeptName.value = '';
    }
    fetchData();
  } catch (error) {
    message.error('删除失败');
  }
}

async function handleToggleStatus(record: Department) {
  try {
    if (isActiveStatus(record.status)) {
      await patch(`/api/admin/departments/${record.id}/disable`);
      message.success('部门已停用');
    } else {
      await patch(`/api/admin/departments/${record.id}/enable`);
      message.success('部门已启用');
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
  justify-content: space-between;
  align-items: center;
  margin-bottom: 16px;
}

.selected-hint {
  color: var(--product-text-secondary);
}

.departments-view {
  color: var(--product-text-primary);
}
</style>
