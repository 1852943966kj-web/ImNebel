import type {
  DashboardSummary,
  DashboardDetail,
  DashboardConfig,
  DashboardConfigSaveResult,
  DashboardPublishResult,
  DashboardCreateResult,
  DashboardVersionCheckpoint,
  DashboardComponentFragment,
  DashboardVersion,
  DashboardPreviewResponse,
  DashboardPreviewPayload,
  DashboardFilterOptionsPayload,
  DashboardFilterOptionsResponse,
  DashboardForm,
  DashboardRevisionRawResponse,
  DashboardUpdateForm,
  DashboardPublishSummary,
  PublishOption,
  PublishSubjectOption,
  PublishConfig,
  PublishConfigPayload,
} from '../types/dashboard-center';
import type { Dataset, PagedResult } from '../types/data-center';
import { listUsableDashboardDatasets } from './dataCenter';
import {
  createBoundedAsyncScheduler,
  DASHBOARD_FILTER_OPTION_CONCURRENCY,
} from '@shared/boundedAsyncPool';
import {
  get,
  post,
  put,
  patch,
  del,
  requestRaw,
  type SessionAwareRequestConfig,
} from '../utils/request';

// ---------------------------------------------------------------------------

const dashboardFilterOptionScheduler = createBoundedAsyncScheduler(DASHBOARD_FILTER_OPTION_CONCURRENCY);

export async function getDashboardDatasets(): Promise<Dataset[]> {
  const result = await listUsableDashboardDatasets(1, 100);
  return result.list;
}

// ---------------------------------------------------------------------------
// Dashboards CRUD
// ---------------------------------------------------------------------------

export async function listDashboards(
  keyword?: string,
  status?: string,
  datasetId?: string,
  pageNo = 1,
  pageSize = 20,
): Promise<PagedResult<DashboardSummary>> {
  const params = new URLSearchParams();
  if (keyword) params.set('keyword', keyword);
  if (status) params.set('status', status);
  if (datasetId) params.set('datasetId', datasetId);
  params.set('pageNo', String(pageNo));
  params.set('pageSize', String(pageSize));
  return await get<PagedResult<DashboardSummary>>(`/api/admin/dashboards?${params.toString()}`);
}

export async function listPublishDashboards(
  keyword?: string,
  pageNo = 1,
  pageSize = 20,
): Promise<PagedResult<DashboardPublishSummary>> {
  const params = new URLSearchParams();
  if (keyword) params.set('keyword', keyword);
  params.set('pageNo', String(pageNo));
  params.set('pageSize', String(pageSize));
  return await get<PagedResult<DashboardPublishSummary>>(`/api/admin/publish/dashboards?${params.toString()}`);
}

export async function createDashboard(form: DashboardForm): Promise<DashboardCreateResult> {
  return await post<DashboardCreateResult>('/api/admin/dashboards', form);
}

export async function getDashboard(
  dashboardId: string,
  config?: SessionAwareRequestConfig,
): Promise<DashboardDetail> {
  return await get<DashboardDetail>(`/api/admin/dashboards/${dashboardId}`, undefined, config);
}

export async function updateDashboard(dashboardId: string, form: DashboardUpdateForm): Promise<DashboardDetail> {
  return await put<DashboardDetail>(`/api/admin/dashboards/${dashboardId}`, form);
}

// ---------------------------------------------------------------------------
// Dashboard Config
// ---------------------------------------------------------------------------

export async function getDashboardConfig(
  dashboardId: string,
  config?: SessionAwareRequestConfig,
): Promise<DashboardConfig> {
  return await get<DashboardConfig>(`/api/admin/dashboards/${dashboardId}/config`, undefined, config);
}

export async function getDashboardRevisions(
  dashboardId: string,
  sinceJournalRevision: string,
  etag?: string,
  config?: SessionAwareRequestConfig,
): Promise<DashboardRevisionRawResponse> {
  const params = new URLSearchParams();
  params.set('sinceJournalRevision', sinceJournalRevision || '0');
  const response = await requestRaw<DashboardRevisionRawResponse['data']>({
    ...config,
    method: 'GET',
    url: `/api/admin/dashboards/${dashboardId}/revisions?${params.toString()}`,
    headers: {
      ...config?.headers,
      ...(etag ? { 'If-None-Match': etag } : {}),
    },
  });
  return {
    status: response.status as 200 | 304,
    etag: response.etag,
    data: response.data,
  };
}

export async function getDashboardComponentDefinitions(
  dashboardId: string,
  ids: string[],
): Promise<DashboardComponentFragment[]> {
  const params = new URLSearchParams();
  params.set('ids', ids.join(','));
  return await get<DashboardComponentFragment[]>(`/api/admin/dashboards/${dashboardId}/components?${params.toString()}`);
}

export async function saveDashboardConfig(
  dashboardId: string,
  config: DashboardConfig,
  configRevision?: string,
): Promise<DashboardConfigSaveResult> {
  const headers = configRevision ? { 'If-Match': `"config:${dashboardId}:${configRevision}"` } : undefined;
  return await put<DashboardConfigSaveResult>(`/api/admin/dashboards/${dashboardId}/config`, config, { headers });
}

// ---------------------------------------------------------------------------
// Preview
// ---------------------------------------------------------------------------

export async function previewDashboard(
  dashboardId: string,
  payload?: DashboardPreviewPayload,
  config?: SessionAwareRequestConfig,
): Promise<DashboardPreviewResponse> {
  return await post<DashboardPreviewResponse>(`/api/admin/dashboards/${dashboardId}/preview`, payload, config);
}

export async function getDashboardDraftFilterOptions(
  dashboardId: string,
  filterId: string,
  payload: DashboardFilterOptionsPayload,
  config?: SessionAwareRequestConfig,
): Promise<DashboardFilterOptionsResponse> {
  return await dashboardFilterOptionScheduler.schedule(() => post<DashboardFilterOptionsResponse>(
      `/api/admin/dashboards/${dashboardId}/filter-options/${filterId}/draft`,
      payload,
      config,
    ),
  );
}

export async function getPortalDashboardFilterOptions(
  dashboardId: string,
  filterId: string,
  publishRevision?: string,
): Promise<DashboardFilterOptionsResponse> {
  return await post<DashboardFilterOptionsResponse>(
    `/api/portal/dashboards/${dashboardId}/filter-options/${filterId}`,
    publishRevision ? { publishRevision } : undefined,
  );
}

// ---------------------------------------------------------------------------
// Versions
// ---------------------------------------------------------------------------

export async function getDashboardVersions(dashboardId: string): Promise<DashboardVersion[]> {
  return await get<DashboardVersion[]>(`/api/admin/dashboards/${dashboardId}/versions`);
}

export async function saveDashboardVersion(
  dashboardId: string,
  versionNote?: string,
): Promise<DashboardVersionCheckpoint> {
  return await post<DashboardVersionCheckpoint>(`/api/admin/dashboards/${dashboardId}/versions`, { versionNote });
}

// ---------------------------------------------------------------------------
// Publish
// ---------------------------------------------------------------------------

export async function getPublishCatalogs(): Promise<PublishOption[]> {
  return await get<PublishOption[]>('/api/admin/publish/catalogs');
}

export async function getPublishCategories(): Promise<PublishSubjectOption[]> {
  return await get<PublishSubjectOption[]>('/api/admin/publish/categories');
}

export async function getPublishRoles(): Promise<PublishOption[]> {
  return await get<PublishOption[]>('/api/admin/roles');
}

export async function getPublishDepartments(): Promise<PublishOption[]> {
  return await get<PublishOption[]>('/api/admin/departments');
}

export async function getPublishUsers(keyword?: string): Promise<PublishOption[]> {
  const query = keyword ? `?keyword=${encodeURIComponent(keyword)}` : '';
  return await get<PublishOption[]>(`/api/admin/users${query}`);
}

export async function getDashboardPublishConfig(dashboardId: string): Promise<PublishConfig | null> {
  return await get<PublishConfig | null>(`/api/admin/dashboards/${dashboardId}/publish-config`);
}

export async function saveDashboardPublishConfig(
  dashboardId: string,
  payload: PublishConfigPayload,
): Promise<PublishConfig> {
  return await put<PublishConfig>(`/api/admin/dashboards/${dashboardId}/publish-config`, payload);
}

export async function publishDashboard(
  dashboardId: string,
  expectedConfigRevision?: string,
): Promise<DashboardPublishResult> {
  let resolvedConfigRevision = expectedConfigRevision;
  if (!resolvedConfigRevision) {
    const revisionResponse = await getDashboardRevisions(dashboardId, '0');
    resolvedConfigRevision = revisionResponse.data?.dashboardConfigRevision;
  }
  if (!resolvedConfigRevision) {
    throw new Error('DASHBOARD_CONFIG_REVISION_MISSING');
  }
  return await post<DashboardPublishResult>(
    `/api/admin/dashboards/${dashboardId}/publish`,
    { expectedConfigRevision: resolvedConfigRevision },
  );
}

export async function offlineDashboard(dashboardId: string): Promise<void> {
  return await post<void>(`/api/admin/dashboards/${dashboardId}/offline`);
}
// ---------------------------------------------------------------------------
// Delete
// ---------------------------------------------------------------------------

export async function deleteDashboard(dashboardId: string): Promise<void> {
  return await del<void>(`/api/admin/dashboards/${dashboardId}`);
}

// Analysis table integration
export async function listTemplateAnalysisTables() {
  return await get<{ list: Array<{ id: string; tableCode: string; tableName: string; datasetId?: string }> }>('/api/admin/analysis-tables?pageNo=1&pageSize=100');
}

export async function getAnalysisFields(analysisTableId: string): Promise<{
  analysisTableId: string;
  fields: Array<{ code: string; name: string; type: string; origin: string; expression?: string; sourceTable?: string | null; sourceTableName?: string | null }>;
  tables?: string[];
  flowConfig?: unknown;
}> {
  return await get('/api/admin/analysis-tables/' + analysisTableId + '/fields');
}

export async function queryAnalysisData(analysisTableId: string, payload: any): Promise<{ rows: any[]; total: number }> {
  return await post('/api/admin/analysis-tables/' + analysisTableId + '/query', payload);
}
