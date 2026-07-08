import { get } from '../utils/request';

// ---------------------------------------------------------------------------
// 审计日志 API
// ---------------------------------------------------------------------------

/** 操作日志条目 */
export interface AuditLogItem {
  id: string;
  operatorId: string;
  operatorName: string;
  operationType: string;
  targetType: string;
  targetId: string;
  detail: string;
  ip: string;
  createdAt: string;
}

/** 分页结果 */
export interface PagedResult<T> {
  list: T[];
  total: number;
  pageNo: number;
  pageSize: number;
}

/** 查询操作日志参数 */
export interface QueryAuditLogParams {
  keyword?: string;
  operationType?: string;
  actionType?: string;
  targetType?: string;
  userId?: string;
  startDate?: string;
  endDate?: string;
  pageNo?: number;
  pageSize?: number;
}

export async function listOperationLogs(params?: QueryAuditLogParams): Promise<PagedResult<AuditLogItem>> {
  const query = new URLSearchParams();
  if (params?.keyword) query.set('keyword', params.keyword);
  if (params?.operationType) query.set('operationType', params.operationType);
  if (params?.startDate) query.set('startDate', params.startDate);
  if (params?.endDate) query.set('endDate', params.endDate);
  query.set('pageNo', String(params?.pageNo ?? 1));
  query.set('pageSize', String(params?.pageSize ?? 20));
  return await get<PagedResult<AuditLogItem>>(`/api/admin/logs/operations?${query.toString()}`);
}

export async function getOperationLogDetail(id: string): Promise<AuditLogItem> {
  return await get<AuditLogItem>(`/api/admin/logs/operations/${id}`);
}
