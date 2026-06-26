import { get, post, put, patch, del } from '../utils/request';

// ---------------------------------------------------------------------------
// 权限管理 API
// ---------------------------------------------------------------------------

export interface PermissionFunction {
  id: number;
  functionCode: string;
  functionName: string;
  functionType: string;
  parentId: number | null;
  sortOrder: number;
  status: string;
}

export interface DashboardAccessRule {
  id: number;
  dashboardId: number;
  subjectType: string;
  subjectId: number;
  subjectName: string;
  status: string;
  createdAt: string;
}

export interface DataRule {
  id: number;
  ruleCode: string;
  ruleName: string;
  targetTable: string;
  filterExpression: string;
  status: string;
}

export interface FieldRule {
  id: number;
  ruleCode: string;
  ruleName: string;
  datasetId: number;
  fieldCode: string;
  maskType: string;
  status: string;
}

export interface RolePermissionPayload {
  roleId: number;
  permissionIds: number[];
}

export interface PermissionPreviewQuery {
  userId: number;
  dashboardId: number;
}

// ---- 功能权限 ----
export async function listPermissionFunctions(): Promise<PermissionFunction[]> {
  return await get<PermissionFunction[]>('/api/admin/permissions/functions');
}

export async function createPermissionFunction(data: Partial<PermissionFunction>): Promise<PermissionFunction> {
  return await post<PermissionFunction>('/api/admin/permissions/functions', data);
}

export async function updatePermissionFunction(id: number, data: Partial<PermissionFunction>): Promise<PermissionFunction> {
  return await put<PermissionFunction>(`/api/admin/permissions/functions/${id}`, data);
}

export async function deletePermissionFunction(id: number): Promise<void> {
  return await del(`/api/admin/permissions/functions/${id}`);
}

export async function saveRolePermissions(payload: RolePermissionPayload): Promise<void> {
  return await post('/api/admin/permissions/role-permissions', payload);
}

export async function getRolePermissions(roleId: number): Promise<number[]> {
  return await get<number[]>(`/api/admin/permissions/role-permissions/${roleId}`);
}

// ---- 看板访问权限 ----
export async function listDashboardAccessRules(dashboardId?: number): Promise<DashboardAccessRule[]> {
  const query = dashboardId ? `?dashboardId=${dashboardId}` : '';
  return await get<DashboardAccessRule[]>(`/api/admin/permissions/dashboard-access${query}`);
}

export async function createDashboardAccessRule(data: Partial<DashboardAccessRule>): Promise<DashboardAccessRule> {
  return await post<DashboardAccessRule>('/api/admin/permissions/dashboard-access', data);
}

export async function deleteDashboardAccessRule(id: number): Promise<void> {
  return await del(`/api/admin/permissions/dashboard-access/${id}`);
}

// ---- 数据规则 ----
export async function listDataRules(): Promise<DataRule[]> {
  return await get<DataRule[]>('/api/admin/permissions/data-rules');
}

export async function createDataRule(data: Partial<DataRule>): Promise<DataRule> {
  return await post<DataRule>('/api/admin/permissions/data-rules', data);
}

export async function updateDataRule(id: number, data: Partial<DataRule>): Promise<DataRule> {
  return await put<DataRule>(`/api/admin/permissions/data-rules/${id}`, data);
}

export async function deleteDataRule(id: number): Promise<void> {
  return await del(`/api/admin/permissions/data-rules/${id}`);
}

// ---- 字段规则 ----
export async function listFieldRules(): Promise<FieldRule[]> {
  return await get<FieldRule[]>('/api/admin/permissions/field-rules');
}

export async function createFieldRule(data: Partial<FieldRule>): Promise<FieldRule> {
  return await post<FieldRule>('/api/admin/permissions/field-rules', data);
}

export async function deleteFieldRule(id: number): Promise<void> {
  return await del(`/api/admin/permissions/field-rules/${id}`);
}

// ---- 权限预览 ----
export async function previewPermission(query: PermissionPreviewQuery): Promise<{ allowed: boolean; details: string }> {
  return await post<{ allowed: boolean; details: string }>('/api/admin/permissions/preview', query);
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
  permCode: string;
  permName: string;
  parentId: string | null;
  sortNo: number;
  status: string;
}

export async function listRoles(page: number, size: number): Promise<{ list: Role[]; total: number }> {
  return await get<{ list: Role[]; total: number }>(`/api/admin/roles?pageNo=${page}&pageSize=${size}`);
}

export async function listPermissions(): Promise<Permission[]> {
  return await get<Permission[]>('/api/admin/permissions');
}

export async function listRolePermissions(roleId: string): Promise<{ permIds: string[] }> {
  return await get<{ permIds: string[] }>(`/api/admin/roles/${roleId}/permissions`);
}
