export interface NavMenuItem {
  key: string;
  label: string;
}

export interface CurrentUser {
  userId: number;
  username: string;
  deptId: number;
  deptName: string;
  adminLevel: string;
  roles: Array<{
    roleId: number;
    roleCode: string;
    roleName: string;
  }>;
}

export interface DatasetSummary {
  datasetId: number;
  datasetCode: string;
  datasetName: string;
  sourceName: string;
  status: string;
}

export interface DashboardSummary {
  dashboardId: number;
  dashboardName: string;
  status?: string;
  currentVersionNo?: number;
  categoryName?: string;
  isFavorite?: boolean;
}
