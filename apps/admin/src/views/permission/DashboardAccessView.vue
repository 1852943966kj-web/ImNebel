<template>
  <div class="dashboard-access-view">
    <PageHeader title="看板访问权限" description="配置哪些角色、部门、用户可以访问指定看板" />

    <a-card :bordered="false">
      <div class="toolbar product-filter-bar">
        <a-select
          v-model:value="selectedDashboard"
          placeholder="搜索并选择看板"
          style="width: 400px"
          show-search
          option-filter-prop="label"
          :options="dashboardSelectOptions"
          @change="handleDashboardChange"
        />
        <a-button
          v-if="selectedDashboard"
          type="primary"
          @click="showAddRuleModal"
        >
          <template #icon><PlusOutlined /></template>
          新增规则
        </a-button>
      </div>

      <PageStatePanel
        :state="pageState"
        @action="showAddRuleModal"
        @retry="retryPage"
        @login="handleLogin"
      >
      <a-table
        class="product-table"
        :data-source="ruleList"
        :columns="columns"
        :loading="loading"
        :pagination="false"
        row-key="id"
      >
        <template #bodyCell="{ column, record }">
          <template v-if="column.key === 'subjectType'">
            <a-tag :color="record.subjectType === 'role' ? 'blue' : record.subjectType === 'dept' ? 'green' : 'orange'">
              {{ record.subjectType === 'role' ? '角色' : record.subjectType === 'dept' ? '部门' : '用户' }}
            </a-tag>
          </template>
          <template v-else-if="column.key === 'subjectName'">
            <div>{{ record.subject.displayName }}</div>
            <div class="secondary-label">{{ record.subject.secondaryLabel }}</div>
          </template>
          <template v-if="column.key === 'action'">
            <a-popconfirm title="确定删除该规则?" @confirm="handleDelete(record)">
              <a-button type="link" size="small" danger>删除</a-button>
            </a-popconfirm>
          </template>
        </template>
        <template #emptyText>
          <a-empty description="暂无访问规则" />
        </template>
      </a-table>
      </PageStatePanel>
    </a-card>

    <a-modal
      v-model:open="addRuleVisible"
      title="新增规则"
      :confirm-loading="addRuleLoading"
      @ok="handleAddRuleOk"
      @cancel="addRuleVisible = false"
    >
      <a-form layout="vertical">
        <a-form-item label="主体类型" name="subjectType">
          <a-radio-group v-model:value="newRule.subjectType" @change="handleSubjectTypeChange">
            <a-radio value="role">角色</a-radio>
            <a-radio value="dept">部门</a-radio>
            <a-radio value="user">用户</a-radio>
          </a-radio-group>
        </a-form-item>
        <a-form-item label="适用对象" name="subjectId">
          <a-select
            v-model:value="newRule.subjectId"
            :placeholder="newRule.subjectType === 'role' ? '请选择角色' : newRule.subjectType === 'dept' ? '请选择部门' : '请选择用户'"
            style="width: 100%"
            show-search
            option-filter-prop="label"
            :options="subjectOptions"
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
import { get } from '@/utils/request';
import { listDashboards } from '@/services/dashboardCenter';
import {
  createDashboardAccessRule,
  deleteDashboardAccessRule,
  listDashboardAccessRules,
  listRoles,
  type DashboardAccessRule,
} from '@/services/permission';
import type { DashboardSummary } from '@/types/dashboard-center';
import PageHeader from '../components/PageHeader.vue';
import PageStatePanel from '@shared/components/PageStatePanel.vue';
import { resolvePageState } from '@shared/pageState';

const router = useRouter();
const selectedDashboard = ref<string>(undefined as unknown as string);
const dashboardOptions = ref<DashboardSummary[]>([]);
const dashboardSelectOptions = computed(() => dashboardOptions.value.map((dashboard) => ({
  value: dashboard.dashboardId,
  label: dashboard.dashboardName,
})));
const loading = ref(false);
const optionsLoading = ref(true);
const pageError = ref<unknown>();
const ruleList = ref<DashboardAccessRule[]>([]);
const pageState = computed(() => {
  const selected = Boolean(selectedDashboard.value);
  return resolvePageState({
    pending: optionsLoading.value || (selected && loading.value),
    authorized: Boolean(localStorage.getItem('accessToken')),
    error: pageError.value,
    itemCount: selected ? ruleList.value.length : 0,
    emptyTitle: selected ? '暂无访问规则' : '请先选择看板',
    emptyDescription: selected ? '新增角色、部门或用户规则后即可开放看板访问' : '选择看板后可查看和配置访问对象',
    emptyActionLabel: selected ? '新增规则' : undefined,
  });
});

const roleOptions = ref<{ id: string; roleName: string }[]>([]);
const deptOptions = ref<{ id: string; deptName: string }[]>([]);
const userOptions = ref<{ id: string; username: string }[]>([]);
const subjectOptions = computed(() => {
  if (newRule.subjectType === 'role') {
    return roleOptions.value.map((role) => ({ value: role.id, label: role.roleName }));
  }
  if (newRule.subjectType === 'dept') {
    return deptOptions.value.map((department) => ({ value: department.id, label: department.deptName }));
  }
  return userOptions.value.map((user) => ({ value: user.id, label: user.username }));
});

const columns = [
  { title: '', dataIndex: 'subjectType', key: 'subjectType' },
  { title: '主体名称', dataIndex: 'subjectName', key: 'subjectName' },
  { title: '操作', key: 'action' },
];

const addRuleVisible = ref(false);
const addRuleLoading = ref(false);
const newRule = reactive({
  subjectType: 'role',
  subjectId: undefined as string | undefined,
});

async function fetchData() {
  optionsLoading.value = true;
  pageError.value = undefined;
  try {
    const [dashResult, rolesResult, deptsResult, usersResult] = await Promise.all([
      listDashboards(undefined, undefined, undefined, 1, 500),
      listRoles(1, 500),
      get<{ list?: { id: string; deptName: string }[] } | { id: string; deptName: string }[]>('/api/admin/departments?pageNo=1&pageSize=100'),
      get<{ list?: { id: string; username: string }[] } | { id: string; username: string }[]>('/api/admin/users?pageNo=1&pageSize=100'),
    ]);
    dashboardOptions.value = dashResult.list;
    roleOptions.value = rolesResult.list;
    deptOptions.value = Array.isArray(deptsResult) ? deptsResult : (deptsResult.list || []);
    userOptions.value = Array.isArray(usersResult) ? usersResult : (usersResult.list || []);
  } catch (error) {
    pageError.value = error;
    message.error(errorMessage(error, '加载看板、角色、部门或用户选项失败，请检查组织与账号接口'));
  } finally {
    optionsLoading.value = false;
  }
}

async function handleDashboardChange() {
  if (!selectedDashboard.value) return;
  loading.value = true;
  pageError.value = undefined;
  try {
    ruleList.value = await listDashboardAccessRules(selectedDashboard.value);
  } catch (error) {
    ruleList.value = [];
    pageError.value = error;
    message.error(errorMessage(error, '加载看板访问规则失败'));
  } finally {
    loading.value = false;
  }
}

function retryPage() {
  if (selectedDashboard.value) {
    void handleDashboardChange();
    return;
  }
  void fetchData();
}

function handleLogin() {
  void router.push({ name: 'login' });
}

function showAddRuleModal() {
  newRule.subjectType = 'role';
  newRule.subjectId = undefined;
  addRuleVisible.value = true;
}

function handleSubjectTypeChange() {
  newRule.subjectId = undefined;
}

async function handleAddRuleOk() {
  if (!newRule.subjectId) {
    message.warning('请选择适用对象');
    return;
  }
  addRuleLoading.value = true;
  try {
    await createDashboardAccessRule({
      dashboardId: selectedDashboard.value,
      subjectType: newRule.subjectType,
      subjectId: newRule.subjectId,
    });
    message.success('操作成功');
    addRuleVisible.value = false;
    handleDashboardChange();
  } catch (error) {
    message.error(errorMessage(error, '新增看板访问规则失败'));
  } finally {
    addRuleLoading.value = false;
  }
}

async function handleDelete(record: DashboardAccessRule) {
  try {
    await deleteDashboardAccessRule(record.id);
    message.success('规则已删除');
    handleDashboardChange();
  } catch (error) {
    message.error(errorMessage(error, '删除看板访问规则失败'));
  }
}

function errorMessage(error: unknown, fallback: string) {
  if (error instanceof Error && error.message) return error.message;
  return fallback;
}

onMounted(() => {
  fetchData();
});
</script>

<style scoped>
.toolbar {
  display: flex;
  justify-content: space-between;
  margin-bottom: 16px;
}

.secondary-label {
  color: var(--product-text-secondary);
  font-size: 12px;
}

.dashboard-access-view {
  color: var(--product-text-primary);
}
</style>
