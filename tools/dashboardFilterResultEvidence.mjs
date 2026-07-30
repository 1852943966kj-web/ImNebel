import { createHash } from 'node:crypto';

function stableValue(value) {
  if (Array.isArray(value)) return value.map(stableValue);
  if (!value || typeof value !== 'object') return value ?? null;
  return Object.fromEntries(
    Object.keys(value)
      .sort()
      .map((key) => [key, stableValue(value[key])]),
  );
}

function sha256(value) {
  return createHash('sha256').update(JSON.stringify(stableValue(value))).digest('hex');
}

function envelopeData(payload) {
  return payload && typeof payload === 'object' && payload.data && typeof payload.data === 'object'
    ? payload.data
    : payload || {};
}

function componentId(component) {
  return String(
    component?.componentId
      || component?.id
      || component?.componentCode
      || component?.chartId
      || '',
  ).trim();
}

function seriesProjection(series) {
  if (!series || typeof series !== 'object') return series ?? null;
  return {
    name: series.name ?? null,
    type: series.type ?? null,
    data: Array.isArray(series.data) ? series.data : null,
  };
}

function componentProjection(component) {
  return {
    total: component?.total ?? null,
    rows: Array.isArray(component?.rows) ? component.rows : null,
    categories: Array.isArray(component?.categories) ? component.categories : null,
    series: Array.isArray(component?.series) ? component.series.map(seriesProjection) : null,
    value: component?.value ?? null,
    metrics: component?.metrics ?? null,
  };
}

export function summarizeDashboardFilterResult(payload, requestedComponentIds = []) {
  const root = envelopeData(payload);
  const byId = new Map((Array.isArray(root.components) ? root.components : []).map((component) => [
    componentId(component),
    component,
  ]));
  const ids = [...new Set((requestedComponentIds || []).map(String).filter(Boolean))].sort();
  const components = ids.map((id) => {
    const component = byId.get(id);
    if (!component) {
      return {
        componentId: id,
        missing: true,
        sourceRevision: null,
        sourceFingerprint: null,
        dataRevision: null,
        permissionRevision: null,
        rowCount: null,
        categoryCount: null,
        seriesLengths: [],
        dataHash: null,
      };
    }
    const projection = componentProjection(component);
    return {
      componentId: id,
      missing: false,
      sourceRevision: component.sourceRevision ?? component.definitionRevision ?? null,
      sourceFingerprint: component.definitionFingerprint ?? component.sourceFingerprint ?? null,
      dataFingerprint: component.sourceFingerprint ?? component.dataFingerprint ?? null,
      dataRevision: component.dataRevision ?? null,
      permissionRevision: component.permissionRevision ?? null,
      rowCount: Array.isArray(component.rows) ? component.rows.length : null,
      categoryCount: Array.isArray(component.categories) ? component.categories.length : null,
      seriesLengths: Array.isArray(component.series)
        ? component.series.map((series) => Array.isArray(series?.data) ? series.data.length : 0)
        : [],
      error: component.error ?? null,
      preview: {
        rows: Array.isArray(projection.rows) ? stableValue(projection.rows.slice(0, 3)) : null,
        categories: Array.isArray(projection.categories) ? stableValue(projection.categories.slice(0, 10)) : null,
        series: Array.isArray(projection.series)
          ? projection.series.map((series) => ({
              name: series?.name ?? null,
              type: series?.type ?? null,
              data: Array.isArray(series?.data) ? stableValue(series.data.slice(0, 10)) : null,
            }))
          : null,
        value: stableValue(projection.value),
        metrics: stableValue(projection.metrics),
        total: projection.total,
      },
      dataHash: sha256(projection),
    };
  });
  const revision = {
      dashboardId: root.dashboardId == null ? null : String(root.dashboardId),
      publishRevision: root.publishRevision == null ? null : String(root.publishRevision),
      dashboardConfigRevision: root.dashboardConfigRevision == null ? null : String(root.dashboardConfigRevision),
      dataRevision: root.dataRevision == null ? null : String(root.dataRevision),
      permissionRevision: root.permissionRevision == null ? null : String(root.permissionRevision),
  };
  return {
    revision,
    components,
    resultSignature: sha256({
      revision: {
        dashboardId: revision.dashboardId,
        dashboardConfigRevision: revision.dashboardConfigRevision,
        dataRevision: revision.dataRevision,
        permissionRevision: revision.permissionRevision,
      },
      components: components.map((component) => ({
        componentId: component.componentId,
        missing: component.missing,
        sourceRevision: component.sourceRevision,
        sourceFingerprint: component.sourceFingerprint,
        dataFingerprint: component.dataFingerprint,
        dataRevision: component.dataRevision,
        permissionRevision: component.permissionRevision,
        dataHash: component.dataHash,
      })),
    }),
  };
}
