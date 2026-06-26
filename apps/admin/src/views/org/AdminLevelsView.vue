<template>
  <div class="admin-levels-view">
    <PageHeader title="管理员等级" description="管理用户的管理端访问级别" />

    <a-card :bordered="false" style="margin-bottom: 16px;">
      <a-alert
        type="info"
        show-icon
        message="V1阶段管理员等级为系统枚举常量，不可自定义"
        description="暂无管理等级数据"
      />
    </a-card>

    <a-card :bordered="false">
      <a-table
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
    </a-card>
  </div>
</template>

<script setup lang="ts">
import PageHeader from '../components/PageHeader.vue';

interface AdminLevel {
  code: string;
  name: string;
  levelCode: string;
  description: string;
  permissions: string[];
}

const columns = [
  { title: '', dataIndex: 'levelCode', key: 'levelCode' },
  { title: '', dataIndex: 'name', key: 'name' },
  { title: '', dataIndex: 'description', key: 'description' },
  { title: '', dataIndex: 'permissions', key: 'permissions' },
];

const levelList: AdminLevel[] = [
  {
    code: 'super_admin',
    name: '未知字段',
    levelCode: 'super_admin',
    description: '拥有系统全部权限，包括用户管理、权限配置、系统设置等',
    permissions: ['全部权限', '用户管理', '角色管理', '权限配置', '数据源管理', '看板管理', '发布管理', '审计日志'],
  },
  {
    code: 'admin',
    name: '未知字段',
    levelCode: 'admin',
    description: '拥有管理权限，可进行数据源、数据集、看板等日常管理操作',
    permissions: ['数据源管理', '数据集管理', '看板管理', '发布管理', '用户查看'],
  },
  {
    code: 'builder',
    name: '未知字段',
    levelCode: 'builder',
    description: '可搭建和编辑看板，管理自己的看板资源',
    permissions: ['看板搭建', '看板编辑', '数据集查看', '数据预览'],
  },
  {
    code: 'user',
    name: '未知字段',
    levelCode: 'user',
    description: '仅可查看已发布且授权访问的看板',
    permissions: ['看板查看', '数据导出（如有权限）'],
  },
];
</script>
