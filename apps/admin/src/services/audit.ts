import { get } from '../utils/request';

export interface AuditLogItem {
  id: string;
  operatorId: string | null;
  operatorName: string;
  moduleCode: string;
  moduleName: string;
  actionCode: string;
  actionName: string;
  targetType: string;
  targetId: string | null;
  targetName: string;
  sourceIp: string | null;
  resultStatus: string;
  failureReason: string | null;
  detail: Record<string, unknown>;
  requestId: string | null;
  createdAt: string;
}

export interface PagedResult<T> {
  list: T[];
  total: number;
  pageNo: number;
  pageSize: number;
}

export interface QueryAuditLogParams {
  keyword?: string;
  module?: string;
  actionType?: string;
  targetType?: string;
  userId?: string;
  requestId?: string;
  status?: string;
  startTime?: string;
  endTime?: string;
  pageNo?: number;
  pageSize?: number;
}

function buildAuditQuery(params?: QueryAuditLogParams) {
  const query = new URLSearchParams();
  if (params?.keyword) query.set('keyword', params.keyword);
  if (params?.module) query.set('module', params.module);
  if (params?.actionType) query.set('actionType', params.actionType);
  if (params?.targetType) query.set('targetType', params.targetType);
  if (params?.userId) query.set('userId', params.userId);
  if (params?.requestId) query.set('requestId', params.requestId);
  if (params?.status) query.set('status', params.status);
  if (params?.startTime) query.set('startTime', params.startTime);
  if (params?.endTime) query.set('endTime', params.endTime);
  query.set('pageNo', String(params?.pageNo ?? 1));
  query.set('pageSize', String(params?.pageSize ?? 20));
  return query.toString();
}

export async function listOperationLogs(params?: QueryAuditLogParams): Promise<PagedResult<AuditLogItem>> {
  return await get<PagedResult<AuditLogItem>>(`/api/admin/logs/operations?${buildAuditQuery(params)}`);
}

export async function listPermissionChangeLogs(params?: QueryAuditLogParams): Promise<PagedResult<AuditLogItem>> {
  return await get<PagedResult<AuditLogItem>>(`/api/admin/logs/permission-changes?${buildAuditQuery(params)}`);
}

export async function listPublishLogs(params?: QueryAuditLogParams): Promise<PagedResult<AuditLogItem>> {
  return await get<PagedResult<AuditLogItem>>(`/api/admin/logs/publishes?${buildAuditQuery(params)}`);
}

export async function listDataSyncLogs(params?: QueryAuditLogParams): Promise<PagedResult<AuditLogItem>> {
  return await get<PagedResult<AuditLogItem>>(`/api/admin/logs/data-syncs?${buildAuditQuery(params)}`);
}

export async function getOperationLogDetail(id: string): Promise<AuditLogItem> {
  return await get<AuditLogItem>(`/api/admin/logs/operations/${id}`);
}
