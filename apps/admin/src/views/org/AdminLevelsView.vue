<template>
  <div class="admin-levels-view">
    <PageHeader title="管理员等级" description="管理用户的管理端访问级别" />

    <a-card :bordered="false" style="margin-bottom: 16px;">
      <a-alert
        type="info"
        show-icon
        message="V1阶段管理员等级为系统枚举常量，不可自定义"
        description="等级由系统统一维护，用于区分平台配置、内容构建和门户查看权限"
      />
    </a-card>

    <a-card :bordered="false">
      <PageStatePanel :state="pageState" @login="handleLogin">
      <a-table
        class="product-table"
        :data-source="levelList"
        :columns="columns"
        :pagination="false"
        row-key="code"
      >
        <template #bodyCell="{ column, record }">
          <template v-if="column.key === 'levelCode'">
            <a-tag color="blue">{{ record.levelCode }}</a-tag>
          </template>
          <template v-if="column.key === 'permissions'">
            <a-tag v-for="perm in record.permissions" :key="perm" color="green" style="margin: 2px;">
              {{ perm }}
            </a-tag>
          </template>
        </template>
        <template #emptyText>
          <a-empty description="暂无管理等级数据" />
        </template>
      </a-table>
      </PageStatePanel>
    </a-card>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { useRouter } from 'vue-router';
import PageHeader from '../components/PageHeader.vue';
import PageStatePanel from '@shared/components/PageStatePanel.vue';
import { resolvePageState } from '@shared/pageState';

const router = useRouter();

interface AdminLevel {
  code: string;
  name: string;
  levelCode: string;
  description: string;
  permissions: string[];
}

const columns = [
  { title: '等级编码', dataIndex: 'levelCode', key: 'levelCode', width: 120 },
  { title: '等级名称', dataIndex: 'name', key: 'name', width: 120 },
  { title: '权限说明', dataIndex: 'description', key: 'description', width: 280 },
  { title: '权限范围', dataIndex: 'permissions', key: 'permissions' },
];

const levelList: AdminLevel[] = [
  {
    code: 'super_admin',
    name: '超级管理员',
    levelCode: 'super_admin',
    description: '拥有系统全部权限，包括用户管理、权限配置、系统设置等',
    permissions: ['全部权限', '用户管理', '角色管理', '权限配置', '数据源管理', '看板管理', '发布管理', '审计日志'],
  },
  {
    code: 'admin',
    name: '管理员',
    levelCode: 'admin',
    description: '拥有管理权限，可进行数据源、数据集、看板等日常管理操作',
    permissions: ['数据源管理', '数据集管理', '看板管理', '发布管理', '用户查看'],
  },
  {
    code: 'builder',
    name: '构建者',
    levelCode: 'builder',
    description: '可搭建和编辑看板，管理自己的看板资源',
    permissions: ['看板搭建', '看板编辑', '数据集查看', '数据预览'],
  },
  {
    code: 'user',
    name: '普通用户',
    levelCode: 'user',
    description: '仅可查看已发布且授权访问的看板',
    permissions: ['看板查看', '数据导出（如有权限）'],
  },
];
const pageState = computed(() => resolvePageState({
  pending: false,
  authorized: Boolean(localStorage.getItem('accessToken')),
  itemCount: levelList.length,
  emptyTitle: '暂无管理员等级',
  emptyDescription: '请检查系统等级配置',
}));

function handleLogin() {
  void router.push({ name: 'login' });
}
</script>

<style scoped>
.admin-levels-view {
  color: var(--product-text-primary);
}
</style>
