import { buildChartQueryCacheKey, collectUpstreamCoverage, decideBatchAdmission, makeUpstreamCacheKey } from './analysis-cache-policy';

describe('analysis cache policy', () => {
  it.each([
    [{ componentCount: 1, fieldCount: 4, estimatedRows: 100, estimatedBytes: 1024 }, 'component-count'],
    [{ componentCount: 2, fieldCount: 65, estimatedRows: 100, estimatedBytes: 1024 }, 'field-count'],
    [{ componentCount: 2, fieldCount: 4, estimatedRows: 1_000_001, estimatedBytes: 1024 }, 'estimated-rows'],
    [{ componentCount: 2, fieldCount: 4, estimatedRows: 100, estimatedBytes: 256 * 1024 * 1024 + 1 }, 'estimated-bytes'],
  ])('rejects boundary by %s', (estimate, reason) => expect(decideBatchAdmission(estimate)).toEqual({ admitted: false, reason }));

  it('collects filters, mappings, drill, sort and dedupe coverage', () => {
    expect(collectUpstreamCoverage([{ fields: ['detail'], dimensions: [{ field: 'region' }], measures: [{ field: 'amount', numeratorField: 'sales', denominatorField: 'orders' }], filters: [{ field: 'year' }], cacheFields: ['mapped_region', 'drill_city'], orderBy: [{ field: 'amount' }], dedupeFields: ['order_id'] }]))
      .toEqual(new Set(['detail', 'region', 'amount', 'sales', 'orders', 'year', 'mapped_region', 'drill_city', 'order_id']));
  });

  it('isolates effective permission material', () => {
    const base = { analysisTableId: 'a1', inputNodeId: 'out', physicalSource: 'sales', analysisSetFingerprint: 'a:7', dataRevision: '42', permissionRevision: '9', flowFingerprint: 'f:3', rowPredicateSql: 'dept=$1', fieldRuleFingerprint: 'fields:x', dataRuleMode: 'inherit' };
    expect(makeUpstreamCacheKey({ ...base, rowPredicateParams: ['east'] })).toBe(makeUpstreamCacheKey({ ...base, rowPredicateParams: ['east'] }));
    expect(makeUpstreamCacheKey({ ...base, rowPredicateParams: ['east'] })).not.toBe(makeUpstreamCacheKey({ ...base, rowPredicateParams: ['west'] }));
  });

  it('builds stable chart query cache keys with source, data, permission and user scope revisions', () => {
    const base = {
      analysisTableId: 'analysis_tmall_sales',
      inputNodeId: 'node_sales_daily',
      chartAssetId: 'chart_region_rank',
      queryPlanFingerprint: 'qp_1',
      filterFingerprint: 'filters_region_east',
      sourceRevision: 'source_12',
      dataRevision: 'data_12',
      permissionRevision: 'permission_7',
      userScopeFingerprint: 'role_admin',
    };
    expect(buildChartQueryCacheKey(base)).toBe(buildChartQueryCacheKey({
      userScopeFingerprint: 'role_admin',
      permissionRevision: 'permission_7',
      dataRevision: 'data_12',
      sourceRevision: 'source_12',
      filterFingerprint: 'filters_region_east',
      queryPlanFingerprint: 'qp_1',
      chartAssetId: 'chart_region_rank',
      inputNodeId: 'node_sales_daily',
      analysisTableId: 'analysis_tmall_sales',
    }));
    expect(buildChartQueryCacheKey(base)).not.toBe(buildChartQueryCacheKey({ ...base, permissionRevision: 'permission_8' }));
    expect(buildChartQueryCacheKey(base)).not.toBe(buildChartQueryCacheKey({ ...base, userScopeFingerprint: 'role_viewer' }));
  });
});
