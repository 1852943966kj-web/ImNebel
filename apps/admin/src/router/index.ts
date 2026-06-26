import { createRouter, createWebHistory, RouteRecordRaw } from "vue-router";
import { useAuthStore } from "../stores/auth";

declare module "vue-router" {
  interface RouteMeta {
    requiresAuth?: boolean;
    title?: string;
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
    meta: { requiresAuth: false, title: "登录" },
  },
  {
    path: "/workspace",
    name: "Workspace",
    component: () => import("../views/WorkspaceView.vue"),
    meta: { requiresAuth: true, title: "工作台" },
  },
  // 数据中心
  {
    path: "/data-center",
    name: "DataCenterHub",
    component: () => import("../views/data-center/DataCenterHubView.vue"),
    meta: { requiresAuth: true, title: "数据中心" },
  },
  {
    path: "/data-center/datasets/:id",
    name: "DatasetDetail",
    component: () => import("../views/data-center/DatasetDetailView.vue"),
    meta: { requiresAuth: true, title: "数据集详情" },
  },

  // 看板中心
  {
    path: "/dashboard-center/dashboards",
    name: "Dashboards",
    component: () => import("../views/dashboard-center/DashboardsView.vue"),
    meta: { requiresAuth: true, title: "看板列表" },
  },
  {
    path: "/dashboard-center/dashboards/:id/editor",
    name: "DashboardEditor",
    component: () => import("../views/dashboard-center/DashboardEditorView.vue"),
    meta: { requiresAuth: true, title: "看板编辑" },
  },
  {
    path: "/dashboard-center/dashboards/:id/preview",
    name: "DashboardPreview",
    component: () => import("../views/dashboard-center/DashboardPreviewView.vue"),
    meta: { requiresAuth: true, title: "看板预览" },
  },
  // 分析中心
  {
    path: "/analysis/tables",
    name: "AnalysisTables",
    component: () => import("../views/analysis/AnalysisTablesView.vue"),
    meta: { requiresAuth: true, title: "分析表管理" },
  },
  {
    path: "/analysis/tables/:id/editor",
    name: "AnalysisTableEditor",
    component: () => import("../views/analysis/AnalysisTableEditorView.vue"),
    meta: { requiresAuth: true, title: "分析表编辑器" },
  },
  // 发布中心
  {
    path: "/publish-center/dashboards",
    name: "PublishDashboards",
    component: () => import("../views/publish-center/PublishDashboardsView.vue"),
    meta: { requiresAuth: true, title: "看板发布" },
  },
  {
    path: "/publish-center/dashboards/:id",
    name: "PublishDashboardDetail",
    component: () => import("../views/publish-center/PublishDashboardDetailView.vue"),
    meta: { requiresAuth: true, title: "发布详情" },
  },
  // 组织与账号
  {
    path: "/org/departments",
    name: "Departments",
    component: () => import("../views/org/DepartmentsView.vue"),
    meta: { requiresAuth: true, title: "部门管理" },
  },
  {
    path: "/org/users",
    name: "OrgUsers",
    component: () => import("../views/org/UsersView.vue"),
    meta: { requiresAuth: true, title: "用户管理" },
  },
  {
    path: "/org/roles",
    name: "Roles",
    component: () => import("../views/org/RolesView.vue"),
    meta: { requiresAuth: true, title: "角色管理" },
  },
  {
    path: "/org/user-owner-relations",
    name: "UserOwnerRelations",
    component: () => import("../views/org/UserOwnerRelationsView.vue"),
    meta: { requiresAuth: true, title: "用户归属关系" },
  },
  {
    path: "/org/admin-levels",
    name: "AdminLevels",
    component: () => import("../views/org/AdminLevelsView.vue"),
    meta: { requiresAuth: true, title: "管理员等级" },
  },
  // 权限中心
  {
    path: "/permission/functions",
    name: "PermissionFunctions",
    component: () => import("../views/permission/PermissionFunctionsView.vue"),
    meta: { requiresAuth: true, title: "功能权限" },
  },
  {
    path: "/permission/dashboard-access",
    name: "DashboardAccess",
    component: () => import("../views/permission/DashboardAccessView.vue"),
    meta: { requiresAuth: true, title: "看板访问权限" },
  },
  {
    path: "/permission/data-rules",
    name: "DataRules",
    component: () => import("../views/permission/DataRulesView.vue"),
    meta: { requiresAuth: true, title: "行级数据权限" },
  },
  {
    path: "/permission/field-rules",
    name: "FieldRules",
    component: () => import("../views/permission/FieldRulesView.vue"),
    meta: { requiresAuth: true, title: "字段级权限" },
  },
  {
    path: "/permission/preview",
    name: "PermissionPreview",
    component: () => import("../views/permission/PermissionPreviewView.vue"),
    meta: { requiresAuth: true, title: "权限预览" },
  },
  // 审计日志
  {
    path: "/audit/operations",
    name: "AuditOperations",
    component: () => import("../views/audit/AuditOperationsView.vue"),
    meta: { requiresAuth: true, title: "操作日志" },
  },
  {
    path: "/audit/overview",
    name: "AuditOverview",
    component: () => import("../views/audit/AuditOverviewView.vue"),
    meta: { requiresAuth: true, title: "审计总览" },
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

router.beforeEach((to, _from, next) => {
  const authStore = useAuthStore();
  const requiresAuth = to.meta.requiresAuth !== false;

  if (requiresAuth && !authStore.isLoggedIn) {
    // 需要登录但未登录，跳转登录页
    next({ path: "/login", query: { redirect: to.fullPath } });
  } else if (to.path === "/login" && authStore.isLoggedIn) {
    // 已登录访问登录页，跳转工作台
    next({ path: "/workspace" });
  } else {
    next();
  }
});

export default router;
