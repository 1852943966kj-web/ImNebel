import { get, post, put, del } from '../utils/request';

// ---------------------------------------------------------------------------
// 权限管理 API
// ---------------------------------------------------------------------------

export interface PermissionFunction {
  id: string;
  permissionCode: string;
  permissionName: string;
  permissionType: string;
  parentId: number | null;
  moduleCode: string;
  status: string;
}

export interface SubjectRef {
  type: string;
  id: string;
  displayName: string;
  secondaryLabel: string;
}

export interface DashboardAccessRule {
  id: string;
  dashboardId: string;
  subjectType: string;
  subjectId: string;
  subjectName: string;
  subject: SubjectRef;
  status: string;
  createdAt: string;
}

export interface FieldRule {
  id: string;
  datasetId: string;
  fieldCode: string;
  subjectType: string;
  subjectId: string;
  subject: SubjectRef;
  accessType: string;
  maskPattern?: string | null;
  status: string;
  createdAt?: string;
}

export interface RolePermissionPayload {
  roleId: string;
  permissionCodes: string[];
}

// ---- 功能权限 ----
export async function listPermissionFunctions(): Promise<PermissionFunction[]> {
  return await get<PermissionFunction[]>('/api/admin/permissions/tree');
}

export async function createPermissionFunction(data: Partial<PermissionFunction>): Promise<PermissionFunction> {
  void data;
  throw new Error('功能权限字典由系统内置维护，当前页面只支持给角色分配权限');
}

export async function updatePermissionFunction(id: string, data: Partial<PermissionFunction>): Promise<PermissionFunction> {
  void id;
  void data;
  throw new Error('功能权限字典由系统内置维护，当前页面只支持给角色分配权限');
}

export async function deletePermissionFunction(id: string): Promise<void> {
  void id;
  throw new Error('功能权限字典由系统内置维护，当前页面只支持给角色分配权限');
}

export async function saveRolePermissions(payload: RolePermissionPayload): Promise<void> {
  return await put(`/api/admin/roles/${payload.roleId}/permissions`, {
    permissionCodes: payload.permissionCodes,
  });
}

export async function getRolePermissions(roleId: string): Promise<string[]> {
  return await get<string[]>(`/api/admin/roles/${roleId}/permissions`);
}

// ---- 看板访问权限 ----
export async function listDashboardAccessRules(dashboardId?: string): Promise<DashboardAccessRule[]> {
  if (dashboardId) {
    return await get<DashboardAccessRule[]>(`/api/admin/dashboards/${dashboardId}/access-rules`);
  }
  return await get<DashboardAccessRule[]>('/api/admin/dashboard-access-rules');
}

export async function createDashboardAccessRule(data: {
  dashboardId: string;
  subjectType: string;
  subjectId: string;
}): Promise<DashboardAccessRule> {
  return await post<DashboardAccessRule>(`/api/admin/dashboards/${data.dashboardId}/access-rules`, {
    subjectType: data.subjectType,
    subjectId: data.subjectId,
  });
}

export async function deleteDashboardAccessRule(id: string): Promise<void> {
  return await del(`/api/admin/dashboard-access-rules/${id}`);
}

// ---- 字段规则 ----
export async function listFieldRules(datasetId?: string): Promise<FieldRule[]> {
  if (datasetId) {
    return await get<FieldRule[]>('/api/admin/field-rules', { datasetId });
  }
  return await get<FieldRule[]>('/api/admin/field-rules');
}

export async function createFieldRule(data: Partial<FieldRule>): Promise<FieldRule> {
  return await post<FieldRule>(`/api/admin/datasets/${data.datasetId}/field-rules`, data);
}

export async function deleteFieldRule(id: string): Promise<void> {
  return await del(`/api/admin/field-rules/${id}`);
}

export interface RowPermissionRule {
  id: string;
  ruleName: string;
  enabled: boolean;
  scope: {
    type: string;
    datasetId: string;
    analysisTableId?: string;
    dashboardId?: string;
    chartId?: string;
  };
  subject: SubjectRef;
  filter: {
    fieldCode: string;
    operator: string;
    valueSource: string;
    value?: unknown;
    values?: unknown[];
    ownerType?: string;
    attribute?: string;
    allowAll?: boolean;
  };
  priority: number;
}

export interface RowPermissionRulePayload {
  ruleName: string;
  enabled: boolean;
  scope: RowPermissionRule['scope'];
  subject: Pick<SubjectRef, 'type' | 'id'>;
  filter: RowPermissionRule['filter'];
  priority?: number;
}

export interface RowPermissionPreviewPayload {
  userId: string;
  datasetId?: string;
  analysisTableId?: string;
  dashboardId?: string;
  chartId?: string;
  tableAlias?: string;
  availableFields?: string[];
  fieldMap?: Record<string, string>;
}

interface PermissionPreviewBase {
  whereSql: string;
  params: unknown[];
  matchedRules: Array<{
    id: string;
    name: string;
    ruleId: string;
    ruleName: string;
    reason: string;
  }>;
  denied: boolean;
}

export type PermissionPreviewState =
  | (PermissionPreviewBase & {
      kind: 'unrestricted';
      message: '当前用户无行级限制';
      matchedRules: [];
      denied: false;
    })
  | (PermissionPreviewBase & {
      kind: 'restricted';
      message: string;
      denied: false;
    })
  | (PermissionPreviewBase & {
      kind: 'denied';
      message: string;
      denied: true;
    })
  | (PermissionPreviewBase & {
      kind: 'error';
      message: string;
      matchedRules: [];
      denied: true;
    });

export type RowPermissionPreviewResult = PermissionPreviewState;

export async function listRowPermissionRules(params?: {
  datasetId?: string;
  analysisTableId?: string;
  dashboardId?: string;
  chartId?: string;
}): Promise<RowPermissionRule[]> {
  const query = new URLSearchParams();
  if (params?.datasetId) query.set('datasetId', params.datasetId);
  if (params?.analysisTableId) query.set('analysisTableId', params.analysisTableId);
  if (params?.dashboardId) query.set('dashboardId', params.dashboardId);
  if (params?.chartId) query.set('chartId', params.chartId);
  const suffix = query.toString() ? `?${query.toString()}` : '';
  return await get<RowPermissionRule[]>(`/api/admin/row-permission-rules${suffix}`);
}

export async function createRowPermissionRule(payload: RowPermissionRulePayload): Promise<RowPermissionRule> {
  return await post<RowPermissionRule>('/api/admin/row-permission-rules', payload);
}

export async function updateRowPermissionRule(id: string, payload: RowPermissionRulePayload): Promise<RowPermissionRule> {
  return await put<RowPermissionRule>(`/api/admin/row-permission-rules/${id}`, payload);
}

export async function deleteRowPermissionRule(id: string): Promise<void> {
  return await del(`/api/admin/row-permission-rules/${id}`);
}

export async function previewRowPermission(payload: RowPermissionPreviewPayload): Promise<RowPermissionPreviewResult> {
  return await post<RowPermissionPreviewResult>('/api/admin/row-permission-rules/preview', payload);
}

export interface Role {
  id: string;
  roleCode: string;
  roleName: string;
  roleType: string;
  status: string;
}

export interface Permission {
  id: string;
  permissionCode: string;
  permissionName: string;
  moduleCode: string;
  permissionType: string;
  parentId: string | null;
  status: string;
}

export async function listRoles(page: number, size: number): Promise<{ list: Role[]; total: number }> {
  const result = await get<{ list: Role[]; total: number } | Role[]>(`/api/admin/roles?pageNo=${page}&pageSize=${size}`);
  if (Array.isArray(result)) {
    return { list: result, total: result.length };
  }
  return result;
}

export async function listPermissions(): Promise<Permission[]> {
  return await get<Permission[]>('/api/admin/permissions/tree');
}

export async function listRolePermissions(roleId: string): Promise<{ permIds: string[] }> {
  const permissionCodes = await get<string[]>(`/api/admin/roles/${roleId}/permissions`);
  return { permIds: permissionCodes };
}
