<template>
  <div class="dashboard-access-view">
    <PageHeader title="看板访问权限" description="配置哪些角色、部门、用户可以访问指定看板" />

    <a-card :bordered="false">
      <div class="toolbar">
        <a-select
          v-model:value="selectedDashboard"
          placeholder="搜索并选择看板"
          style="width: 400px"
          show-search
          :filter-option="(input: string, option: any) => option.children.toLowerCase().includes(input.toLowerCase())"
          @change="handleDashboardChange"
        >
          <a-select-option v-for="db in dashboardOptions" :key="db.dashboardId" :value="db.dashboardId">
            {{ db.dashboardName }}
          </a-select-option>
        </a-select>
        <a-button
          v-if="selectedDashboard"
          type="primary"
          @click="showAddRuleModal"
        >
          <template #icon><PlusOutlined /></template>
          新增规则
        </a-button>
      </div>

      <a-empty v-if="!selectedDashboard" description="请先选择看板" />

      <a-table
        v-else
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
    </a-card>

    <a-modal
      v-model:visible="addRuleVisible"
      title="新增规则"
      :confirm-loading="addRuleLoading"
      @ok="handleAddRuleOk"
      @cancel="addRuleVisible = false"
    >
      <a-form layout="vertical">
        <a-form-item label="主体类型" name="subjectType">
          <a-radio-group v-model:value="newRule.subjectType">
            <a-radio value="role">角色</a-radio>
            <a-radio value="dept">部门</a-radio>
            <a-radio value="user">用户</a-radio>
          </a-radio-group>
        </a-form-item>
        <a-form-item label="主体ID" name="subjectId">
          <a-select
            v-model:value="newRule.subjectId"
            :placeholder="newRule.subjectType === 'role' ? '请选择角色' : newRule.subjectType === 'dept' ? '请选择部门' : '请选择用户'"
            style="width: 100%"
          >
            <template v-if="newRule.subjectType === 'role'">
              <a-select-option v-for="r in roleOptions" :key="r.id" :value="r.id">{{ r.roleName }}</a-select-option>
            </template>
            <template v-if="newRule.subjectType === 'dept'">
              <a-select-option v-for="d in deptOptions" :key="d.id" :value="d.id">{{ d.deptName }}</a-select-option>
            </template>
            <template v-if="newRule.subjectType === 'user'">
              <a-select-option v-for="u in userOptions" :key="u.id" :value="u.id">{{ u.username }}</a-select-option>
            </template>
          </a-select>
        </a-form-item>
      </a-form>
    </a-modal>
  </div>
</template>

<script setup lang="ts">
import { ref, reactive, onMounted } from 'vue';
import { PlusOutlined } from '@ant-design/icons-vue';
import { message } from 'ant-design-vue';
import { get, post, del } from '@/utils/request';
import { listDashboards } from '@/services/dashboardCenter';
import { listRoles } from '@/services/permission';
import type { DashboardSummary } from '@/types/dashboard-center';
import PageHeader from '../components/PageHeader.vue';

interface AccessRule {
  id: string;
  subjectType: string;
  subjectName: string;
}

const selectedDashboard = ref<string>(undefined as unknown as string);
const dashboardOptions = ref<DashboardSummary[]>([]);
const loading = ref(false);
const ruleList = ref<AccessRule[]>([]);

const roleOptions = ref<{ id: string; roleName: string }[]>([]);
const deptOptions = ref<{ id: string; deptName: string }[]>([]);
const userOptions = ref<{ id: string; username: string }[]>([]);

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
    message.error(errorMessage(error, '加载看板、角色、部门或用户选项失败，请检查组织与账号接口'));
  }
}

async function handleDashboardChange() {
  if (!selectedDashboard.value) return;
  loading.value = true;
  try {
    ruleList.value = await get<AccessRule[]>(`/api/admin/dashboards/${selectedDashboard.value}/access-rules`);
  } catch (error) {
    ruleList.value = [];
    message.error(errorMessage(error, '加载看板访问规则失败'));
  } finally {
    loading.value = false;
  }
}

function showAddRuleModal() {
  newRule.subjectType = 'role';
  newRule.subjectId = undefined;
  addRuleVisible.value = true;
}

async function handleAddRuleOk() {
  if (!newRule.subjectId) {
    message.warning('请注意');
    return;
  }
  addRuleLoading.value = true;
  try {
    await post(`/api/admin/dashboards/${selectedDashboard.value}/access-rules`, {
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

async function handleDelete(record: AccessRule) {
  try {
    await del(`/api/admin/dashboard-access-rules/${record.id}`);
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
</style>
