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
