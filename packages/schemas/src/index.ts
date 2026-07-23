export interface NavMenuItem {
  key: string;
  label: string;
}

export interface CurrentUser {
  userId: string;
  username: string;
  deptId: string | null;
  deptName: string | null;
  adminLevel: string;
  roles: Array<{
    roleId: string;
    roleCode: string;
    roleName: string;
  }>;
}

export interface DatasetSummary {
  datasetId: string;
  datasetCode: string;
  datasetName: string;
  sourceName: string;
  status: string;
}

export interface DashboardSummary {
  dashboardId: string;
  dashboardName: string;
  status?: string;
  currentVersionNo?: number;
  categoryName?: string;
  isFavorite?: boolean;
}

export * from "./dashboard-sync.js";
export * from "./dashboard-theme.js";
export * from "./chart-runtime.js";
export * from "./dashboard-template.js";
export * from "./ai-html-runtime.js";
export * from "./ai-semantic-context.js";
export * from "./ai-html-generation.js";
export * from "./ai-html-secure-asset.js";
export * from "./ai-html-mock-preview.js";
export * from "./ai-html-edit-session.js";
export * from "./ai-html-local-patch.js";
export * from "./ai-html-local-patch-task.js";
