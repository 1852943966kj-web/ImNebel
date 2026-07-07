import type {
  DashboardSummary,
  DashboardDetail,
  DashboardConfig,
  DashboardVersion,
  DashboardPreviewResponse,
  DashboardPreviewPayload,
  DashboardForm,
  DashboardUpdateForm,
  PublishOption,
  PublishSubjectOption,
  PublishConfig,
  PublishConfigPayload,
} from '../types/dashboard-center';
import type { Dataset, PagedResult } from '../types/data-center';
import { listUsableDashboardDatasets } from './dataCenter';
import { get, post, put, patch, del } from '../utils/request';

// ---------------------------------------------------------------------------

export async function getDashboardDatasets(): Promise<Dataset[]> {
  const result = await listUsableDashboardDatasets(1, 200);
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

export async function createDashboard(form: DashboardForm): Promise<DashboardDetail> {
  return await post<DashboardDetail>('/api/admin/dashboards', form);
}

export async function getDashboard(dashboardId: string): Promise<DashboardDetail> {
  return await get<DashboardDetail>(`/api/admin/dashboards/${dashboardId}`);
}

export async function updateDashboard(dashboardId: string, form: DashboardUpdateForm): Promise<DashboardDetail> {
  return await put<DashboardDetail>(`/api/admin/dashboards/${dashboardId}`, form);
}

// ---------------------------------------------------------------------------
// Dashboard Config
// ---------------------------------------------------------------------------

export async function getDashboardConfig(dashboardId: string): Promise<DashboardConfig> {
  return await get<DashboardConfig>(`/api/admin/dashboards/${dashboardId}/config`);
}

export async function saveDashboardConfig(dashboardId: string, config: DashboardConfig): Promise<DashboardConfig> {
  return await put<DashboardConfig>(`/api/admin/dashboards/${dashboardId}/config`, config);
}

// ---------------------------------------------------------------------------
// Preview
// ---------------------------------------------------------------------------

export async function previewDashboard(
  dashboardId: string,
  payload?: DashboardPreviewPayload,
): Promise<DashboardPreviewResponse> {
  return await post<DashboardPreviewResponse>(`/api/admin/dashboards/${dashboardId}/preview`, payload);
}

export async function getDashboardFilterOptions(
  dashboardId: string,
  filterId: string,
): Promise<{ field: string; options: Array<{ label: string; value: unknown }> }> {
  return await post<{ field: string; options: Array<{ label: string; value: unknown }> }>(
    `/api/admin/dashboards/${dashboardId}/filter-options/${filterId}`,
  );
}

export async function getPortalDashboardFilterOptions(
  dashboardId: string,
  filterId: string,
): Promise<{ field: string; options: Array<{ label: string; value: unknown }> }> {
  return await post<{ field: string; options: Array<{ label: string; value: unknown }> }>(
    `/api/portal/dashboards/${dashboardId}/filter-options/${filterId}`,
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
): Promise<DashboardVersion> {
  return await post<DashboardVersion>(`/api/admin/dashboards/${dashboardId}/versions`, { versionNote });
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

export async function publishDashboard(dashboardId: string): Promise<void> {
  return await post<void>(`/api/admin/dashboards/${dashboardId}/publish`);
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
export async function getAnalysisFields(analysisTableId: string): Promise<Array<{ code: string; name: string; type: string; origin: string; expression?: string }>> {
  return await get('/api/admin/analysis-tables/' + analysisTableId + '/fields');
}

export async function queryAnalysisData(analysisTableId: string, payload: any): Promise<{ rows: any[]; total: number }> {
  return await post('/api/admin/analysis-tables/' + analysisTableId + '/query', payload);
}
