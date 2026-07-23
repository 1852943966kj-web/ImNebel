import { createRouter, createWebHistory, RouteRecordRaw } from "vue-router";
import { message } from "ant-design-vue";
import { sanitizeReturnPath } from "@shared/authReturnPath";
import { apiErrorStatus } from "@shared/apiError";
import {
  createAuthStorageSynchronizer,
  createExternalSessionCompletion,
} from "@shared/authStorageSync";
import {
  configureSessionRecovery,
  resetSessionRecovery,
} from "../composables/useSessionRecovery";
import { useAuthStore } from "../stores/auth";

declare module "vue-router" {
  interface RouteMeta {
    requiresAuth?: boolean;
    title?: string;
    requiredPermissionCodes?: string[];
    productArea?: "analysis" | "admin";
    focusMode?: boolean;
    navKey?: string;
  }
}

const routes: RouteRecordRaw[] = [
  {
    path: "/",
    redirect: "/workspace",
  },
  {
    path: "/login",
    name: "Login",
    component: () => import("../views/LoginView.vue"),
    meta: { requiresAuth: false, title: "登录", productArea: "analysis" },
  },
  {
    path: "/workspace",
    name: "Workspace",
    component: () => import("../views/WorkspaceView.vue"),
    meta: { requiresAuth: true, title: "工作台", productArea: "analysis" },
  },
  // 数据中心
  {
    path: "/data-center",
    name: "DataCenterHub",
    component: () => import("../views/data-center/DataCenterHubView.vue"),
    meta: { requiresAuth: true, title: "数据中心", productArea: "analysis" },
  },
  {
    path: "/data-center/datasets/:id",
    name: "DatasetDetail",
    component: () => import("../views/data-center/DatasetDetailView.vue"),
    meta: {
      requiresAuth: true,
      title: "数据集详情",
      productArea: "analysis",
      navKey: "DataCenterHub",
    },
  },
  {
    path: "/semantic-models",
    name: "SemanticModels",
    component: () => import("../views/semantic-model/SemanticModelsView.vue"),
    meta: { requiresAuth: true, title: "语义模型", productArea: "analysis" },
  },
  {
    path: "/semantic-models/:modelId/workbench",
    name: "SemanticModelWorkbench",
    component: () =>
      import("../views/semantic-model/SemanticModelWorkbenchView.vue"),
    meta: {
      requiresAuth: true,
      title: "语义模型工作台",
      productArea: "analysis",
      navKey: "SemanticModels",
    },
  },

  // 看板中心
  {
    path: "/dashboard-center/dashboards",
    name: "Dashboards",
    component: () => import("../views/dashboard-center/DashboardsView.vue"),
    meta: { requiresAuth: true, title: "看板", productArea: "analysis" },
  },
  {
    path: "/dashboard-center/dashboards/:id/editor",
    name: "DashboardEditor",
    component: () =>
      import("../views/dashboard-center/DashboardEditorView.vue"),
    meta: {
      requiresAuth: true,
      title: "看板编辑",
      productArea: "analysis",
      focusMode: true,
      navKey: "Dashboards",
    },
  },
  {
    path: "/dashboard-center/dashboards/:id/preview",
    name: "DashboardPreview",
    component: () =>
      import("../views/dashboard-center/DashboardPreviewView.vue"),
    meta: {
      requiresAuth: true,
      title: "看板预览",
      productArea: "analysis",
      focusMode: true,
      navKey: "Dashboards",
    },
  },
  // 分析中心
  {
    path: "/analysis/tables",
    name: "AnalysisTables",
    component: () => import("../views/analysis/AnalysisTablesView.vue"),
    meta: { requiresAuth: true, title: "分析表", productArea: "analysis" },
  },
  {
    path: "/analysis/tables/:id/editor",
    name: "AnalysisTableEditor",
    component: () => import("../views/analysis/AnalysisTableEditorView.vue"),
    meta: {
      requiresAuth: true,
      title: "分析表编辑器",
      productArea: "analysis",
      focusMode: true,
      navKey: "AnalysisTables",
    },
  },
  // 发布中心
  {
    path: "/publish-center/dashboards",
    name: "PublishDashboards",
    component: () =>
      import("../views/publish-center/PublishDashboardsView.vue"),
    meta: { requiresAuth: true, title: "看板发布", productArea: "analysis" },
  },
  {
    path: "/publish-center/dashboards/:id",
    name: "PublishDashboardDetail",
    component: () =>
      import("../views/publish-center/PublishDashboardDetailView.vue"),
    meta: {
      requiresAuth: true,
      title: "发布详情",
      productArea: "analysis",
      navKey: "PublishDashboards",
    },
  },
  // 组织与账号
  {
    path: "/org/departments",
    name: "Departments",
    component: () => import("../views/org/DepartmentsView.vue"),
    meta: { requiresAuth: true, title: "部门管理", productArea: "admin" },
  },
  {
    path: "/org/users",
    name: "OrgUsers",
    component: () => import("../views/org/UsersView.vue"),
    meta: { requiresAuth: true, title: "用户管理", productArea: "admin" },
  },
  {
    path: "/org/roles",
    name: "Roles",
    component: () => import("../views/org/RolesView.vue"),
    meta: { requiresAuth: true, title: "角色管理", productArea: "admin" },
  },
  {
    path: "/org/user-owner-relations",
    name: "UserOwnerRelations",
    component: () => import("../views/org/UserOwnerRelationsView.vue"),
    meta: { requiresAuth: true, title: "用户归属关系", productArea: "admin" },
  },
  {
    path: "/org/admin-levels",
    name: "AdminLevels",
    component: () => import("../views/org/AdminLevelsView.vue"),
    meta: { requiresAuth: true, title: "管理员等级", productArea: "admin" },
  },
  // 权限中心
  {
    path: "/permission/functions",
    name: "PermissionFunctions",
    component: () => import("../views/permission/PermissionFunctionsView.vue"),
    meta: { requiresAuth: true, title: "功能权限", productArea: "admin" },
  },
  {
    path: "/permission/dashboard-access",
    name: "DashboardAccess",
    component: () => import("../views/permission/DashboardAccessView.vue"),
    meta: { requiresAuth: true, title: "看板访问权限", productArea: "admin" },
  },
  {
    path: "/permission/data-rules",
    name: "DataRules",
    component: () => import("../views/permission/DataRulesView.vue"),
    meta: { requiresAuth: true, title: "行级数据权限", productArea: "admin" },
  },
  {
    path: "/permission/field-rules",
    name: "FieldRules",
    component: () => import("../views/permission/FieldRulesView.vue"),
    meta: { requiresAuth: true, title: "字段级权限", productArea: "admin" },
  },
  {
    path: "/permission/data-rules/preview",
    redirect: (to) => ({ path: "/permission/preview", query: to.query }),
    meta: {
      requiresAuth: true,
      title: "行权限预览",
      productArea: "admin",
      navKey: "PermissionPreview",
    },
  },
  {
    path: "/permission/preview",
    name: "PermissionPreview",
    component: () => import("../views/permission/PermissionPreviewView.vue"),
    meta: { requiresAuth: true, title: "行权限预览", productArea: "admin" },
  },
  // 审计日志
  {
    path: "/audit/operations",
    name: "AuditOperations",
    redirect: { path: "/audit/overview", query: { tab: "operations" } },
    meta: {
      requiresAuth: true,
      title: "操作日志",
      productArea: "admin",
      navKey: "AuditOverview",
    },
  },
  {
    path: "/audit/overview",
    name: "AuditOverview",
    component: () => import("../views/audit/AuditOverviewView.vue"),
    meta: { requiresAuth: true, title: "审计日志", productArea: "admin" },
  },
  {
    path: "/settings/ai-providers",
    name: "AiProviderConfigs",
    component: () => import("../views/settings/AiProviderConfigsView.vue"),
    meta: {
      requiresAuth: true,
      title: "AI API 配置",
      productArea: "admin",
      requiredPermissionCodes: ["ai-provider:manage"],
    },
  },
  {
    path: "/ai-html/sandbox-poc",
    name: "AiHtmlSandboxPoc",
    component: () => import("../views/ai-html/AiHtmlSandboxPocView.vue"),
    meta: {
      requiresAuth: true,
      title: "AI HTML 安全宿主 POC",
      productArea: "analysis",
    },
  },
  {
    path: "/ai-html/assets/:id/mock-preview",
    name: "AiHtmlMockPreview",
    component: () => import("../views/ai-html/AiHtmlMockPreviewView.vue"),
    meta: {
      requiresAuth: true,
      title: "AI HTML 模拟数据预览",
      productArea: "analysis",
      requiredPermissionCodes: ["dashboard:create", "dataset:view"],
    },
  },
  {
    path: "/ai-html/assets/:id/edit",
    name: "AiHtmlAssetEditor",
    component: () => import("../views/ai-html/AiHtmlAssetEditorView.vue"),
    meta: {
      requiresAuth: true,
      title: "AI HTML 区块编辑",
      productArea: "analysis",
      requiredPermissionCodes: ["dashboard:create", "dataset:view"],
    },
  },
  {
    path: "/forbidden",
    name: "Forbidden",
    component: () => import("@shared/components/RouteStatusView.vue"),
    props: {
      status: "403",
      title: "无法访问此看板",
      description: "当前账号没有查看或编辑该看板的权限。",
      actionLabel: "返回看板列表",
      actionTo: "/dashboard-center/dashboards",
    },
    meta: { requiresAuth: true, title: "无权访问", productArea: "analysis" },
  },
  {
    path: "/:pathMatch(.*)*",
    name: "NotFound",
    component: () => import("../views/NotFoundView.vue"),
    meta: { requiresAuth: false, title: "页面不存在" },
  },
];

const router = createRouter({
  history: createWebHistory(),
  routes,
});

const SESSION_EXPIRED_MESSAGE_KEY = "admin-session-expired";
configureSessionRecovery({
  getActiveToken: () => localStorage.getItem("accessToken") || "",
  clearSession: () => useAuthStore().clearSession(),
  showSessionExpired: () => {
    message.warning({
      key: SESSION_EXPIRED_MESSAGE_KEY,
      content: "登录状态已失效，请重新登录后继续",
      duration: 0,
    });
  },
  dismissSessionExpired: () => message.destroy(SESSION_EXPIRED_MESSAGE_KEY),
  getCurrentPath: () => router.currentRoute.value.fullPath,
  navigateToLogin: (returnPath) =>
    router.replace({
      path: "/login",
      query: { returnTo: sanitizeReturnPath(returnPath, "/workspace") },
    }),
});

const completeExternalSession = createExternalSessionCompletion({
  fallbackPath: "/workspace",
  getCurrentRoute: () => router.currentRoute.value,
  resetSessionRecovery,
  replace: (target) => router.replace(target),
  reload: () => window.location.reload(),
});

const authStorageSynchronizer = createAuthStorageSynchronizer({
  getCurrentToken: () => useAuthStore().token || "",
  setExternalToken: (token) => useAuthStore().setExternalToken(token),
  clearSession: () => useAuthStore().clearSession(),
  fetchUserInfo: () =>
    useAuthStore().fetchUserInfo({ skipSessionRecovery: true }),
  isInvalidSessionError: (error) => apiErrorStatus(error) === 401,
  completeExternalSession,
  markExternalSessionRetryableError: () =>
    useAuthStore().markExternalSessionRetryableError(),
  markExternalSessionReady: () => useAuthStore().markExternalSessionReady(),
  getCurrentPath: () => router.currentRoute.value.fullPath,
  navigateToLogin: (returnPath) => {
    const currentRoute = router.currentRoute.value;
    if (
      currentRoute.name === "Login" ||
      currentRoute.meta.requiresAuth === false
    )
      return;
    return router.replace({
      path: "/login",
      query: { returnTo: sanitizeReturnPath(returnPath, "/workspace") },
    });
  },
});
let stopAuthStorageSync: (() => void) | null = null;

export function startAuthStorageSync(): Promise<void> {
  if (stopAuthStorageSync) return Promise.resolve();
  stopAuthStorageSync = authStorageSynchronizer.start(window);
  return authStorageSynchronizer.reconcileStoredToken(
    localStorage.getItem("accessToken"),
  );
}

export function retryAuthStorageSync(): Promise<void> {
  return authStorageSynchronizer.reconcileStoredToken(
    localStorage.getItem("accessToken"),
    { force: true },
  );
}

import.meta.hot?.dispose(() => {
  stopAuthStorageSync?.();
  stopAuthStorageSync = null;
});

router.beforeEach(async (to) => {
  const authStore = useAuthStore();
  const requiresAuth = to.meta.requiresAuth !== false;

  if (requiresAuth && !authStore.isLoggedIn) {
    return {
      path: "/login",
      query: { returnTo: sanitizeReturnPath(to.fullPath, "/workspace") },
    };
  }
  if (to.name === "Login" && authStore.isLoggedIn) {
    return sanitizeReturnPath(
      to.query.returnTo ?? to.query.redirect,
      "/workspace",
    );
  }
  const requiredPermissionCodes = to.meta.requiredPermissionCodes ?? [];
  if (requiredPermissionCodes.length) {
    if (!authStore.currentUser) {
      try {
        await authStore.fetchUserInfo();
      } catch (error) {
        if (apiErrorStatus(error) === 401) return false;
        message.error("暂时无法验证页面权限，请稍后重试");
        return false;
      }
    }
    if (
      requiredPermissionCodes.some(
        (permissionCode) => !authStore.hasPermission(permissionCode),
      )
    ) {
      return { path: "/forbidden" };
    }
  }
  return true;
});

export default router;
