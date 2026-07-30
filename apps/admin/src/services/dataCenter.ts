import type {
  DataSource,
  DataSourceForm,
  DataSourceUpdateForm,
  Dataset,
  DatasetForm,
  DatasetPreview,
  DatasetQueryPayload,
  DatasetQueryResult,
  DatasetField,
  DatasetFieldUpdatePayload,
  FieldMapping,
  FieldMappingUpdatePayload,
  ComputedField,
  ComputedFieldForm,
  PagedResult,
} from '../types/data-center';
import type { AnalysisChartAsset } from '@sanqingqi/schemas';
import { get, post, put, patch, del } from '../utils/request';

// ---------------------------------------------------------------------------
export async function listDataSources(keyword?: string, pageNo = 1, pageSize = 20): Promise<PagedResult<DataSource>> {
  const query = keyword
    ? `?keyword=${encodeURIComponent(keyword)}&pageNo=${pageNo}&pageSize=${pageSize}`
    : `?pageNo=${pageNo}&pageSize=${pageSize}`;
  return await get<PagedResult<DataSource>>(`/api/admin/data-sources${query}`);
}

export async function createDataSource(form: DataSourceForm): Promise<DataSource> {
  return await post<DataSource>('/api/admin/data-sources', form);
}
export async function uploadDataSourceFile(formData: FormData): Promise<DataSource> {
  return post<DataSource>('/api/admin/data-sources/upload', formData);
}

export async function replaceDataSourceFile(sourceId: string, formData: FormData): Promise<DataSource> {
  return put<DataSource>(`/api/admin/data-sources/${sourceId}/file`, formData);
}


export async function testDataSourceConnection(sourceId: string): Promise<{ success: boolean; message: string; database?: string; tables?: string[]; tableCount?: number }> {
  return await post<{ success: boolean; message: string }>('/api/admin/data-sources/test-connection', { sourceId });
}

export async function syncDataSource(sourceId: string, tableNames?: string[]): Promise<{ id: string; status: string }> {
  return await post<{ id: string; status: string }>(`/api/admin/data-sources/${sourceId}/sync`, { tableNames });
}

export async function getSyncTask(taskId: string): Promise<Record<string, unknown>> {
  return await get<Record<string, unknown>>(`/api/admin/data-sync-tasks/${taskId}`);
}

export async function updateDataSource(id: string, payload: DataSourceUpdateForm) {
  return put<DataSource>(`/api/admin/data-sources/${id}`, { ...payload, config: payload.config });
}

export async function toggleDataSourceStatus(id: string) {
  return patch<DataSource>(`/api/admin/data-sources/${id}/toggle-status`);
}

export async function deleteDataSource(id: string) {
  return del(`/api/admin/data-sources/${id}`);
}

// ---------------------------------------------------------------------------
// Datasets
// ---------------------------------------------------------------------------

export async function listDatasets(keyword?: string, sourceId?: string, pageNo = 1, pageSize = 20, status?: string): Promise<PagedResult<Dataset>> {
  const safePageSize = Math.min(Math.max(Math.floor(Number(pageSize) || 20), 1), 100);
  let query = `?pageNo=${pageNo}&pageSize=${safePageSize}`;
  if (keyword) query += `&keyword=${encodeURIComponent(keyword)}`;
  if (sourceId) query += `&sourceId=${sourceId}`;
  if (status) query += `&status=${status}`;
  return await get<PagedResult<Dataset>>(`/api/admin/datasets${query}`);
}

export async function listUsableDashboardDatasets(pageNo = 1, pageSize = 100): Promise<PagedResult<Dataset>> {
  const safePageSize = Math.min(Math.max(Math.floor(Number(pageSize) || 100), 1), 100);
  return await get<PagedResult<Dataset>>(
    `/api/admin/datasets?status=active&onlyUsableForDashboard=true&pageNo=${pageNo}&pageSize=${safePageSize}`,
  );
}

export async function createDataset(form: DatasetForm): Promise<Dataset> {
  return await post<Dataset>('/api/admin/datasets', form);
}

export async function updateDataset(id: string, payload: DatasetForm) {
  return put<Dataset>(`/api/admin/datasets/${id}`, payload);
}

export async function toggleDatasetStatus(id: string) {
  return patch<Dataset>(`/api/admin/datasets/${id}/toggle-status`);
}

export async function deleteDataset(id: string) {
  return del(`/api/admin/datasets/${id}`);
}

export async function getDataset(datasetId: string): Promise<Dataset> {
  return await get<Dataset>('/api/admin/datasets/' + datasetId);
}

export async function getDatasetPreview(
  datasetId: string,
  tableName?: string,
  options: { previewMode?: 'latestDate'; pageNo?: number; pageSize?: number } = {},
): Promise<DatasetPreview> {
  const params = new URLSearchParams();
  if (tableName) params.set('tableName', tableName);
  if (options.previewMode) params.set('previewMode', options.previewMode);
  if (options.pageNo) params.set('pageNo', String(options.pageNo));
  if (options.pageSize) params.set('pageSize', String(options.pageSize));
  const query = params.toString() ? `?${params.toString()}` : '';
  return get<DatasetPreview>(`/api/admin/datasets/${datasetId}/preview${query}`);
}

export async function queryDataset(datasetId: string, payload: DatasetQueryPayload): Promise<DatasetQueryResult> {
  return post<DatasetQueryResult>(`/api/admin/datasets/${datasetId}/query`, payload);
}

// ---------------------------------------------------------------------------
// Full Data (new - for client-side engine)
// ---------------------------------------------------------------------------

export interface FullDataResult {
  datasetId: string;
  tableName: string;
  rows: Array<Record<string, string | number | boolean | null>>;
  total: number;
  page: number;
  pageSize: number;
}

export async function getFullData(
  datasetId: string,
  tableName?: string,
  page = 1,
  pageSize = 500,
): Promise<FullDataResult> {
  let query = `?page=${page}&pageSize=${pageSize}`;
  if (tableName) query += `&tableName=${encodeURIComponent(tableName)}`;
  return await get<FullDataResult>(`/api/admin/datasets/${datasetId}/full-data${query}`);
}


// ---------------------------------------------------------------------------
// Dataset Stats
// ---------------------------------------------------------------------------

export interface DatasetStats {
  datasetId: string;
  rowCount: number;
  dateRange: { min: string; max: string } | null;
}

export async function getDatasetStats(datasetId: string, tableName?: string): Promise<DatasetStats> {
  let query = '';
  if (tableName) query = `?tableName=${encodeURIComponent(tableName)}`;
  return await get<DatasetStats>(`/api/admin/datasets/${datasetId}/stats${query}`);
}

// ---------------------------------------------------------------------------
// Dataset Fields
// ---------------------------------------------------------------------------

export async function getDatasetFields(datasetId: string): Promise<DatasetField[]> {
  return await get<DatasetField[]>(`/api/admin/datasets/${datasetId}/fields`);
}

export async function updateDatasetFields(
  datasetId: string,
  payloads: DatasetFieldUpdatePayload[],
): Promise<DatasetField[]> {
  return await put<DatasetField[]>(`/api/admin/datasets/${datasetId}/fields`, { fields: payloads });
}

// ---------------------------------------------------------------------------
// Field Mappings
// ---------------------------------------------------------------------------

export async function getFieldMappings(datasetId: string): Promise<FieldMapping[]> {
  return await get<FieldMapping[]>(`/api/admin/datasets/${datasetId}/field-mappings`);
}

export async function updateFieldMappings(
  datasetId: string,
  payloads: FieldMappingUpdatePayload[],
): Promise<FieldMapping[]> {
  return await put<FieldMapping[]>(`/api/admin/datasets/${datasetId}/field-mappings`, { fields: payloads });
}

// ---------------------------------------------------------------------------
// Computed Fields
// ---------------------------------------------------------------------------

export async function getComputedFields(datasetId: string): Promise<ComputedField[]> {
  return await get<ComputedField[]>(`/api/admin/datasets/${datasetId}/computed-fields`);
}

export async function createComputedField(datasetId: string, form: ComputedFieldForm): Promise<ComputedField> {
  return await post<ComputedField>(`/api/admin/datasets/${datasetId}/computed-fields`, form);
}

export async function updateComputedField(
  datasetId: string,
  fieldId: string,
  form: ComputedFieldForm,
): Promise<ComputedField> {
  return await put<ComputedField>(`/api/admin/datasets/${datasetId}/computed-fields/${fieldId}`, form);
}

export async function validateComputedField(
  datasetId: string,
  formulaExpr: string,
): Promise<{ valid: boolean; message: string }> {
  return await post<{ valid: boolean; message: string }>(`/api/admin/datasets/${datasetId}/computed-fields/validate`, {
    formulaExpr,
  });
}

export async function deleteComputedField(datasetId: string, fieldId: string): Promise<void> {
  return await del<void>(`/api/admin/datasets/${datasetId}/computed-fields/${fieldId}`);
}

// ---------------------------------------------------------------------------
// Analysis chart assets
// ---------------------------------------------------------------------------

export async function getAnalysisChartAssets(analysisTableId: string): Promise<AnalysisChartAsset[]> {
  return await get<AnalysisChartAsset[]>(`/api/admin/analysis-tables/${analysisTableId}/chart-assets`);
}
