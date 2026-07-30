import { isDeepStrictEqual } from 'node:util';

const SURFACE_NAMES = ['editor', 'admin-preview', 'portal'];
const CATEGORY_ALIGNED_CHART_TYPES = new Set(['bar', 'horizontalBar', 'line', 'area', 'combo']);
const GAUGE_CHART_TYPES = new Set(['gauge', 'gaugeFull']);
const CHART_FIELDS = [
  'signature',
  'chartType',
  'categories',
  'seriesNames',
  'seriesIds',
  'seriesTypes',
  'seriesLengths',
  'seriesData',
  'gaugeProjection',
  'categoryWindow',
  'labelLayoutApplicable',
  'logicalWidth',
  'logicalHeight',
  'labelLayoutSignature',
  'labelLayoutComplete',
  'labelCount',
  'overlapCount',
  'guideCount',
  'guideByLabelId',
  'maximumVisibleCount',
  'windowMaximal',
  'nextLargerWindowComplete',
  'axisLabelRotation',
  'barGap',
  'barCategoryGap',
];
const CHART_SOURCE_FIELDS = [
  'chartType',
  'categories',
  'seriesNames',
  'seriesIds',
  'seriesTypes',
  'seriesLengths',
  'seriesData',
  'gaugeProjection',
  'barGap',
  'barCategoryGap',
];

function text(value) {
  return String(value ?? '').trim();
}

function runtimeMeasures(chartSpec) {
  const measures = Array.isArray(chartSpec?.measures) ? chartSpec.measures : [];
  const requestedIds = Array.isArray(chartSpec?.encodings?.y) && chartSpec.encodings.y.length > 0
    ? chartSpec.encodings.y.map(text)
    : measures.map((measure) => text(measure?.id));
  const byId = new Map();
  for (const measure of measures) {
    const id = text(measure?.id);
    if (!id) continue;
    const queue = byId.get(id) || [];
    queue.push(measure);
    byId.set(id, queue);
  }
  return requestedIds
    .map((id) => byId.get(id)?.shift())
    .filter(Boolean);
}

function measureSeriesIds(measures) {
  const idCounts = new Map();
  for (const measure of measures) {
    const id = text(measure?.id);
    if (id) idCounts.set(id, (idCounts.get(id) || 0) + 1);
  }
  const occurrences = new Map();
  return measures.map((measure) => {
    const id = text(measure?.id);
    const field = measure?.kind === 'ratio' ? id : text(measure?.field);
    const aggregation = measure?.kind === 'ratio' ? 'RATIO' : text(measure?.aggregation) || 'SUM';
    const kind = measure?.kind === 'ratio' ? 'ratio' : 'value';
    const base = id && idCounts.get(id) === 1
      ? `measure:${encodeURIComponent(id)}`
      : id
        ? ['measure:duplicate', id, field, aggregation, kind].map((part, index) => (
            index === 0 ? part : encodeURIComponent(part)
          )).join(':')
        : ['measure:fallback', field, aggregation, kind].map((part, index) => (
            index === 0 ? part : encodeURIComponent(part)
          )).join(':');
    const occurrence = (occurrences.get(base) || 0) + 1;
    occurrences.set(base, occurrence);
    return occurrence === 1 ? base : `${base}:${occurrence}`;
  });
}

function sourceDatumValue(series) {
  const datum = Array.isArray(series?.data) ? series.data[0] : undefined;
  const value = datum && typeof datum === 'object' && !Array.isArray(datum)
    && Object.prototype.hasOwnProperty.call(datum, 'value')
    ? datum.value
    : datum;
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : 0;
}

function normalizedSourceSeriesData(series) {
  return (Array.isArray(series) ? series : []).map((item) => (
    Array.isArray(item?.data)
      ? item.data.map((datum) => (
          datum && typeof datum === 'object' && !Array.isArray(datum)
            && Object.prototype.hasOwnProperty.call(datum, 'value')
            ? datum.value
            : datum
        ))
      : []
  ));
}

function gaugeUnitFactor(unit) {
  const value = text(unit).toLowerCase();
  if (!value || ['none', 'auto', 'custom'].includes(value)) return 1;
  if (value === 'yi' || value === '亿' || value.includes('亿')) return 100_000_000;
  if (value === 'wan' || value === '万' || value.includes('万')) return 10_000;
  if (value === 'qian' || value === 'thousand' || value === '千' || value.includes('千')) return 1_000;
  const numeric = Number(value);
  return Number.isFinite(numeric) && numeric > 0 ? numeric : 1;
}

function gaugeDisplayValue(value, format) {
  const decimals = Number.isFinite(Number(format?.decimalPlaces))
    ? Math.max(0, Math.min(6, Math.trunc(Number(format.decimalPlaces))))
    : 2;
  const factor = 10 ** decimals;
  return Math.round((Number(value) / gaugeUnitFactor(format?.unit)) * factor) / factor;
}

function gaugePercent(value, target) {
  if (!Number.isFinite(value) || !Number.isFinite(target) || target === 0) return null;
  return Math.round((value / target) * 100 * 1_000_000) / 1_000_000;
}

export function buildExpectedSeriesContract(sourceSeries, chartSpec) {
  const sourceItems = Array.isArray(sourceSeries) ? sourceSeries : [];
  const measures = runtimeMeasures(chartSpec);
  const ids = measureSeriesIds(measures);
  const unused = new Set(measures.map((_, index) => index));
  const matchedIndexes = sourceItems.map((series, sourceIndex) => {
    const sourceName = text(series?.name);
    let index = measures.findIndex((measure, candidateIndex) => (
      unused.has(candidateIndex) && text(measure?.id) === sourceName
    ));
    if (index < 0) {
      index = measures.findIndex((measure, candidateIndex) => (
        unused.has(candidateIndex)
        && measure?.kind !== 'ratio'
        && text(measure?.field) === sourceName
      ));
    }
    if (index < 0 && measures.length === sourceItems.length && unused.has(sourceIndex)) index = sourceIndex;
    if (index >= 0) unused.delete(index);
    return index;
  });
  const sourceSeriesNames = sourceItems.map((series) => text(series?.name));
  const mappedSeriesNames = matchedIndexes.map((index, sourceIndex) => {
      const measure = measures[index];
      return text(measure?.displayName)
        || (measure?.kind === 'ratio' ? text(measure?.id) : text(measure?.field))
        || text(sourceItems[sourceIndex]?.name);
    });
  const mappedSeriesIds = matchedIndexes.map((index) => index >= 0 ? ids[index] : '');
  if (!GAUGE_CHART_TYPES.has(text(chartSpec?.chartType))) {
    return {
      sourceSeriesNames,
      seriesNames: mappedSeriesNames,
      seriesIds: mappedSeriesIds,
    };
  }

  const valueMeasureIndex = measures.findIndex((measure) => text(measure?.id) === text(chartSpec?.encodings?.value));
  const targetMeasureIndex = measures.findIndex((measure) => text(measure?.id) === text(chartSpec?.encodings?.target));
  const valueSourceIndex = matchedIndexes.findIndex((index) => index === valueMeasureIndex);
  const targetSourceIndex = matchedIndexes.findIndex((index) => index === targetMeasureIndex);
  const valueMeasure = measures[valueMeasureIndex];
  const targetMeasure = measures[targetMeasureIndex];
  const rawValue = sourceDatumValue(sourceItems[valueSourceIndex]);
  const rawTarget = sourceDatumValue(sourceItems[targetSourceIndex]);
  const rawMax = rawTarget > 0 ? rawTarget : Math.max(rawValue * 1.5, 100);
  const displayValue = gaugeDisplayValue(rawValue, valueMeasure?.format);
  const displayMax = Math.max(gaugeDisplayValue(rawMax, valueMeasure?.format), displayValue, 1);
  const valueDisplayName = text(valueMeasure?.displayName)
    || (valueMeasure?.kind === 'ratio' ? text(valueMeasure?.id) : text(valueMeasure?.field));
  const targetDisplayName = text(targetMeasure?.displayName)
    || (targetMeasure?.kind === 'ratio' ? text(targetMeasure?.id) : text(targetMeasure?.field));
  const valueSeriesId = valueMeasureIndex >= 0 ? ids[valueMeasureIndex] : '';
  const targetSeriesId = targetMeasureIndex >= 0 ? ids[targetMeasureIndex] : '';
  return {
    categories: [],
    sourceSeriesNames,
    seriesNames: [valueDisplayName],
    seriesIds: [valueSeriesId],
    seriesData: [[displayValue]],
    gaugeProjection: {
      valueMeasureId: text(valueMeasure?.id),
      valueSeriesId,
      valueSourceName: sourceSeriesNames[valueSourceIndex] || '',
      valueDisplayName,
      targetMeasureId: text(targetMeasure?.id),
      targetSeriesId,
      targetSourceName: sourceSeriesNames[targetSourceIndex] || '',
      targetDisplayName,
      rawValue,
      rawTarget,
      rawMax,
      displayValue,
      displayMax,
      percent: gaugePercent(rawValue, rawTarget),
    },
  };
}

export function buildExpectedChartSource({ categories, sourceSeries, chartSpec }) {
  const seriesContract = buildExpectedSeriesContract(sourceSeries, chartSpec);
  return {
    categories: Array.isArray(seriesContract.categories)
      ? seriesContract.categories
      : Array.isArray(categories)
        ? categories.map(String)
        : [],
    ...seriesContract,
    seriesData: Array.isArray(seriesContract.seriesData)
      ? seriesContract.seriesData
      : normalizedSourceSeriesData(sourceSeries),
  };
}

function layoutMode(record) {
  return record?.layoutMode === 'adaptive' ? 'adaptive' : 'canvas';
}

function indexSurface(records, surfaceName, failures) {
  const indexed = new Map();
  for (const record of Array.isArray(records) ? records : []) {
    const componentId = String(record?.componentId || '').trim();
    if (!componentId) {
      failures.push(`${surfaceName} 存在缺少 componentId 的组件`);
      continue;
    }
    if (indexed.has(componentId)) {
      failures.push(`${surfaceName} 存在重复组件 ${componentId}`);
      continue;
    }
    indexed.set(componentId, record);
  }
  return indexed;
}

function validLogicalFrame(frame) {
  return frame
    && Number.isFinite(Number(frame.left))
    && Number.isFinite(Number(frame.top))
    && Number.isFinite(Number(frame.width))
    && Number.isFinite(Number(frame.height))
    && Number(frame.width) > 0
    && Number(frame.height) > 0;
}

function validateChartSignature(componentId, surfaceName, chart, failures) {
  const prefix = `${surfaceName} 组件 ${componentId}`;
  if (!String(chart?.signature || '').trim()) failures.push(`${prefix} signature 无效`);
  if (!String(chart?.chartType || '').trim()) failures.push(`${prefix} chartType 无效`);
  if (!Array.isArray(chart?.categories)) failures.push(`${prefix} categories 无效`);
  for (const field of ['seriesNames', 'seriesIds', 'seriesTypes', 'seriesLengths']) {
    if (!Array.isArray(chart?.[field]) || chart[field].length === 0) {
      failures.push(`${prefix} ${field} 无效`);
    }
  }
  const seriesCount = Array.isArray(chart?.seriesNames) ? chart.seriesNames.length : -1;
  if (Array.isArray(chart?.seriesTypes) && chart.seriesTypes.length !== seriesCount) {
    failures.push(`${prefix} seriesTypes 长度与 seriesNames 不一致`);
  }
  if (Array.isArray(chart?.seriesLengths)
    && (chart.seriesLengths.length !== seriesCount
      || chart.seriesLengths.some((length) => !Number.isInteger(Number(length)) || Number(length) < 0))) {
    failures.push(`${prefix} seriesLengths 无效`);
  }
  if (!Array.isArray(chart?.seriesData)
    || chart.seriesData.length !== seriesCount
    || chart.seriesData.some((series) => !Array.isArray(series))) {
    failures.push(`${prefix} seriesData 无效`);
  }
  if (CATEGORY_ALIGNED_CHART_TYPES.has(String(chart?.chartType || ''))
    && Array.isArray(chart?.categories)
    && Array.isArray(chart?.seriesLengths)
    && chart.seriesLengths.some((length) => Number(length) !== chart.categories.length)) {
    failures.push(`${prefix} seriesLengths 必须与 categories.length 一致`);
  }
  if (!Number.isFinite(Number(chart?.axisLabelRotation))) {
    failures.push(`${prefix} axisLabelRotation 无效`);
  }
  const window = chart?.categoryWindow;
  if (window !== null && (
    window?.present !== true
    || !Number.isFinite(Number(window?.startValue))
    || !Number.isFinite(Number(window?.endValue))
    || !['horizontal', 'vertical'].includes(window?.orient)
  )) {
    failures.push(`${prefix} categoryWindow 无效`);
  }
  if (typeof chart?.labelLayoutApplicable !== 'boolean') {
    failures.push(`${prefix} labelLayoutApplicable 无效`);
  }
  if (GAUGE_CHART_TYPES.has(String(chart?.chartType || ''))
    && (!chart?.gaugeProjection || typeof chart.gaugeProjection !== 'object')) {
    failures.push(`${prefix} gaugeProjection 无效`);
  }
  if (chart?.labelLayoutApplicable === true) {
    for (const field of ['logicalWidth', 'logicalHeight']) {
      if (!Number.isFinite(Number(chart?.[field])) || Number(chart[field]) <= 0) {
        failures.push(`${prefix} ${field} 无效`);
      }
    }
    if (!String(chart.labelLayoutSignature || '').trim()) failures.push(`${prefix} labelLayoutSignature 无效`);
    if (chart.labelLayoutComplete !== true) failures.push(`${prefix} labelLayoutComplete 必须为 true`);
    for (const field of ['labelCount', 'overlapCount', 'guideCount', 'maximumVisibleCount']) {
      if (!Number.isInteger(Number(chart?.[field])) || Number(chart[field]) < 0) {
        failures.push(`${prefix} ${field} 无效`);
      }
    }
    if (Number(chart.overlapCount) !== 0) failures.push(`${prefix} overlapCount 必须为 0`);
    if (chart.windowMaximal !== true) failures.push(`${prefix} windowMaximal 必须为 true`);
    if (!chart.guideByLabelId || typeof chart.guideByLabelId !== 'object' || Array.isArray(chart.guideByLabelId)) {
      failures.push(`${prefix} guideByLabelId 无效`);
    }
  }
}

export function compareDashboardSurfaceParity(surfaces, options = {}) {
  const failures = [];
  const expectedChartIds = new Set((options.expectedChartIds || []).map(String));
  const expectedChartSources = options.expectedChartSources || {};
  const indexed = Object.fromEntries(SURFACE_NAMES.map((surfaceName) => [
    surfaceName,
    indexSurface(surfaces?.[surfaceName], surfaceName, failures),
  ]));
  const componentIds = [...new Set(SURFACE_NAMES.flatMap((surfaceName) => [
    ...indexed[surfaceName].keys(),
  ]))].sort();
  const comparisons = [];

  for (const componentId of componentIds) {
    const records = Object.fromEntries(SURFACE_NAMES.map((surfaceName) => [
      surfaceName,
      indexed[surfaceName].get(componentId),
    ]));
    const missingSurfaces = SURFACE_NAMES.filter((surfaceName) => !records[surfaceName]);
    for (const surfaceName of missingSurfaces) {
      failures.push(`${surfaceName} 缺少组件 ${componentId}`);
    }
    if (missingSurfaces.length > 0) continue;

    const reference = records.editor;
    for (const surfaceName of SURFACE_NAMES) {
      const record = records[surfaceName];
      if (!validLogicalFrame(record.logicalFrame)) {
        failures.push(`${surfaceName} 组件 ${componentId} logicalFrame 无效`);
      }
      if (expectedChartIds.has(componentId) && !record.chart) {
        failures.push(`${surfaceName} 组件 ${componentId} 缺少图表签名`);
      }
      if (record.chart) validateChartSignature(componentId, surfaceName, record.chart, failures);
      const expectedSource = expectedChartSources[componentId];
      const chartType = String(record.chart?.chartType || '');
      if (record.chart && expectedSource
        && (CATEGORY_ALIGNED_CHART_TYPES.has(chartType) || GAUGE_CHART_TYPES.has(chartType))) {
        const expectedFields = GAUGE_CHART_TYPES.has(chartType)
          ? ['categories', 'seriesNames', 'seriesData', 'gaugeProjection']
          : ['categories', 'seriesNames', 'seriesData'];
        if (Array.isArray(expectedSource.seriesIds)) expectedFields.push('seriesIds');
        for (const field of expectedFields) {
          if (!isDeepStrictEqual(record.chart[field], expectedSource[field])) {
            failures.push(`${surfaceName} 组件 ${componentId} 的 ${field} 偏离原始后端结果`);
          }
        }
      }
    }
    for (const surfaceName of SURFACE_NAMES.slice(1)) {
      if (layoutMode(reference) === layoutMode(records[surfaceName])
        && !isDeepStrictEqual(reference.logicalFrame, records[surfaceName].logicalFrame)) {
        failures.push(`${componentId} 的 logicalFrame 在 editor 与 ${surfaceName} 不一致`);
      }
    }

    const chartPresence = SURFACE_NAMES.map((surfaceName) => Boolean(records[surfaceName].chart));
    if (chartPresence.some(Boolean) && !chartPresence.every(Boolean)) {
      failures.push(`${componentId} 的图表运行时证据在三端不完整`);
    } else if (chartPresence.every(Boolean)) {
      for (const surfaceName of SURFACE_NAMES.slice(1)) {
        const fields = layoutMode(reference) === layoutMode(records[surfaceName])
          ? CHART_FIELDS
          : CHART_SOURCE_FIELDS;
        for (const field of fields) {
          if (!isDeepStrictEqual(reference.chart[field], records[surfaceName].chart[field])) {
            failures.push(`${componentId} 的 ${field} 在 editor 与 ${surfaceName} 不一致`);
          }
        }
      }
    }

    comparisons.push({ componentId, records });
  }

  return { comparisons, failures };
}
