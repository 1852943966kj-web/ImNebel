<template>
  <a-layout :class="['app-layout', { 'app-layout--workspace': isWorkspaceRoute }]" v-if="!isLoginPage">
    <!-- 左侧导航栏 -->
    <a-layout-sider
      v-model:collapsed="collapsed"
      :trigger="null"
      collapsible
      theme="light"
      :width="240"
      class="app-sider"
    >
      <div class="sider-logo">
        <span v-if="!collapsed" class="sider-logo-text">三青漆BI</span>
        <span v-else class="sider-logo-text sider-logo-text--collapsed">BI</span>
      </div>
      <a-menu
        v-model:selectedKeys="selectedKeys"
        v-model:openKeys="openKeys"
        mode="inline"
        theme="light"
        :inline-collapsed="collapsed"
        @click="handleMenuClick"
      >
        <!-- 工作台 -->
        <a-menu-item key="Workspace">
          <DashboardOutlined />
          <span>工作台</span>
        </a-menu-item>

        <!-- 数据中心 -->
        <a-menu-item key="DataCenterHub">
          <DatabaseOutlined />
          <span>数据中心</span>
        </a-menu-item>

        <!-- 分析中心 -->
        <a-sub-menu key="分析中心">
          <template #title>
            <ExperimentOutlined />
            <span>分析中心</span>
          </template>
          <a-menu-item key="AnalysisTables">分析表管理</a-menu-item>
        </a-sub-menu>

        <!-- 看板中心 -->
        <a-sub-menu key="看板中心">
          <template #title>
            <BarChartOutlined />
            <span>看板中心</span>
          </template>
          <a-menu-item key="Dashboards">看板列表</a-menu-item>
        </a-sub-menu>

        <!-- 发布中心 -->
        <a-sub-menu key="发布中心">
          <template #title>
            <SendOutlined />
            <span>发布中心</span>
          </template>
          <a-menu-item key="PublishDashboards">看板发布</a-menu-item>
        </a-sub-menu>

        <!-- 组织与账号 -->
        <a-sub-menu key="组织与账号">
          <template #title>
            <ApartmentOutlined />
            <span>组织与账号</span>
          </template>
          <a-menu-item key="Departments">部门管理</a-menu-item>
          <a-menu-item key="OrgUsers">用户管理</a-menu-item>
          <a-menu-item key="Roles">角色管理</a-menu-item>
          <a-menu-item key="UserOwnerRelations">用户归属关系</a-menu-item>
          <a-menu-item key="AdminLevels">管理员等级</a-menu-item>
        </a-sub-menu>

        <!-- 权限中心 -->
        <a-sub-menu key="权限中心">
          <template #title>
            <SafetyOutlined />
            <span>权限中心</span>
          </template>
          <a-menu-item key="PermissionFunctions">功能权限</a-menu-item>
          <a-menu-item key="DashboardAccess">看板访问权限</a-menu-item>
          <a-menu-item key="DataRules">行级数据权限</a-menu-item>
          <a-menu-item key="FieldRules">字段级权限</a-menu-item>
          <a-menu-item key="PermissionPreview">权限预览</a-menu-item>
        </a-sub-menu>

        <!-- 审计日志 -->
        <a-sub-menu key="审计日志">
          <template #title>
            <AuditOutlined />
            <span>审计日志</span>
          </template>
          <a-menu-item key="AuditOperations">操作日志</a-menu-item>
          <a-menu-item key="AuditOverview">审计总览</a-menu-item>
        </a-sub-menu>
      </a-menu>
    </a-layout-sider>

    <!-- 右侧内容区域 -->
    <a-layout>
      <!-- 顶部导航栏 -->
      <a-layout-header class="app-header">
        <div class="header-left">
          <MenuUnfoldOutlined
            v-if="collapsed"
            class="trigger"
            @click="collapsed = !collapsed"
          />
          <MenuFoldOutlined
            v-else
            class="trigger"
            @click="collapsed = !collapsed"
          />
          <span class="header-title">{{ currentTitle }}</span>
        </div>
        <div class="header-right">
          <span class="header-user">
            <UserOutlined />
            {{ authStore.currentUser?.username || '用户' }}
          </span>
          <a-button type="text" class="header-logout-btn" @click="handleLogout">
            <template #icon><LogoutOutlined /></template>
          </a-button>
        </div>
      </a-layout-header>

      <!-- 内容主体 -->
      <a-layout-content :class="['app-content', { 'app-content--workspace': isWorkspaceRoute }]">
        <router-view />
      </a-layout-content>
    </a-layout>
  </a-layout>

  <!-- 登录页：不显示侧边栏和头部 -->
  <router-view v-else />
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useRouter, useRoute } from 'vue-router';
import { Modal } from 'ant-design-vue';
import {
  DashboardOutlined,
  DatabaseOutlined,
  BarChartOutlined,
  SendOutlined,
  ApartmentOutlined,
  SafetyOutlined,
  AuditOutlined,
  ExperimentOutlined,
  MenuUnfoldOutlined,
  MenuFoldOutlined,
  UserOutlined,
  LogoutOutlined,
} from '@ant-design/icons-vue';
import { useAuthStore } from './stores/auth';

const router = useRouter();
const route = useRoute();
const authStore = useAuthStore();

const collapsed = ref(false);
const selectedKeys = ref<string[]>([]);
const openKeys = ref<string[]>([]);

// 判断是否为登录页
const isLoginPage = computed(() => route.path === '/login');
const isWorkspaceRoute = computed(
  () =>
    route.name === 'DashboardEditor' ||
    route.name === 'DashboardPreview' ||
    route.name === 'AnalysisTableEditor',
);

// 当前页面标题
const currentTitle = computed(() => (route.meta?.title as string) || '');

// 路由名称到所属分组映射
const routeGroupMap: Record<string, string> = {
  Workspace: '',
  DataCenterHub: '数据中心',
  AnalysisTables: '分析中心',
  AnalysisTableEditor: '分析中心',
  Dashboards: '看板中心',
  DashboardEditor: '看板中心',
  PublishDashboards: '发布中心',
  PublishDashboardDetail: '发布中心',
  Departments: '组织与账号',
  OrgUsers: '组织与账号',
  Roles: '组织与账号',
  UserOwnerRelations: '组织与账号',
  AdminLevels: '组织与账号',
  PermissionFunctions: '权限中心',
  DashboardAccess: '权限中心',
  DataRules: '权限中心',
  FieldRules: '权限中心',
  PermissionPreview: '权限中心',
  AuditOperations: '审计日志',
  AuditOverview: '审计日志',
};

// 监听路由变化，自动选中菜单项和展开分组
watch(
  () => route.name,
  (name) => {
    if (name && typeof name === 'string') {
      selectedKeys.value = [name];
      const group = routeGroupMap[name];
      if (group) {
        openKeys.value = [group];
      }
    }
  },
  { immediate: true },
);

function handleMenuClick({ key }: { key: string }) {
  const routeMap: Record<string, string> = {
    Workspace: '/workspace',
    DataCenterHub: '/data-center',
    AnalysisTables: '/analysis/tables',
    Dashboards: '/dashboard-center/dashboards',
    PublishDashboards: '/publish-center/dashboards',
    Departments: '/org/departments',
    OrgUsers: '/org/users',
    Roles: '/org/roles',
    UserOwnerRelations: '/org/user-owner-relations',
    AdminLevels: '/org/admin-levels',
    PermissionFunctions: '/permission/functions',
    DashboardAccess: '/permission/dashboard-access',
    DataRules: '/permission/data-rules',
    FieldRules: '/permission/field-rules',
    PermissionPreview: '/permission/preview',
    AuditOperations: '/audit/operations',
    AuditOverview: '/audit/overview',
  };

  const path = routeMap[key];
  if (path) {
    router.push(path);
  }
}

function handleLogout() {
  Modal.confirm({
    title: '提示',
    content: '确定要退出登录吗？',
    okText: '确定',
    cancelText: '取消',
    onOk() {
      authStore.logout();
      router.push('/login');
    },
  });
}
</script>

<style scoped>
.app-layout {
  min-height: 100vh;
}

.app-sider {
  position: fixed;
  left: 0;
  top: 0;
  bottom: 0;
  z-index: 100;
  overflow-y: auto;
  overflow-x: hidden;
  background: var(--color-bg-sidebar) !important;
}

.app-sider :deep(.ant-layout-sider-children) {
  background: var(--color-bg-sidebar);
}

/* 选中菜单项：左侧靛蓝色竖条标记 */
.app-sider :deep(.ant-menu-item-selected) {
  background: #eef0ff !important;
  color: var(--color-primary) !important;
  font-weight: 500;
}

.app-sider :deep(.ant-menu-item:not(.ant-menu-item-selected)) {
  color: var(--color-text-secondary);
}

.app-sider :deep(.ant-menu-submenu-title) {
  color: var(--color-text-secondary);
}

.sider-logo {
  height: 52px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-bottom: 1px solid var(--color-border);
}

.sider-logo-text {
  font-size: 20px;
  font-weight: 700;
  color: var(--color-text);
  white-space: nowrap;
  letter-spacing: 1px;
}

.sider-logo-text--collapsed {
  font-size: 16px;
}

/* === 顶部操作栏 === */
.app-header {
  position: sticky;
  top: 0;
  z-index: 99;
  display: flex;
  align-items: center;
  justify-content: space-between;
  height: 52px;
  padding: 0 20px;
  background: #fff;
  border-bottom: 1px solid var(--color-border);
}

.header-left {
  display: flex;
  align-items: center;
  gap: 12px;
}

.trigger {
  font-size: 17px;
  cursor: pointer;
  color: var(--color-text-secondary);
  transition: color 0.15s;
}

.trigger:hover {
  color: var(--color-primary);
}

.header-title {
  font-size: 15px;
  font-weight: 500;
  color: var(--color-text);
}

.header-right {
  display: flex;
  align-items: center;
  gap: 12px;
}

.header-user {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--color-text-secondary);
  font-size: 13px;
}

.header-logout-btn {
  color: var(--color-text-secondary);
  font-size: 13px;
}

.header-logout-btn:hover {
  color: var(--color-primary);
}

/* === 内容区 === */
.app-content {
  margin: 20px;
  min-height: calc(100vh - 52px - 40px);
}

.app-content--workspace {
  margin: 0;
  height: calc(100dvh - 52px);
  min-height: 0;
  overflow: hidden;
}

@media (max-width: 900px) {
  .app-layout--workspace .app-sider {
    display: none;
  }

  .app-layout--workspace > .ant-layout {
    margin-left: 0 !important;
  }

  .app-layout--workspace .app-header {
    padding: 0 12px;
  }
}
</style>
