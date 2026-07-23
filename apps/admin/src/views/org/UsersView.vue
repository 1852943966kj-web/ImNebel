<template>
  <div class="users-view">
    <PageHeader title="用户管理" description="管理平台所有用户账号" />

    <a-card :bordered="false">
      <div class="filter-bar product-filter-bar">
        <a-form layout="inline">
          <a-form-item>
            <a-input v-model:value="filters.keyword" placeholder="搜索用户名/手机/邮箱" style="width: 200px" />
          </a-form-item>
          <a-form-item>
            <a-select v-model:value="filters.deptId" placeholder="部门" style="width: 150px" allow-clear>
              <a-select-option v-for="dept in deptOptions" :key="dept.id" :value="dept.id">
                {{ dept.deptName }}
              </a-select-option>
            </a-select>
          </a-form-item>
          <a-form-item>
            <a-select v-model:value="filters.status" placeholder="选择状态" style="width: 120px" allow-clear>
              <a-select-option value="active">正常</a-select-option>
              <a-select-option value="inactive">停用</a-select-option>
            </a-select>
          </a-form-item>
          <a-form-item>
            <a-button type="primary" @click="handleSearch">查询</a-button>
            <a-button @click="handleReset">重置</a-button>
          </a-form-item>
        </a-form>
        <a-space>
          <a-button :loading="initializingAccounts" @click="handleEnsureInternalAccounts">
            初始化部门与测试账号
          </a-button>
          <a-button type="primary" @click="showAddModal">
            <template #icon><PlusOutlined /></template>
            新增用户
          </a-button>
        </a-space>
      </div>

      <PageStatePanel
        :state="pageState"
        @action="handleEmptyAction"
        @retry="fetchData"
        @login="handleLogin"
      >
      <a-table
        class="product-table"
        :data-source="userList"
        :columns="columns"
        :pagination="pagination"
        row-key="id"
        @change="handleTableChange"
      >
        <template #bodyCell="{ column, record }">
          <template v-if="column.key === 'status'">
            <a-tag :color="isActiveStatus(record.status) ? 'green' : 'red'">
              {{ isActiveStatus(record.status) ? '正常' : '停用' }}
            </a-tag>
          </template>
          <template v-if="column.key === 'password'">
            <code>{{ record.testPassword || record.initialPassword || '-' }}</code>
          </template>
          <template v-if="column.key === 'adminLevel'">
            <a-tag>{{ record.adminLevel }}</a-tag>
          </template>
          <template v-if="column.key === 'testAccount'">
            <a-tag v-if="record.isInternalTestAccount" color="blue">测试账号</a-tag>
            <span v-else class="muted">-</span>
          </template>
          <template v-if="column.key === 'action'">
            <a-space>
              <a-button type="link" size="small" @click="handleEdit(record)">编辑</a-button>
              <a-popconfirm
                :title="isActiveStatus(record.status) ? '确定停用该用户' : '确定启用该用户'"
                @confirm="handleToggleStatus(record)"
              >
                <a-button type="link" size="small">{{ isActiveStatus(record.status) ? '停用' : '启用' }}</a-button>
              </a-popconfirm>
              <a-popconfirm title="确定删除该用户？删除后将无法登录。" @confirm="handleDelete(record)">
                <a-button type="link" size="small" danger>删除</a-button>
              </a-popconfirm>
            </a-space>
          </template>
        </template>
        <template #emptyText>
          <a-empty description="暂无用户" />
        </template>
      </a-table>
      </PageStatePanel>
    </a-card>

    <a-modal
      v-model:open="modalVisible"
      :title="isEditing ? '编辑用户' : '新增用户'"
      :confirm-loading="modalLoading"
      @ok="handleModalOk"
      @cancel="handleModalCancel"
    >
      <a-form :model="formState" :rules="formRules" layout="vertical" ref="formRef">
        <a-form-item label="用户编码" name="userCode" v-if="!isEditing">
          <a-input v-model:value="formState.userCode" placeholder="请输入编码" />
        </a-form-item>
        <a-form-item label="用户名" name="username">
          <a-input v-model:value="formState.username" placeholder="请输入用户名" />
        </a-form-item>
        <a-form-item label="手机号" name="mobile">
          <a-input v-model:value="formState.mobile" placeholder="请输入手机号" />
        </a-form-item>
        <a-form-item label="邮箱" name="email">
          <a-input v-model:value="formState.email" placeholder="请输入邮箱" />
        </a-form-item>
        <a-form-item label="初始密码" name="password" v-if="!isEditing">
          <a-input-password v-model:value="formState.password" placeholder="留空则使用 用户编码 + 123" />
        </a-form-item>
        <a-form-item label="部门">
          <a-tree-select
            v-model:value="formState.deptId"
            :tree-data="deptTreeData"
            placeholder="请选择部门"
            allow-clear
          />
        </a-form-item>
        <a-form-item label="管理员等级">
          <a-select v-model:value="formState.adminLevel" placeholder="请选择等级">
            <a-select-option value="super_admin">超级管理员</a-select-option>
            <a-select-option value="admin">管理员</a-select-option>
            <a-select-option value="builder">构建者</a-select-option>
            <a-select-option value="user">普通用户</a-select-option>
          </a-select>
        </a-form-item>
      </a-form>
    </a-modal>

    <a-modal
      v-model:open="testAccountModalVisible"
      title="内置部门与测试账号"
      width="720px"
      :footer="null"
    >
      <a-alert
        type="info"
        show-icon
        message="以下账号用于开发/演示环境验证不同部门的数据权限。账号和初始密码已在表格中明文展示，请仅在受控环境使用。"
        style="margin-bottom: 12px"
      />
      <a-table
        class="product-table"
        :data-source="testAccounts"
        :columns="testAccountColumns"
        :pagination="false"
        row-key="userCode"
        size="small"
      >
        <template #bodyCell="{ column, record }">
          <template v-if="column.key === 'password'">
            <code>{{ record.password || '-' }}</code>
          </template>
        </template>
      </a-table>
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

interface UserItem {
  id: string;
  userCode: string;
  username: string;
  mobile: string;
  email: string;
  deptId?: string;
  deptName: string;
  adminLevel: string;
  status: string;
  isInternalTestAccount?: boolean;
  createdAt: string;
  initialPassword?: string | null;
  testPassword?: string | null;
}

interface TestAccountItem {
  deptCode: string;
  deptName: string;
  userCode: string;
  username: string;
  roleCode?: string | null;
  password?: string | null;
}

const router = useRouter();
const loading = ref(true);
const pageError = ref<unknown>();
const appliedFilterActive = ref(false);
const userList = ref<UserItem[]>([]);
const deptOptions = ref<Department[]>([]);
const deptTreeData = ref<any[]>([]);
const initializingAccounts = ref(false);
const testAccountModalVisible = ref(false);
const testAccounts = ref<TestAccountItem[]>([]);

const filters = reactive({
  keyword: '',
  deptId: undefined as string | undefined,
  status: undefined as string | undefined,
});

const columns = [
  { title: '登录账号', dataIndex: 'userCode', key: 'userCode' },
  { title: '用户名', dataIndex: 'username', key: 'username' },
  { title: '手机号', dataIndex: 'mobile', key: 'mobile' },
  { title: '邮箱', dataIndex: 'email', key: 'email' },
  { title: '部门名称', dataIndex: 'deptName', key: 'deptName' },
  { title: '管理员级别', dataIndex: 'adminLevel', key: 'adminLevel' },
  { title: '密码', key: 'password', width: 140 },
  { title: '测试标识', key: 'testAccount', width: 90 },
  { title: '状态', dataIndex: 'status', key: 'status' },
  { title: '创建时间', dataIndex: 'createdAt', key: 'createdAt' },
  { title: '操作', key: 'action' },
];

const testAccountColumns = [
  { title: '部门', dataIndex: 'deptName', key: 'deptName' },
  { title: '账号', dataIndex: 'userCode', key: 'userCode' },
  { title: '用户名', dataIndex: 'username', key: 'username' },
  { title: '密码', dataIndex: 'password', key: 'password' },
  { title: '角色', dataIndex: 'roleCode', key: 'roleCode' },
];

const pagination = reactive({
  current: 1,
  pageSize: 20,
  total: 0,
  showSizeChanger: true,
  showTotal: (total: number) => '共 ' + total + ' 条',
});
const pageState = computed(() => resolvePageState({
  pending: loading.value,
  authorized: Boolean(localStorage.getItem('accessToken')),
  error: pageError.value,
  itemCount: pagination.total,
  hasActiveQuery: appliedFilterActive.value,
  emptyTitle: appliedFilterActive.value ? '未找到匹配用户' : '暂无用户',
  emptyDescription: appliedFilterActive.value ? '请调整筛选条件后重试' : '新增用户后即可配置部门、等级和角色',
  emptyActionLabel: appliedFilterActive.value ? '清除筛选' : '新增用户',
}));

const modalVisible = ref(false);
const modalLoading = ref(false);
const isEditing = ref(false);
const formRef = ref();

const editingId = ref('');

function buildDeptTree(list: Department[]): any[] {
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

interface FormState {
  userCode: string;
  username: string;
  mobile: string;
  email: string;
  password: string;
  deptId: string | undefined;
  adminLevel: string;
}

const formState = reactive<FormState>({
  userCode: '',
  username: '',
  mobile: '',
  email: '',
  password: '',
  deptId: undefined,
  adminLevel: undefined as unknown as string,
});

const formRules = {
  userCode: [{ required: true, message: '请输入编码', trigger: 'blur' }],
  username: [{ required: true, message: '请输入用户名', trigger: 'blur' }],
};

async function fetchData() {
  loading.value = true;
  pageError.value = undefined;
  appliedFilterActive.value = Boolean(filters.keyword.trim() || filters.deptId || filters.status);
  try {
    const params = new URLSearchParams();
    params.set('pageNo', String(pagination.current));
    params.set('pageSize', String(pagination.pageSize));
    if (filters.keyword) params.set('keyword', filters.keyword);
    if (filters.deptId) params.set('deptId', filters.deptId);
    if (filters.status) params.set('status', filters.status);

    const result = await get<{ list: UserItem[]; total: number }>("/api/admin/users?" + params.toString());
    userList.value = result.list;
    pagination.total = result.total;

    // Load department tree
    try {
      const deptResult = await get<{ list: Department[]; total: number }>('/api/admin/departments?pageNo=1&pageSize=100');
      deptOptions.value = deptResult.list;
      deptTreeData.value = buildDeptTree(deptResult.list);
    } catch {
      // silently fail
    }
  } catch (error) {
    pageError.value = error;
    message.error('操作失败');
  } finally {
    loading.value = false;
  }
}

function handleEmptyAction() {
  if (appliedFilterActive.value) {
    handleReset();
    return;
  }
  showAddModal();
}

function handleLogin() {
  void router.push({ name: 'login' });
}

async function handleEnsureInternalAccounts() {
  initializingAccounts.value = true;
  try {
    const result = await post<{
      testAccounts: TestAccountItem[];
    }>('/api/admin/org/internal-bi-accounts/ensure', {});
    testAccounts.value = result.testAccounts || [];
    testAccountModalVisible.value = true;
    message.success('部门与测试账号已补齐');
    await fetchData();
  } catch (error) {
    message.error('初始化部门与测试账号失败');
  } finally {
    initializingAccounts.value = false;
  }
}

function handleSearch() {
  pagination.current = 1;
  fetchData();
}

function handleReset() {
  filters.keyword = '';
  filters.deptId = undefined;
  filters.status = undefined;
  handleSearch();
}

function handleTableChange(pag: { current: number; pageSize: number }) {
  pagination.current = pag.current;
  pagination.pageSize = pag.pageSize;
  fetchData();
}

function showAddModal() {
  isEditing.value = false;
  editingId.value = '';
  formState.userCode = '';
  formState.username = '';
  formState.mobile = '';
  formState.email = '';
  formState.password = '';
  formState.deptId = undefined;
  formState.adminLevel = undefined as unknown as string;
  modalVisible.value = true;
}

function handleEdit(record: UserItem) {
  isEditing.value = true;
  editingId.value = record.id;
  formState.userCode = record.userCode;
  formState.username = record.username;
  formState.mobile = record.mobile;
  formState.email = record.email;
  formState.password = '';
  formState.deptId = record.deptId;
  formState.adminLevel = record.adminLevel;
  modalVisible.value = true;
}

function isActiveStatus(status: string) {
  return String(status).toLowerCase() === 'active';
}

async function handleModalOk() {
  try {
    await formRef.value?.validate();
    modalLoading.value = true;
    if (isEditing.value) {
      await put('/api/admin/users/' + editingId.value, formState);
      message.success('操作成功');
    } else {
      await post('/api/admin/users', formState);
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

async function handleToggleStatus(record: UserItem) {
  try {
    if (isActiveStatus(record.status)) {
      await patch('/api/admin/users/' + record.id + '/disable');
      message.success('已停用');
    } else {
      await patch('/api/admin/users/' + record.id + '/enable');
      message.success('已启用');
    }
    fetchData();
  } catch (error) {
    message.error('操作失败');
  }
}

async function handleDelete(record: UserItem) {
  try {
    await del('/api/admin/users/' + record.id);
    message.success('用户已删除');
    fetchData();
  } catch (error) {
    message.error('删除失败');
  }
}

onMounted(() => {
  fetchData();
});
</script>

<style scoped>
.filter-bar {
  display: flex;
  justify-content: space-between;
  margin-bottom: 16px;
  flex-wrap: wrap;
  gap: 8px;
}

.muted {
  color: var(--product-text-muted);
}

.users-view {
  color: var(--product-text-primary);
}
</style>
