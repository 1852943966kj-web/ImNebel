import { ref } from 'vue';
import { defineStore } from 'pinia';
import { queryDataset, getDatasetFields, getFullData, getDatasetStats } from '@/services/dataCenter';
import { queryAnalysisData } from '@/services/dashboardCenter';
import type { DatasetQueryPayload, DatasetQueryResult } from '@/types/data-center';

interface CachedDataset {
  datasetId: string;
  tableName: string;
  rowCount: number;
  loadedAt: number;
  fieldMap: Map<string, string>;
}

interface QueryCacheEntry {
  key: string;
  result: DatasetQueryResult;
  cachedAt: number;
}

export const useDatasetEngine = defineStore('datasetEngine', () => {
  const datasetMeta = ref<Map<string, CachedDataset>>(new Map());
  const queryCache = ref<Map<string, QueryCacheEntry>>(new Map());
  const loading = ref(false);
  const error = ref<string | null>(null);

  async function loadDataset(datasetId: string, tableName?: string): Promise<{ totalRows: number; isLocal: boolean }> {
    const cacheKey = `${datasetId}:${tableName || '_default'}`;
    const cached = datasetMeta.value.get(cacheKey);
    if (cached && Date.now() - cached.loadedAt < 5 * 60 * 1000) {
      return { totalRows: cached.rowCount, isLocal: true };
    }
    loading.value = true;
    error.value = null;
    try {
      let fieldMap = new Map<string, string>();
      try {
        const fields = await getDatasetFields(datasetId);
        fieldMap = new Map(fields.filter(f => f.businessFieldCode && f.physicalFieldName).map(f => [f.businessFieldCode, f.physicalFieldName]));
      } catch { /* ignore */ }
      let rowCount = 0;
      try { const stats = await getDatasetStats(datasetId, tableName); rowCount = stats.rowCount; } catch { /* ignore */ }
      datasetMeta.value.set(cacheKey, { datasetId, tableName: tableName || '', rowCount, loadedAt: Date.now(), fieldMap });
      return { totalRows: rowCount, isLocal: true };
    } catch (e: any) { error.value = e?.message || '加载数据集失败'; throw e; }
    finally { loading.value = false; }
  }

  async function query(datasetId: string, payload: DatasetQueryPayload & { analysisTableId?: string }): Promise<DatasetQueryResult> {
    // Route through analysis table if specified
    if (payload.analysisTableId) {
      const result = await queryAnalysisData(payload.analysisTableId, {
        tableName: payload.tableName,
        dimensions: payload.dimensions || [],
        measures: payload.measures || [],
        filters: payload.filters || [],
        orderBy: (payload as any).orderBy || [],
        limit: payload.limit || 500,
        inputNodeId: (payload as any).inputNodeId || undefined,
        chartInputNodeId: (payload as any).chartInputNodeId || undefined,
      });
      return { ...result, datasetId };
    }
    const tableName = payload.tableName || undefined;
    const cacheKey = datasetId + ':' + (tableName || '_default');
    if (!datasetMeta.value.has(cacheKey)) await loadDataset(datasetId, tableName);
    const queryFp = JSON.stringify({ d: datasetId, t: tableName, ...payload });
    const qCached = queryCache.value.get(queryFp);
    if (qCached && Date.now() - qCached.cachedAt < 30_000) return qCached.result;
    const result = await queryDataset(datasetId, payload);
    queryCache.value.set(queryFp, { key: queryFp, result, cachedAt: Date.now() });
    return result;
  }

  async function getRows(datasetId: string, tableName?: string, page = 1, pageSize = 500): Promise<{ rows: Array<Record<string, unknown>>; total: number }> {
    const result = await getFullData(datasetId, tableName, page, pageSize);
    return { rows: result.rows as any, total: result.total };
  }

  function getFieldMap(datasetId: string, tableName?: string): Map<string, string> {
    const cacheKey = `${datasetId}:${tableName || '_default'}`;
    return datasetMeta.value.get(cacheKey)?.fieldMap || new Map();
  }

  function invalidateCache(datasetId?: string) {
    if (datasetId) {
      for (const [key] of datasetMeta.value) { if (key.startsWith(datasetId + ':')) datasetMeta.value.delete(key); }
      for (const [key] of queryCache.value) { if (key.includes(datasetId)) queryCache.value.delete(key); }
    } else { datasetMeta.value.clear(); queryCache.value.clear(); }
  }

  return { datasetMeta, loading, error, loadDataset, query, getRows, getFieldMap, invalidateCache };
});
