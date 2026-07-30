import { isDeepStrictEqual } from 'node:util';
import { barVisualOverridesFromViewConfig } from '../packages/schemas/src/chart-bar-visual.ts';
import { DENSITY_CATEGORY_COUNTS } from './chartGeometrySurfaceMatrix.mjs';

const SOURCE_CHAIN_FIELDS = [
  'chartType',
  'categories',
  'seriesNames',
  'seriesTypes',
  'seriesLengths',
];

const BAR_GEOMETRY_FIELDS = [
  'barGap',
  'barCategoryGap',
];

const SAME_FRAME_GEOMETRY_FIELDS = [
  'signature',
  ...SOURCE_CHAIN_FIELDS,
  ...BAR_GEOMETRY_FIELDS,
  'categoryWindow',
  'axisLabelRotation',
  'logicalWidth',
  'logicalHeight',
  'labelLayoutSignature',
  'labelLayoutApplicable',
  'labelLayoutComplete',
  'labelCount',
  'overlapCount',
  'guideCount',
  'guideByLabelId',
  'maximumVisibleCount',
  'windowMaximal',
  'nextLargerWindowComplete',
];

const ADAPTIVE_LABEL_GEOMETRY_FIELDS = [
  'signature',
  'categoryWindow',
  'axisLabelRotation',
  'logicalWidth',
  'logicalHeight',
  'labelLayoutSignature',
  'labelLayoutComplete',
  'labelCount',
  'overlapCount',
  'guideCount',
  'guideByLabelId',
  'nextLargerWindowComplete',
];

const BAR_GEOMETRY_OVERRIDE_KEYS = {
  barGap: 'seriesGapPercent',
  barCategoryGap: 'categoryGapPercent',
};

const BAR_GEOMETRY_VIEW_CONFIG_KEYS = {
  barGap: 'barGap',
  barCategoryGap: 'barCategoryGap',
};

const TRUSTED_BAR_OVERRIDE_SOURCES = new Set([
  'dashboardOverrides.visual.bar',
  'dashboardVisualOverrides.bar',
]);

function matrixRecord(
  surfaceRole,
  categoryCount,
  source,
  componentId,
  descriptor = null,
  dashboardBarOverrideEvidence = null,
) {
  const chart = source.chart || {};
  const categoryLength = Array.isArray(chart.categories) ? chart.categories.length : 0;
  const seriesLengths = Array.isArray(chart.seriesLengths) ? chart.seriesLengths : [];
  return {
    surface: `actual-${surfaceRole}-${categoryCount}`,
    surfaceRole,
    densityCategoryCount: categoryCount,
    componentId,
    layoutMode: source.layoutMode === 'adaptive' ? 'adaptive' : 'canvas',
    analysisTableId: source.analysisTableId || null,
    stepIndex: source.stepIndex ?? null,
    signature: chart.signature,
    chartType: chart.chartType,
    sourceRowCount: Math.max(categoryLength, ...seriesLengths, 0),
    sourceCategoryCount: categoryLength,
    axisCategoryCount: categoryLength,
    categories: chart.categories,
    seriesNames: chart.seriesNames,
    seriesTypes: chart.seriesTypes,
    seriesLengths: chart.seriesLengths,
    categoryWindow: chart.categoryWindow,
    axisLabelRotation: chart.axisLabelRotation,
    barGap: chart.barGap,
    barCategoryGap: chart.barCategoryGap,
    logicalWidth: chart.logicalWidth,
    logicalHeight: chart.logicalHeight,
    labelLayoutSignature: chart.labelLayoutSignature,
    labelLayoutApplicable: chart.labelLayoutApplicable,
    labelLayoutComplete: chart.labelLayoutComplete,
    labelCount: chart.labelCount,
    overlapCount: chart.overlapCount,
    guideCount: chart.guideCount,
    guideByLabelId: chart.guideByLabelId,
    maximumVisibleCount: chart.maximumVisibleCount,
    windowMaximal: chart.windowMaximal,
    nextLargerWindowComplete: chart.nextLargerWindowComplete,
    dashboardBarOverrides: descriptor?.dashboardBarOverrides || null,
    dashboardBarOverrideSource: descriptor?.dashboardBarOverrideSource || null,
    dashboardBarOverrideEvidence,
  };
}

function normalizedBarGeometryPercent(field, value) {
  const overrideKey = BAR_GEOMETRY_OVERRIDE_KEYS[field];
  const viewConfigKey = BAR_GEOMETRY_VIEW_CONFIG_KEYS[field];
  if (!overrideKey || !viewConfigKey) return undefined;
  return barVisualOverridesFromViewConfig({ [viewConfigKey]: value })?.[overrideKey];
}

function resolveBarGeometryOverrideEvidence(descriptor, dashboardRecord, categoryCount, failures) {
  const overrides = descriptor?.dashboardBarOverrides;
  if (!overrides || typeof overrides !== 'object') return null;
  const source = String(descriptor?.dashboardBarOverrideSource || '').trim();
  const evidence = {};

  for (const field of BAR_GEOMETRY_FIELDS) {
    const overrideKey = BAR_GEOMETRY_OVERRIDE_KEYS[field];
    if (!Object.hasOwn(overrides, overrideKey)) continue;
    const rawValue = overrides[overrideKey];
    const normalizedValue = normalizedBarGeometryPercent(field, rawValue);
    const renderedValue = normalizedBarGeometryPercent(field, dashboardRecord?.[field]);
    const item = {
      source: source || null,
      rawValue,
      normalizedValue: normalizedValue ?? null,
      renderedValue: renderedValue ?? null,
      applies: false,
    };
    evidence[field] = item;

    if (normalizedValue === undefined) {
      failures.push(`${categoryCount} 类目组件 ${dashboardRecord.componentId} 的 ${overrideKey} 是无效显式覆盖`);
      continue;
    }
    if (!TRUSTED_BAR_OVERRIDE_SOURCES.has(source)) {
      failures.push(`${categoryCount} 类目组件 ${dashboardRecord.componentId} 的 ${overrideKey} 覆盖来源不受信`);
      continue;
    }
    const barSeriesCount = Array.isArray(dashboardRecord?.seriesTypes)
      ? dashboardRecord.seriesTypes.filter((type) => type === 'bar').length
      : 0;
    if (field === 'barGap' && barSeriesCount < 2) {
      item.inactiveReason = 'fewer-than-two-bar-series';
      continue;
    }
    if (renderedValue === undefined || renderedValue !== normalizedValue) {
      failures.push(`${categoryCount} 类目组件 ${dashboardRecord.componentId} 的 ${overrideKey} 覆盖值与最终 ${field} 不一致`);
      continue;
    }
    item.applies = true;
  }

  return Object.keys(evidence).length > 0 ? evidence : null;
}

function validateActualRecord(record, categoryCount, surfaceRole, failures) {
  const prefix = `${categoryCount} 类目的 ${surfaceRole}`;
  if (!String(record?.signature || '').trim()) failures.push(`${prefix} signature 无效`);
  if (!String(record?.chartType || '').trim()) failures.push(`${prefix} chartType 无效`);
  for (const field of ['sourceRowCount', 'sourceCategoryCount', 'axisCategoryCount']) {
    if (Number(record?.[field]) !== categoryCount) {
      failures.push(`${prefix} ${field} 必须为 ${categoryCount}，实际 ${record?.[field]}`);
    }
  }
  if (!Array.isArray(record?.categories) || record.categories.length !== categoryCount) {
    failures.push(`${prefix} categories.length 必须为 ${categoryCount}`);
  }
  if (!Array.isArray(record?.seriesNames) || record.seriesNames.length === 0) {
    failures.push(`${prefix} seriesNames 无效`);
  }
  if (!Array.isArray(record?.seriesTypes) || record.seriesTypes.length !== record.seriesNames?.length) {
    failures.push(`${prefix} seriesTypes 无效`);
  }
  if (!Array.isArray(record?.seriesLengths)
    || record.seriesLengths.length !== record.seriesNames?.length
    || record.seriesLengths.some((length) => Number(length) !== categoryCount)) {
    failures.push(`${prefix} seriesLengths 必须全部为 ${categoryCount}`);
  }
  if (!Object.hasOwn(record || {}, 'categoryWindow')) failures.push(`${prefix} categoryWindow 缺失`);
  if (!Number.isFinite(Number(record?.axisLabelRotation))) failures.push(`${prefix} axisLabelRotation 无效`);
  for (const field of ['barGap', 'barCategoryGap']) {
    if (record?.[field] === null || record?.[field] === undefined) failures.push(`${prefix} ${field} 缺失`);
  }
  if (typeof record?.labelLayoutApplicable !== 'boolean') failures.push(`${prefix} labelLayoutApplicable 无效`);
  const window = record?.categoryWindow;
  if (window) {
    const startValue = Number(window.startValue);
    const endValue = Number(window.endValue);
    if (startValue < 0 || endValue < startValue || endValue >= categoryCount) {
      failures.push(`${prefix} categoryWindow 超出类目边界`);
    }
  }
  if (record?.labelLayoutApplicable === true) {
    for (const field of ['logicalWidth', 'logicalHeight']) {
      if (!Number.isFinite(Number(record?.[field])) || Number(record[field]) <= 0) failures.push(`${prefix} ${field} 无效`);
    }
    if (!String(record?.labelLayoutSignature || '').trim()) failures.push(`${prefix} labelLayoutSignature 无效`);
    if (record?.labelLayoutComplete !== true) failures.push(`${prefix} labelLayoutComplete 必须为 true`);
    for (const field of ['labelCount', 'overlapCount', 'guideCount', 'maximumVisibleCount']) {
      if (!Number.isInteger(Number(record?.[field])) || Number(record[field]) < 0) failures.push(`${prefix} ${field} 无效`);
    }
    if (Number(record?.overlapCount) !== 0) failures.push(`${prefix} overlapCount 必须为 0`);
    if (!record?.guideByLabelId || typeof record.guideByLabelId !== 'object' || Array.isArray(record.guideByLabelId)) {
      failures.push(`${prefix} guideByLabelId 无效`);
    }
    if (record?.windowMaximal !== true) failures.push(`${prefix} windowMaximal 必须为 true`);
    const visibleCount = window ? Number(window.endValue) - Number(window.startValue) + 1 : categoryCount;
    if (Number(record?.maximumVisibleCount) !== visibleCount) {
      failures.push(`${prefix} maximumVisibleCount 必须等于当前可见窗口 ${visibleCount}`);
    }
  }
}

function compareFields(reference, candidate, fields, context, failures) {
  for (const field of fields) {
    if (!isDeepStrictEqual(reference?.[field], candidate?.[field])) {
      failures.push(`${context} 的 ${field} 不一致`);
    }
  }
}

export function buildDashboardThreeChainDensityEvidence({
  dashboardRecords,
  portalRecords,
  analysisRecords,
  chartComponents,
}) {
  const failures = [];
  const records = [];
  const portalById = new Map((portalRecords || []).map((record) => [record.componentId, record]));
  const componentById = new Map((chartComponents || []).map((component) => [component.id, component]));

  for (const categoryCount of DENSITY_CATEGORY_COUNTS) {
    const dashboardMatches = (dashboardRecords || []).filter((record) => (
      Array.isArray(record?.chart?.categories)
      && record.chart.categories.length === categoryCount
    ));
    if (dashboardMatches.length !== 1) {
      failures.push(`${categoryCount} 类目必须且只能匹配一个真实 dashboard-editor 图表，实际 ${dashboardMatches.length}`);
      continue;
    }
    const dashboard = dashboardMatches[0];
    const descriptor = componentById.get(dashboard.componentId);
    const analysisTableId = String(descriptor?.analysisTableId || '').trim();
    const analysisStepId = String(descriptor?.analysisStepId || '').trim();
    if (!analysisTableId) {
      failures.push(`${categoryCount} 类目组件 ${dashboard.componentId} 缺少 analysisTableId`);
      continue;
    }
    const portal = portalById.get(dashboard.componentId);
    if (!portal) {
      failures.push(`${categoryCount} 类目组件 ${dashboard.componentId} 缺少真实 portal 记录`);
      continue;
    }
    const analysisMatches = (analysisRecords || []).filter((record) => (
      String(record?.analysisTableId || '') === analysisTableId
      && (!analysisStepId || String(record?.analysisStepId || '') === analysisStepId)
      && record?.chart?.chartType === dashboard.chart.chartType
      && Array.isArray(record?.chart?.categories)
      && record.chart.categories.length === categoryCount
    ));
    if (analysisMatches.length !== 1) {
      failures.push(`${categoryCount} 类目必须且只能匹配一个真实 analysis-editor 图表，实际 ${analysisMatches.length}`);
      continue;
    }

    const dashboardRecord = matrixRecord(
      'dashboard-editor',
      categoryCount,
      dashboard,
      dashboard.componentId,
      descriptor,
    );
    const analysisRecord = matrixRecord('analysis-editor', categoryCount, analysisMatches[0], dashboard.componentId);
    const dashboardBarOverrideEvidence = resolveBarGeometryOverrideEvidence(
      descriptor,
      dashboardRecord,
      categoryCount,
      failures,
    );
    dashboardRecord.dashboardBarOverrideEvidence = dashboardBarOverrideEvidence;
    const portalRecord = matrixRecord(
      'portal-dashboard',
      categoryCount,
      portal,
      dashboard.componentId,
      descriptor,
      dashboardBarOverrideEvidence,
    );
    records.push(dashboardRecord, analysisRecord, portalRecord);

    validateActualRecord(dashboardRecord, categoryCount, 'dashboard-editor', failures);
    validateActualRecord(analysisRecord, categoryCount, 'analysis-editor', failures);
    validateActualRecord(portalRecord, categoryCount, 'portal-dashboard', failures);
    const portalComparisonFields = dashboardRecord.layoutMode === 'canvas'
      && portalRecord.layoutMode === 'canvas'
      ? SAME_FRAME_GEOMETRY_FIELDS
      : [...SOURCE_CHAIN_FIELDS, ...BAR_GEOMETRY_FIELDS];
    compareFields(
      dashboardRecord,
      portalRecord,
      portalComparisonFields,
      `${categoryCount} 类目的 dashboard-editor 与 portal-dashboard`,
      failures,
    );
    compareFields(
      dashboardRecord,
      analysisRecord,
      [
        ...SOURCE_CHAIN_FIELDS,
        ...BAR_GEOMETRY_FIELDS.filter((field) => !dashboardBarOverrideEvidence?.[field]?.applies),
      ],
      `${categoryCount} 类目的 dashboard-editor 与 analysis-editor`,
      failures,
    );
    const sameLogicalSize = dashboardRecord.labelLayoutApplicable === true
      && analysisRecord.labelLayoutApplicable === true
      && Number(dashboardRecord.logicalWidth) > 0
      && Number(dashboardRecord.logicalHeight) > 0
      && dashboardRecord.logicalWidth === analysisRecord.logicalWidth
      && dashboardRecord.logicalHeight === analysisRecord.logicalHeight;
    const hasAppliedDashboardGeometryOverride = Object.values(dashboardBarOverrideEvidence || {})
      .some((item) => item?.applies === true);
    if (sameLogicalSize && !hasAppliedDashboardGeometryOverride) {
      compareFields(
        dashboardRecord,
        analysisRecord,
        ADAPTIVE_LABEL_GEOMETRY_FIELDS,
        `${categoryCount} 类目的同逻辑尺寸 dashboard-editor 与 analysis-editor`,
        failures,
      );
    }
  }

  return { records, failures };
}
