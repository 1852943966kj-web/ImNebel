import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import * as echarts from 'echarts';
import { chromium } from 'playwright';
import { createDashboardFinalVisualQaGeometry } from './dashboardFinalVisualQaGeometry.mjs';

const apiBase = process.env.QA_API_BASE || 'http://localhost:3000';
const adminBase = process.env.QA_ADMIN_BASE || 'http://localhost:5173';
const portalBase = process.env.QA_PORTAL_BASE || 'http://localhost:5174';
const dashboardId = process.env.QA_DASHBOARD_ID || '20';
const outputDir = resolve(process.env.QA_OUTPUT_DIR || '.tmp/dashboard-final-qa');
const geometry = createDashboardFinalVisualQaGeometry();
const geometryFactorySource = createDashboardFinalVisualQaGeometry.toString();
const validatedMouseDragOrientations = new Set();
const adaptiveScenarioMatrix = [
  { type: 'bar', size: [720, 320], categories: 6, series: 2, expectedNavigator: false },
  { type: 'bar', size: [200, 150], categories: 21, series: 2, expectedNavigator: true },
  { type: 'combo', size: [200, 150], categories: 163, series: 3, expectedNavigator: true },
  { type: 'horizontalBar', size: [360, 240], categories: 12, series: 1, expectedNavigator: false },
  { type: 'horizontalBar', size: [100, 100], categories: 163, series: 1, expectedNavigator: true },
  { type: 'pie', size: [160, 160], categories: 8, series: 1, expectedNavigator: false },
  { type: 'gaugeFull', size: [160, 160], categories: 1, series: 1, expectedNavigator: false },
  { type: 'bar', size: [320, 220], categories: 0, series: 2, expectedNavigator: false },
];

function scenarioChartConfig(scenario) {
  const measures = Array.from({ length: scenario.series }, (_, index) => ({
    field: `value_${index + 1}`,
    displayName: `指标${index + 1}`,
    aggregation: 'SUM',
    decimalPlaces: 0,
  }));
  if (scenario.type === 'combo') {
    return {
      chartType: scenario.type,
      xField: ['category'],
      yFields: measures,
      barMeasures: measures.slice(0, -1),
      lineMeasures: measures.slice(-1),
    };
  }
  if (scenario.type === 'gaugeFull') {
    return {
      chartType: scenario.type,
      xField: [],
      yFields: [
        measures[0],
        { field: 'target', displayName: '目标', aggregation: 'SUM', decimalPlaces: 0 },
      ],
      gaugeDisplayMode: 'both',
    };
  }
  return {
    chartType: scenario.type,
    xField: ['category'],
    yFields: measures,
  };
}

function scenarioRows(scenario) {
  return Array.from({ length: scenario.categories }, (_, index) => ({
    category: `类目${index + 1}`,
    ...Object.fromEntries(Array.from({ length: scenario.series }, (__, seriesIndex) => (
      [`value_${seriesIndex + 1}`, (index + 1) * (seriesIndex + 2)]
    ))),
    target: Math.max(100, scenario.categories * 4),
  }));
}

async function runAdaptiveScenarioMatrix() {
  const runtimeOutfile = resolve(outputDir, 'adaptive-scenario-runtime.mjs');
  await build({
    entryPoints: ['apps/shared/chartConfig.ts'],
    outfile: runtimeOutfile,
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node20',
  });
  const { buildDashboardChartOption } = await import(
    `${pathToFileURL(runtimeOutfile).href}?v=${Date.now()}`
  );

  return adaptiveScenarioMatrix.map((scenario) => {
    const [width, height] = scenario.size;
    const option = buildDashboardChartOption({
      config: scenarioChartConfig(scenario),
      rows: scenarioRows(scenario),
      size: { width, height },
      renderScale: 1,
    });
    option.animation = false;
    const chart = echarts.init(null, null, { renderer: 'svg', ssr: true, width, height });
    try {
      chart.setOption(option, true);
      const navigatorOptions = (Array.isArray(option.dataZoom) ? option.dataZoom : [option.dataZoom])
        .filter(Boolean);
      assert.equal(
        navigatorOptions.length,
        scenario.expectedNavigator ? 1 : 0,
        `${scenario.type} ${width}x${height} 系统导航器数量不符合容量合同`,
      );
      const navigator = navigatorOptions[0] || null;
      if (navigator) {
        assert.equal(navigator.id, 'dashboard-category-navigator');
        assert.equal(navigator.type, 'slider');
        assert.equal(navigator.orient, scenario.type === 'horizontalBar' ? 'vertical' : 'horizontal');
        chart.dispatchAction({
          type: 'dataZoom',
          dataZoomId: navigator.id,
          startValue: scenario.categories - 1,
          endValue: scenario.categories - 1,
        });
      }

      const seriesModels = chart.getModel().getSeries();
      const rawSeriesCounts = seriesModels.map((model) => model.getRawData().count());
      const visibleRawIndexes = seriesModels.map((model) => {
        const data = model.getData();
        return Array.from({ length: data.count() }, (_, index) => data.getRawIndex(index));
      });
      assert.equal(seriesModels.length, scenario.series, `${scenario.type} 系列数量必须完整`);
      assert.equal(
        rawSeriesCounts.every((count) => count === scenario.categories),
        true,
        `${scenario.type} 原始系列点数必须与源类目数一致`,
      );
      if (navigator) {
        assert.equal(
          visibleRawIndexes.every((indexes) => indexes.includes(scenario.categories - 1)),
          true,
          `${scenario.type} 尾端窗口必须包含最后原始类目`,
        );
      }

      const categoryAxisData = scenario.type === 'horizontalBar'
        ? option.yAxis?.data
        : option.xAxis?.data;
      if (['bar', 'combo', 'horizontalBar'].includes(scenario.type)) {
        assert.equal(categoryAxisData?.length, scenario.categories, `${scenario.type} 类目轴不得被切片`);
      }
      const adaptiveMode = String(option.__dashboardAdaptiveMode || 'non-cartesian');
      if (['bar', 'combo', 'horizontalBar'].includes(scenario.type)) {
        assert.ok(['regular', 'compact', 'micro'].includes(adaptiveMode), `${scenario.type} 必须输出自适应模式`);
      }
      if (scenario.type === 'bar' && width === 720) assert.equal(adaptiveMode, 'regular');
      if (scenario.type === 'horizontalBar' && width === 100) assert.equal(adaptiveMode, 'micro');

      const svg = chart.renderToSVGString();
      const renderedElementCount = (svg.match(/<(?:path|rect|circle|text)\b/g) || []).length;
      assert.ok(renderedElementCount > 0, `${scenario.type} ${width}x${height} SVG 不能为空`);
      return {
        ...scenario,
        executed: true,
        adaptiveMode,
        navigator: navigator
          ? { id: navigator.id, type: navigator.type, orient: navigator.orient }
          : null,
        optionSeriesCounts: option.series.map((series) => series.data?.length || 0),
        rawSeriesCounts,
        visibleRawIndexes,
        resolvedBarGeometry: option.series.filter((series) => series.type === 'bar').map((series) => ({
          barWidth: series.barWidth ?? null,
          barMaxWidth: series.barMaxWidth ?? null,
          barGap: series.barGap ?? null,
          barCategoryGap: series.barCategoryGap ?? null,
        })),
        svgLength: svg.length,
        renderedElementCount,
      };
    } finally {
      chart.dispose();
    }
  });
}

async function runAdaptiveCapacitySequence() {
  const chartRuntimeOutfile = resolve(outputDir, 'adaptive-capacity-chart-runtime.mjs');
  const navigatorRuntimeOutfile = resolve(outputDir, 'adaptive-capacity-navigator-runtime.mjs');
  await build({
    entryPoints: ['apps/shared/chartConfig.ts'],
    outfile: chartRuntimeOutfile,
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node20',
  });
  await build({
    entryPoints: ['apps/shared/categoryNavigator.ts'],
    outfile: navigatorRuntimeOutfile,
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node20',
  });
  const { buildDashboardChartOption } = await import(
    `${pathToFileURL(chartRuntimeOutfile).href}?v=${Date.now()}`
  );
  const {
    applyCategoryNavigatorRuntimeOption,
    focusCategoryNavigatorWindow,
  } = await import(`${pathToFileURL(navigatorRuntimeOutfile).href}?v=${Date.now()}`);
  const categories = 24;
  const rows = Array.from({ length: categories }, (_, index) => ({
    category: `类目${index + 1}`,
    actual: 100 + index * 7,
    target: 130 + index * 5,
    rate: 60 + index,
  }));
  const config = {
    chartType: 'combo',
    xField: ['category'],
    barMeasures: [
      { field: 'actual', displayName: '实际值' },
      { field: 'target', displayName: '目标值' },
    ],
    lineMeasures: [{ field: 'rate', displayName: '完成率', unitSuffix: '%' }],
  };

  const renderStage = (name, size, previous) => {
    const rawOption = buildDashboardChartOption({ config, rows, size, renderScale: 1 });
    const option = applyCategoryNavigatorRuntimeOption(rawOption, previous);
    const navigator = (Array.isArray(option.dataZoom) ? option.dataZoom : [option.dataZoom])
      .filter(Boolean)
      .find((item) => item.id === 'dashboard-category-navigator') || null;
    const chart = echarts.init(null, null, {
      renderer: 'svg',
      ssr: true,
      width: size.width,
      height: size.height,
    });
    try {
      chart.setOption({ ...option, animation: false }, true);
      const svg = chart.renderToSVGString();
      const rawSeriesCounts = chart.getModel().getSeries().map((model) => model.getRawData().count());
      assert.equal(rawSeriesCounts.every((count) => count === categories), true, `${name} 不得裁剪源系列`);
      assert.ok(svg.length > 0, `${name} SSR SVG 不能为空`);
      return {
        name,
        size,
        navigator: navigator
          ? {
              startValue: Number(navigator.startValue),
              endValue: Number(navigator.endValue),
              visibleCount: Number(navigator.endValue) - Number(navigator.startValue) + 1,
            }
          : null,
        rawSeriesCounts,
        svgLength: svg.length,
        option,
      };
    } finally {
      chart.dispose();
    }
  };

  const wide = renderStage('wide', { width: 1920, height: 520 });
  assert.equal(wide.navigator, null, '宽容器容量覆盖全集时不得显示 slider');
  const compact = renderStage('compact', { width: 640, height: 320 });
  assert.ok(compact.navigator, '缩小后必须出现 slider');
  const focusValue = Math.floor(categories / 2);
  const focusedWindow = focusCategoryNavigatorWindow({
    option: compact.option,
    previous: {
      startValue: Math.max(0, focusValue - Math.floor((compact.navigator.visibleCount - 1) / 2)),
      endValue: Math.min(categories - 1, focusValue + Math.ceil((compact.navigator.visibleCount - 1) / 2)),
    },
    focusValue,
  });
  const focused = renderStage('focused', { width: 640, height: 320 }, focusedWindow);
  assert.ok(focused.navigator.startValue <= focusValue && focused.navigator.endValue >= focusValue);
  const smaller = renderStage('smaller', { width: 360, height: 240 }, focusedWindow);
  assert.ok(smaller.navigator.visibleCount <= focused.navigator.visibleCount);
  assert.ok(smaller.navigator.startValue <= focusValue && smaller.navigator.endValue >= focusValue);
  const retainedWindow = {
    startValue: smaller.navigator.startValue,
    endValue: smaller.navigator.endValue,
    focusValue,
  };
  const expanded = renderStage('expanded', { width: 1920, height: 520 }, retainedWindow);
  assert.equal(expanded.navigator, null, '放大到全集容量时 slider 必须消失');
  const restored = renderStage('restored', { width: 640, height: 320 }, retainedWindow);
  assert.ok(restored.navigator.startValue <= focusValue && restored.navigator.endValue >= focusValue);

  const parentRows = Array.from({ length: 163 }, (_, index) => ({
    category: `父画布仍无法容纳的超长类目-${index + 1}`,
    actual: index + 1,
    target: index + 2,
    rate: index + 3,
  }));
  const parentOption = buildDashboardChartOption({
    config,
    rows: parentRows,
    size: { width: 1200, height: 520 },
    renderScale: 1,
  });
  const parentNavigator = (Array.isArray(parentOption.dataZoom) ? parentOption.dataZoom : [parentOption.dataZoom])
    .filter(Boolean)
    .find((item) => item.id === 'dashboard-category-navigator') || null;
  assert.ok(parentNavigator, '父画布上限仍不足时 slider 必须持续存在');
  const parentLimited = {
    navigator: {
      startValue: Number(parentNavigator.startValue),
      endValue: Number(parentNavigator.endValue),
    },
    sourceCategoryCount: parentRows.length,
    rawSeriesCounts: parentOption.series.map((series) => series.data.length),
  };
  return {
    wide,
    compact,
    focused,
    smaller,
    expanded,
    restored,
    parentLimited,
  };
}

function unwrap(payload) {
  return payload?.data ?? payload;
}

async function apiJson(path, { method = 'GET', token, body, headers } = {}) {
  const response = await fetch(`${apiBase}${path}`, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...headers,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const responseText = await response.text();
  let responsePayload = {};
  try {
    responsePayload = responseText ? JSON.parse(responseText) : {};
  } catch {
    responsePayload = { raw: responseText.slice(0, 500) };
  }
  if (!response.ok) {
    throw new Error(`${method} ${path} failed: ${response.status} ${JSON.stringify(responsePayload)}`);
  }
  return unwrap(responsePayload);
}

async function login(username, password) {
  const result = await apiJson('/api/common/auth/login', {
    method: 'POST',
    body: { username, password },
  });
  assert.ok(result.accessToken, `${username} 登录必须返回 accessToken`);
  return result.accessToken;
}

async function launchBrowser() {
  try {
    return await chromium.launch({ headless: true });
  } catch (error) {
    if (process.platform !== 'win32') throw error;
    return chromium.launch({
      headless: true,
      executablePath: process.env.PLAYWRIGHT_CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    });
  }
}

function isIgnorableConsoleWarning(text) {
  return /Canvas2D: Multiple readback operations[\s\S]*willReadFrequently/.test(String(text || ''));
}

function observePage(page, name) {
  const evidence = {
    name,
    consoleErrors: [],
    consoleWarnings: [],
    failedApiResponses: [],
  };
  page.on('console', (message) => {
    if (message.type() === 'error') evidence.consoleErrors.push(message.text());
    if (message.type() === 'warning' && !isIgnorableConsoleWarning(message.text())) {
      evidence.consoleWarnings.push(message.text());
    }
  });
  page.on('response', (response) => {
    if (response.status() >= 400 && /\/api\//.test(response.url())) {
      evidence.failedApiResponses.push({ status: response.status(), url: response.url() });
    }
  });
  return evidence;
}

async function installToken(page, baseUrl, token) {
  await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
  await page.evaluate((value) => localStorage.setItem('accessToken', value), token);
}

async function waitForChart(page) {
  const chart = page.locator('.runtime-chart-echarts').first();
  await chart.waitFor({ state: 'visible', timeout: 60_000 });
  await page.waitForTimeout(800);
}

async function chartEvidence(page) {
  return page.evaluate(async (geometrySource) => {
    const geometry = (0, eval)(`(${geometrySource})`)();
    const resourceUrl = performance.getEntriesByType('resource')
      .map((entry) => entry.name)
      .find((name) => /\/echarts_core\.js(?:\?|$)/.test(name));
    if (!resourceUrl) throw new Error('未找到 ECharts 运行时资源');
    const { getInstanceByDom } = await import(resourceUrl);

    const groupTexts = (group, metrics) => {
      const texts = [];
      group?.traverse?.((item) => {
        const text = String(item?.style?.text || '').trim();
        if (!text || item.ignore || item.invisible) return;
        texts.push({
          text,
          ...geometry.toEvidenceRect(item, metrics),
        });
      });
      return texts;
    };

    const rectEvidence = (rect) => ({
      x: Math.round(rect.x * 100) / 100,
      y: Math.round(rect.y * 100) / 100,
      width: Math.round(rect.width * 100) / 100,
      height: Math.round(rect.height * 100) / 100,
    });

    const outerChartWrapper = (renderer) => renderer.closest([
      '.editor-component',
      '.dashboard-canvas-renderer__widget',
      '.dashboard-canvas-renderer__adaptive-widget',
      '.portal-widget-card',
    ].join(','));

    return [...document.querySelectorAll('.runtime-chart-renderer')].map((renderer) => {
      const host = renderer.querySelector('.runtime-chart-echarts');
      const instance = host ? getInstanceByDom(host) : null;
      if (!instance) return null;
      const chartType = renderer.getAttribute('data-chart-type') || '';
      const hostRect = host.getBoundingClientRect();
      const chartRect = rectEvidence(hostRect);
      const wrapper = outerChartWrapper(renderer);
      const wrapperStyle = wrapper ? getComputedStyle(wrapper) : null;
      const metrics = {
        hostX: hostRect.x,
        hostY: hostRect.y,
        cssWidth: hostRect.width,
        cssHeight: hostRect.height,
        logicalWidth: instance.getWidth(),
        logicalHeight: instance.getHeight(),
      };
      const option = instance.getOption();
      if (host.dataset.dashboardFinalQaRenderTracking !== 'true') {
        host.dataset.dashboardFinalQaRenderTracking = 'true';
        host.dataset.dashboardFinalQaRedrawCount = '0';
        instance.on('rendered', () => {
          host.dataset.dashboardFinalQaRedrawCount = String(
            Number(host.dataset.dashboardFinalQaRedrawCount || 0) + 1,
          );
        });
      }
      const xAxes = option.xAxis || [];
      const yAxes = option.yAxis || [];
      const axisTexts = [
        ...xAxes.map((_, index) => {
          const model = instance.getModel().getComponent('xAxis', index);
          return groupTexts(model ? instance.getViewOfComponentModel(model)?.group : null, metrics);
        }),
        ...yAxes.map((_, index) => {
          const model = instance.getModel().getComponent('yAxis', index);
          return groupTexts(model ? instance.getViewOfComponentModel(model)?.group : null, metrics);
        }),
      ].flat();
      const seriesModels = instance.getModel().getSeries();
      const plotBounds = geometry.resolvePlotBounds(instance, metrics);
      const categoryAxes = [
        ...xAxes.map((axis, index) => ({ axis, model: instance.getModel().getComponent('xAxis', index) })),
        ...yAxes.map((axis, index) => ({ axis, model: instance.getModel().getComponent('yAxis', index) })),
      ].filter(({ axis }) => axis.type === 'category');
      const sourceCategoryAxis = categoryAxes.reduce((longest, candidate) => (
        (candidate.axis.data?.length || 0) > (longest?.axis.data?.length || 0) ? candidate : longest
      ), null);
      const sourceCategories = sourceCategoryAxis?.axis.data || [];
      const sourceCategoryCount = sourceCategories.length;
      const visibleRanges = categoryAxes.map(({ model }) => model?.axis?.scale?.getExtent?.())
        .filter((extent) => Array.isArray(extent) && extent.length >= 2)
        .map((extent) => ({
          start: Math.max(0, Math.ceil(Math.min(Number(extent[0]), Number(extent[1])))),
          end: Math.min(sourceCategoryCount - 1, Math.floor(Math.max(Number(extent[0]), Number(extent[1])))),
        }))
        .filter((range) => Number.isFinite(range.start) && Number.isFinite(range.end) && range.start <= range.end);
      const distinctVisibleRanges = [...new Set(visibleRanges.map((range) => `${range.start}:${range.end}`))];
      if (distinctVisibleRanges.length > 1) {
        throw new Error(`同一图表的 category scale 可见范围不一致：${distinctVisibleRanges.join(', ')}`);
      }
      const visibleDataRange = visibleRanges[0] || (sourceCategoryCount > 0
        ? { start: 0, end: sourceCategoryCount - 1 }
        : null);
      const currentVisibleCategoryCount = visibleDataRange
        ? visibleDataRange.end - visibleDataRange.start + 1
        : 0;
      const dataZoomOptions = (Array.isArray(option.dataZoom) ? option.dataZoom : [option.dataZoom]).filter(Boolean);
      const dataZoomModels = instance.getModel().findComponents({ mainType: 'dataZoom' });
      const navigator = dataZoomOptions.map((dataZoomOption, index) => {
        const dataZoomModel = dataZoomModels[index];
        const percentRange = dataZoomModel?.getPercentRange?.() || [
          dataZoomModel?.get?.('start') ?? dataZoomOption.start,
          dataZoomModel?.get?.('end') ?? dataZoomOption.end,
        ];
        return {
          id: String(dataZoomModel?.id ?? dataZoomOption.id ?? ''),
          optionId: String(dataZoomOption.id ?? ''),
          modelId: String(dataZoomModel?.id ?? ''),
          type: String(dataZoomModel?.subType ?? dataZoomOption.type ?? ''),
          orient: String(dataZoomModel?.get?.('orient') ?? dataZoomOption.orient ?? ''),
          start: Number(percentRange[0]),
          end: Number(percentRange[1]),
        };
      });
      const navigatorBounds = dataZoomModels.map((dataZoomModel) => {
        const view = instance.getViewOfComponentModel(dataZoomModel);
        return geometry.toEvidenceRect(view?.group, metrics);
      }).filter((rect) => rect.width > 0 && rect.height > 0);
      const sharedGeometrySignature = (() => {
        const text = renderer.getAttribute('data-geometry-signature') || '';
        try {
          return text ? JSON.parse(text) : null;
        } catch {
          return null;
        }
      })();
      const sharedLabelItems = Array.isArray(sharedGeometrySignature?.labels?.items)
        ? sharedGeometrySignature.labels.items
        : [];
      const sharedMarkItems = Array.isArray(sharedGeometrySignature?.rendered?.marks)
        ? sharedGeometrySignature.rendered.marks
        : [];
      const toCssRect = (rect) => {
        const scaleX = Math.abs(metrics.cssWidth / Math.max(1, metrics.logicalWidth));
        const scaleY = Math.abs(metrics.cssHeight / Math.max(1, metrics.logicalHeight));
        return {
          x: Number(rect?.x || 0) * scaleX,
          y: Number(rect?.y || 0) * scaleY,
          width: Number(rect?.width || 0) * scaleX,
          height: Number(rect?.height || 0) * scaleY,
          transformVerified: true,
          fontSize: Number(rect?.height || 0) * scaleY,
        };
      };
      const seriesGeometry = seriesModels.map((model, index) => {
        const seriesOption = option.series?.[index] || {};
        const xAxisIndex = Number(seriesOption.xAxisIndex || 0);
        const yAxisIndex = Number(seriesOption.yAxisIndex || 0);
        const categoryAxis = [
          { option: xAxes[xAxisIndex], model: instance.getModel().getComponent('xAxis', xAxisIndex) },
          { option: yAxes[yAxisIndex], model: instance.getModel().getComponent('yAxis', yAxisIndex) },
        ].find((axis) => axis.option?.type === 'category');
        const formatter = seriesOption.label?.formatter;
        const expectedLabelTexts = (seriesOption.data || []).map((rawValue, dataIndex) => {
          const value = rawValue && typeof rawValue === 'object' && 'value' in rawValue
            ? rawValue.value
            : rawValue;
          if (typeof formatter === 'function') {
            return String(formatter({
              value,
              data: rawValue,
              name: rawValue && typeof rawValue === 'object' && 'name' in rawValue
                ? rawValue.name
                : '',
              dataIndex,
              seriesIndex: index,
              seriesName: seriesOption.name || '',
            }));
          }
          return undefined;
        });
        const collected = geometry.collectSeriesGeometry(
          model,
          metrics,
          seriesOption.type || '',
          categoryAxis ? visibleDataRange : undefined,
          { expectedLabelTexts, sourceDataCount: seriesOption.data?.length },
        );
        if (chartType !== 'horizontalBar' || seriesOption.type !== 'bar' || sharedLabelItems.length === 0) {
          return collected;
        }
        const seriesId = String(seriesOption.id || '');
        const labelItems = sharedLabelItems.filter((item) => (
          String(item?.seriesId || '') === seriesId || sharedLabelItems.length === collected.expectedLabelCount
        ));
        const markItems = sharedMarkItems.filter((item) => (
          String(item?.seriesId || '') === seriesId || sharedMarkItems.length === collected.expectedLabelCount
        ));
        const labelByRawIndex = new Map(labelItems.map((item) => [Number(item.rawIndex), item]));
        const markByRawIndex = new Map(markItems.map((item) => [Number(item.rawIndex), item]));
        const items = collected.items.map((item) => {
          const shared = labelByRawIndex.get(Number(item.dataIndex));
          const sharedMark = markByRawIndex.get(Number(item.dataIndex));
          if (!shared?.rect && !sharedMark?.barRect) return item;
          const label = shared?.rect ? toCssRect(shared.rect) : item.label;
          const shape = sharedMark?.barRect ? toCssRect(sharedMark.barRect) : item.shape;
          return {
            ...item,
            text: String(shared?.text || item.text || ''),
            expectedText: String(shared?.text || item.expectedText || ''),
            label,
            shape,
          };
        });
        return {
          ...collected,
          items,
          renderedLabelCount: items.filter((item) => item.label && item.label.width > 0 && item.label.height > 0).length,
        };
      });
      const textMeasurementContext = document.createElement('canvas').getContext('2d');
      const categoryAxisLabel = sourceCategoryAxis?.axis.axisLabel || {};
      const categoryFontSize = Number(categoryAxisLabel.fontSize || 12);
      if (textMeasurementContext) {
        textMeasurementContext.font = `${categoryAxisLabel.fontWeight || 'normal'} ${categoryFontSize}px ${categoryAxisLabel.fontFamily || 'sans-serif'}`;
      }
      const formattedSourceCategories = sourceCategories.map((category, index) => {
        const formatter = categoryAxisLabel.formatter;
        if (typeof formatter === 'function') return String(formatter(category, index));
        if (typeof formatter === 'string') return formatter.replace('{value}', String(category));
        return String(category);
      });
      const longestCategoryWidth = Math.max(
        0,
        ...formattedSourceCategories.map((label) => Number(textMeasurementContext?.measureText(label).width || 0) * Math.abs(metrics.cssWidth / Math.max(1, metrics.logicalWidth))),
      );
      const renderedValueLabelWidth = Math.max(
        0,
        ...seriesGeometry.flatMap((series) => series.items.map((item) => Number(item.label?.width || 0))),
      );
      const configuredValueLabelWidth = Math.max(
        0,
        ...(option.series || []).map((series) => Number(series.__dashboardEstimatedLabelWidth || 0) * Math.abs(metrics.cssWidth / Math.max(1, metrics.logicalWidth))),
      );
      const configuredLabelHeight = Math.max(
        0,
        ...(option.series || []).map((series) => Number(series.__dashboardEstimatedLabelHeight || 0) * Math.abs(metrics.cssHeight / Math.max(1, metrics.logicalHeight))),
      );
      const renderedLabelHeight = Math.max(
        0,
        ...seriesGeometry.flatMap((series) => series.items.map((item) => Number(item.label?.height || 0))),
      );
      const navigatorRequired = geometry.cartesianChartTypes.includes(chartType)
        && sourceCategoryCount > 0
        && currentVisibleCategoryCount > 0
        && currentVisibleCategoryCount < sourceCategoryCount;
      const seriesTexts = seriesGeometry.flatMap((series) => series.items
        .filter((item) => item.label)
        .map((item) => ({ text: item.text, dataIndex: item.dataIndex, ...item.label })));
      const legendModel = instance.getModel().getComponent('legend', 0);
      const legendOption = option.legend?.[0];
      const legendVisible = Boolean(legendModel && legendOption?.show !== false);
      const legendTexts = legendVisible
        ? groupTexts(instance.getViewOfComponentModel(legendModel)?.group, metrics)
        : [];
      const legendBounds = legendVisible
        ? geometry.toEvidenceRect(instance.getViewOfComponentModel(legendModel)?.group, metrics)
        : null;
      const seriesPointCounts = seriesGeometry.map((series, index) => (
        Array.isArray(option.series?.[index]?.data) ? option.series[index].data.length : series.totalDataCount
      ));
      const disclosureText = renderer.querySelector('.runtime-chart-disclosure')?.textContent?.trim() || '';
      const plotAreaRatio = plotBounds
        ? (plotBounds.width * plotBounds.height) / Math.max(1, hostRect.width * hostRect.height)
        : 0;
      const semanticFootprint = geometry.resolveSemanticFootprint(
        hostRect.width,
        hostRect.height,
        [plotBounds, legendBounds, ...navigatorBounds, ...axisTexts, ...seriesTexts],
      );
      const rightAxisFormatterSamples = yAxes
        .map((axis, index) => ({ axis, index }))
        .filter(({ axis }) => (axis.position || 'left') === 'right')
        .map(({ axis, index }) => {
          const formatter = axis.axisLabel?.formatter;
          const axisModel = instance.getModel().getComponent('yAxis', index);
          const extent = axisModel?.axis?.scale?.getExtent?.() || [];
          const sample = Number(extent[1] ?? extent[0] ?? 0);
          return typeof formatter === 'function' ? String(formatter(sample)) : String(sample);
        });
      const geometryValidation = geometry.validateChartGeometry({
        chartType,
        width: hostRect.width,
        height: hostRect.height,
        plotBounds,
        sourceCategoryCount,
        currentVisibleCategoryCount,
        visibleDataRange,
        seriesGeometry,
        axisTexts,
        legendTexts,
        navigatorBounds,
        legendBounds,
      });
      const canvas = host.querySelector('canvas');
      let nonTransparentSamples = 0;
      let pixelSamples = 0;
      if (canvas) {
        const samplingCanvas = document.createElement('canvas');
        samplingCanvas.width = canvas.width;
        samplingCanvas.height = canvas.height;
        const samplingContext = samplingCanvas.getContext('2d', { willReadFrequently: true });
        samplingContext?.drawImage(canvas, 0, 0);
        const pixels = samplingContext?.getImageData(0, 0, canvas.width, canvas.height).data;
        if (pixels) {
          const pixelStep = Math.max(4, Math.floor((canvas.width * canvas.height) / 60_000)) * 4;
          for (let index = 3; index < pixels.length; index += pixelStep) {
            pixelSamples += 1;
            if (pixels[index] > 0) nonTransparentSamples += 1;
          }
        }
      }
      const resolvedBarGeometry = (option.series || [])
        .filter((series) => series.type === 'bar')
        .map((series) => ({
          name: series.name || '',
          barWidth: series.barWidth ?? null,
          barMaxWidth: series.barMaxWidth ?? null,
          barGap: series.barGap ?? null,
          barCategoryGap: series.barCategoryGap ?? null,
        }));
      return {
        chartType,
        title: renderer.querySelector('.runtime-chart-title')?.textContent?.trim() || '',
        width: Math.round(hostRect.width),
        height: Math.round(hostRect.height),
        chartRect,
        nonTransparentSamples,
        nonBlankPixelRatio: pixelSamples > 0 ? nonTransparentSamples / pixelSamples : 0,
        adaptiveMode: String(option.__dashboardAdaptiveMode || ''),
        accessibleSummary: String(option.__dashboardAccessibleSummary || ''),
        resolvedBarGeometry,
        legendBounds,
        navigatorBounds,
        redrawCount: Number(host.dataset.dashboardFinalQaRedrawCount || 0),
        resizeSettleMs: Number(host.dataset.dashboardFinalQaResizeSettleMs || 0),
        plotBounds,
        gridRect: plotBounds,
        plotAreaRatio,
        semanticBounds: semanticFootprint.bounds,
        semanticAreaRatio: semanticFootprint.areaRatio,
        sourceCategoryCount,
        currentVisibleCategoryCount,
        visibleDataRange,
        sourceCategories,
        seriesPointCounts,
        navigator,
        navigatorCount: navigator.length,
        navigatorModelCount: dataZoomModels.length,
        navigatorRequired,
        disclosureText,
        axisTextBounds: axisTexts,
        dataLabelBounds: seriesTexts,
        rightAxisFormatterSamples,
        wrapperBackground: wrapperStyle?.backgroundColor || '',
        wrapperBorderWidth: wrapperStyle?.borderWidth || '',
        wrapperBoxShadow: wrapperStyle?.boxShadow || '',
        xAxes: xAxes.map((axis) => ({ type: axis.type, data: axis.data || [], labelVisible: axis.axisLabel?.show !== false })),
        yAxes: yAxes.map((axis) => ({
          type: axis.type,
          position: axis.position || 'left',
          data: axis.data || [],
          labelVisible: axis.axisLabel?.show !== false,
          tickVisible: axis.axisTick?.show !== false,
        })),
        legend: option.legend?.[0]?.data || [],
        series: (option.series || []).map((series) => ({
          type: series.type,
          name: series.name || '',
          yAxisIndex: Number(series.yAxisIndex || 0),
          labelVisible: series.label?.show === true,
          itemLabelCount: Array.isArray(series.data)
            ? series.data.filter((item) => item && typeof item === 'object' && item.label?.show === true).length
            : 0,
        })),
        axisTexts,
        seriesTexts,
        seriesGeometry,
        geometryIssues: geometryValidation.issues,
        barLabelPairs: geometryValidation.barLabelPairs,
        localLabelPairs: geometryValidation.localLabelPairs,
        labelOverlapPairs: geometryValidation.labelOverlapPairs,
        textOverlapPairs: geometryValidation.textOverlapPairs,
        navigatorOverlapPairs: geometryValidation.navigatorOverlapPairs,
        comboIssues: geometry.validateComboSemantics({ series: (option.series || []).map((series) => ({
          type: series.type,
          yAxisIndex: Number(series.yAxisIndex || 0),
          labelVisible: series.label?.show === true,
        })) }),
        legendTexts,
      };
    }).filter(Boolean);
  }, geometryFactorySource);
}

const COMPACT_CHART_WIDTH = 260;
const COMPACT_CHART_HEIGHT = 190;

function minimumRatioForSize(rect, chartType) {
  if (rect.width <= COMPACT_CHART_WIDTH || rect.height <= COMPACT_CHART_HEIGHT) return 0.42;
  if (chartType === 'horizontalBar') return 0.5;
  return 0.7;
}

function minimumPlotRatioForChart(chart) {
  const semanticMinimum = minimumRatioForSize(chart.chartRect, chart.chartType);
  const hasLegendBand = Boolean(chart.legendBounds?.width > 0 && chart.legendBounds?.height > 0);
  const hasNavigatorBand = Boolean(
    chart.navigatorBounds?.some((rect) => rect.width > 0 && rect.height > 0),
  );
  if (chart.chartRect.height <= COMPACT_CHART_HEIGHT && hasLegendBand && hasNavigatorBand) {
    return Math.min(semanticMinimum, 0.3);
  }
  if (chart.chartRect.height <= COMPACT_CHART_HEIGHT && (hasLegendBand || hasNavigatorBand)) {
    return Math.min(semanticMinimum, 0.36);
  }
  const hasExternalSemanticBand = hasLegendBand || hasNavigatorBand;
  return hasExternalSemanticBand ? Math.min(semanticMinimum, 0.49) : semanticMinimum;
}

function transparentBackground(value) {
  return value === 'transparent' || value === 'rgba(0, 0, 0, 0)';
}

function assertChartEvidence(surface, charts, {
  businessChartSurface = false,
  commandScreenChartSurface = false,
} = {}) {
  assert.ok(charts.length > 0, `${surface} 必须渲染正式 RuntimeChartRenderer`);
  charts.forEach((chart) => {
    assert.ok(chart.width > 0 && chart.height > 0, `${surface} ${chart.title || chart.chartType} 图表尺寸必须有效`);
    assert.ok(chart.nonTransparentSamples > 100, `${surface} ${chart.title || chart.chartType} 画布不能空白`);
    chart.axisTexts.forEach((item) => {
      assert.ok(item.width > 0 && item.height > 0, `${surface} 坐标轴文本 ${item.text} 必须有可见包围盒`);
    });
    assert.equal(chart.disclosureText, '', `${surface} ${chart.title || chart.chartType} 不得显示 n/N 披露`);
    assert.equal(
      chart.navigatorCount,
      chart.navigatorModelCount,
      `${surface} ${chart.title || chart.chartType} dataZoom option/model 数量必须一致`,
    );
    const expectedNavigator = {
      id: 'dashboard-category-navigator',
      type: 'slider',
      orient: chart.chartType === 'horizontalBar' ? 'vertical' : 'horizontal',
    };
    assert.equal(
      chart.navigatorCount,
      chart.navigatorRequired ? 1 : 0,
      `${surface} ${chart.title || chart.chartType} 必须且只能按密集类目需要提供一个系统导航器`,
    );
    chart.navigator.forEach((item) => {
      assert.equal(item.id, expectedNavigator.id, `${surface} 不得保留旧 dataZoom 或重复导航器`);
      assert.equal(item.optionId, expectedNavigator.id, `${surface} dataZoom option 必须使用系统导航器 ID`);
      assert.equal(item.modelId, expectedNavigator.id, `${surface} dataZoom model 必须使用系统导航器 ID`);
      assert.equal(item.type, expectedNavigator.type, `${surface} 系统导航器必须为 slider`);
      assert.equal(item.orient, expectedNavigator.orient, `${surface} 系统导航器方向错误`);
      assert.ok(Number.isFinite(item.start) && Number.isFinite(item.end), `${surface} 系统导航器必须输出真实范围`);
    });
    if (chart.sourceCategoryCount > 0) {
      assert.ok(chart.currentVisibleCategoryCount > 0, `${surface} 当前类目窗口不能为空`);
      assert.ok(chart.currentVisibleCategoryCount <= chart.sourceCategoryCount, `${surface} 当前类目窗口不得超过源数据全集`);
      assert.ok(
        chart.seriesPointCounts.every((count) => count === chart.sourceCategoryCount),
        `${surface} ${chart.title || chart.chartType} 系列数据必须与完整类目一一对应`,
      );
      assert.ok(
        chart.plotAreaRatio >= minimumPlotRatioForChart(chart),
        `${surface} ${chart.title || chart.chartType} 数据绘图区利用率不足：${JSON.stringify({ plotAreaRatio: chart.plotAreaRatio, minimum: minimumPlotRatioForChart(chart), chartRect: chart.chartRect, plotBounds: chart.plotBounds, legendBounds: chart.legendBounds, navigatorBounds: chart.navigatorBounds })}`,
      );
      assert.ok(
        chart.semanticAreaRatio >= minimumRatioForSize(chart.chartRect, chart.chartType),
        `${surface} ${chart.title || chart.chartType} 整体语义空间利用率不足：${JSON.stringify({ semanticAreaRatio: chart.semanticAreaRatio, minimum: minimumRatioForSize(chart.chartRect, chart.chartType), chartRect: chart.chartRect, semanticBounds: chart.semanticBounds, plotBounds: chart.plotBounds, legendBounds: chart.legendBounds, navigatorBounds: chart.navigatorBounds })}`,
      );
    }
    if (businessChartSurface) {
      assert.ok(
        transparentBackground(chart.wrapperBackground),
        `${surface} ${chart.title || chart.chartType} 业务图表外壳必须透明：${chart.wrapperBackground}`,
      );
      assert.equal(chart.wrapperBorderWidth, '0px', `${surface} ${chart.title || chart.chartType} 业务图表外壳不得保留边框`);
      assert.equal(chart.wrapperBoxShadow, 'none', `${surface} ${chart.title || chart.chartType} 业务图表外壳不得保留阴影`);
    }
    if (commandScreenChartSurface) {
      assert.equal(
        transparentBackground(chart.wrapperBackground),
        false,
        `${surface} ${chart.title || chart.chartType} 大屏图表必须保留主题表面`,
      );
    }
    const localBindingDiagnostics = chart.localLabelPairs
      .filter((pair) => Math.abs(pair.centerOffset) > pair.categorySlotWidth * 0.48 + 0.02)
      .slice(0, 4);
    assert.deepEqual(
      chart.geometryIssues,
      [],
      `${surface} ${chart.title || chart.chartType} 几何验收失败：${chart.geometryIssues.join('；')}；诊断=${JSON.stringify({ plotBounds: chart.plotBounds, chartRect: chart.chartRect, sourceCategoryCount: chart.sourceCategoryCount, currentVisibleCategoryCount: chart.currentVisibleCategoryCount, visibleDataRange: chart.visibleDataRange, localBindingDiagnostics, axisTexts: chart.axisTexts.slice(0, 8), textOverlapPairs: chart.textOverlapPairs.slice(0, 4) })}`,
    );
    assert.deepEqual(chart.labelOverlapPairs, [], `${surface} ${chart.title || chart.chartType} 当前窗口不得有数据标签重叠`);
  });
  charts.filter((chart) => chart.chartType === 'combo').forEach((combo) => {
    assert.deepEqual(combo.comboIssues, [], `${surface} 组合图系列语义错误：${combo.comboIssues.join('；')}`);
    assert.ok(combo.title, `${surface} 组合图标题必须可见`);
    assert.ok(combo.xAxes.some((axis) => axis.type === 'category' && axis.labelVisible && axis.data.length > 0), `${surface} 组合图横轴标签必须可见`);
    assert.ok(combo.yAxes.length >= 2 && combo.yAxes.every((axis) => axis.labelVisible), `${surface} 组合图左右纵轴标签必须可见`);
    assert.equal(combo.yAxes[1].tickVisible, false, `${surface} 组合图右轴不应显示刻度线`);
    assert.ok(combo.series.some((series) => series.type === 'line' && series.yAxisIndex === 1), `${surface} 右轴必须属于折线序列`);
    assert.ok(
      combo.seriesTexts.some((item) => item.width > 0 && item.height > 0),
      `${surface} 组合图数据标签必须实际渲染并具有可见包围盒`,
    );
    assert.ok(
      (combo.legend.length > 0 && combo.legendTexts.length > 0)
        || (
          combo.series.length > 0
          && combo.series.every((series) => (
            series.name && combo.accessibleSummary.includes(series.name)
          ))
        ),
      `${surface} 组合图必须渲染图例或保留完整系列身份摘要：${JSON.stringify({ title: combo.title, legend: combo.legend, legendTexts: combo.legendTexts, accessibleSummary: combo.accessibleSummary, series: combo.series })}`,
    );
  });
}

async function waitForRenderedFrame(page) {
  await page.evaluate(() => new Promise((resolveFrame) => {
    requestAnimationFrame(() => requestAnimationFrame(resolveFrame));
  }));
}

async function componentSurfaceEvidence(page) {
  return page.evaluate(async () => {
    const wrapperSelector = [
      '.editor-component[data-component-id]',
      '.dashboard-canvas-renderer__widget[data-component-id]',
      '.dashboard-canvas-renderer__adaptive-widget[data-component-id]',
      '.portal-widget-card[data-component-id]',
    ].join(',');
    const transparent = (value) => value === 'transparent' || value === 'rgba(0, 0, 0, 0)';
    const effectiveOpacity = (element, boundary) => {
      let opacity = 1;
      let current = element;
      while (current) {
        opacity *= Number(getComputedStyle(current).opacity || 1);
        if (current === boundary) break;
        current = current.parentElement;
      }
      return opacity;
    };
    const evidence = [];
    for (const wrapper of document.querySelectorAll(wrapperSelector)) {
      const chart = wrapper.querySelector('.runtime-chart-renderer');
      const metric = wrapper.querySelector('.metric-card-renderer');
      const filter = wrapper.querySelector('.filter-component');
      const kind = chart ? 'chart' : metric ? 'metricCard' : filter ? 'filter' : '';
      if (!kind) continue;
      const wrapperStyle = getComputedStyle(wrapper);
      const metricTexts = [...wrapper.querySelectorAll('.metric-label, .metric-value-text')];
      const filterControl = filter?.querySelector(
        '.ant-select-selector, .ant-picker, .ant-input, .filter-control',
      );
      if (filterControl instanceof HTMLElement) filterControl.focus();
      await new Promise((resolveFrame) => requestAnimationFrame(resolveFrame));
      const filterControlStyle = filterControl ? getComputedStyle(filterControl) : null;
      const filterStyle = filter ? getComputedStyle(filter) : null;
      evidence.push({
        componentId: wrapper.getAttribute('data-component-id') || '',
        kind,
        background: wrapperStyle.backgroundColor,
        transparent: transparent(wrapperStyle.backgroundColor),
        borderWidth: wrapperStyle.borderWidth,
        boxShadow: wrapperStyle.boxShadow,
        metricOpacity: metricTexts.length > 0
          ? Math.min(...metricTexts.map((element) => effectiveOpacity(element, wrapper)))
          : null,
        filterControlBackground: filterControlStyle?.backgroundColor || '',
        filterFocusRing: filterStyle?.getPropertyValue('--filter-focus-ring').trim()
          || filterControlStyle?.outlineColor
          || filterControlStyle?.boxShadow
          || '',
      });
    }
    return evidence;
  });
}

function assertBusinessSurfaceEvidence(surface, evidence) {
  const byKind = new Map(evidence.map((item) => [item.kind, item]));
  for (const kind of ['chart', 'metricCard', 'filter']) {
    assert.ok(byKind.has(kind), `${surface} 必须包含 ${kind} 真实组件证据`);
    const item = byKind.get(kind);
    assert.equal(item.transparent, true, `${surface} ${kind} 外壳必须透明`);
    assert.equal(item.borderWidth, '0px', `${surface} ${kind} 外壳不得保留边框`);
    assert.equal(item.boxShadow, 'none', `${surface} ${kind} 外壳不得保留阴影`);
  }
  assert.equal(byKind.get('metricCard').metricOpacity, 1, `${surface} 指标文字必须保持完全不透明`);
  assert.equal(
    transparentBackground(byKind.get('filter').filterControlBackground),
    false,
    `${surface} 筛选控件必须保留局部底色`,
  );
  assert.notEqual(byKind.get('filter').filterFocusRing, '', `${surface} 筛选控件必须保留焦点环 token`);
}

async function editorComponentLogicalRect(page, componentId) {
  return page.evaluate((id) => {
    const element = document.querySelector(`.editor-component[data-component-id="${CSS.escape(id)}"]`);
    if (!element) return null;
    const style = getComputedStyle(element);
    return {
      x: Number.parseFloat(style.left),
      y: Number.parseFloat(style.top),
      width: Number.parseFloat(style.width),
      height: Number.parseFloat(style.height),
    };
  }, componentId);
}

async function renderedComponentLogicalRect(page, componentId) {
  return page.evaluate((id) => {
    const selectors = [
      `.dashboard-canvas-renderer__widget[data-component-id="${CSS.escape(id)}"]`,
      `.dashboard-canvas-renderer__adaptive-widget[data-component-id="${CSS.escape(id)}"]`,
      `.portal-widget-card[data-component-id="${CSS.escape(id)}"]`,
    ];
    const element = selectors.map((selector) => document.querySelector(selector)).find(Boolean);
    if (!element) return null;
    const style = getComputedStyle(element);
    return {
      x: Number.parseFloat(style.left) || 0,
      y: Number.parseFloat(style.top) || 0,
      width: Number.parseFloat(style.width),
      height: Number.parseFloat(style.height),
    };
  }, componentId);
}

async function exerciseComponentResize(page) {
  const chartComponents = page.locator('.editor-component').filter({
    has: page.locator('.runtime-chart-renderer'),
  });
  const componentIndex = await chartComponents.evaluateAll((elements) => {
    const candidates = elements.map((element, index) => {
      const style = getComputedStyle(element);
      const parent = element.offsetParent;
      const rect = {
        x: Number.parseFloat(style.left),
        y: Number.parseFloat(style.top),
        width: Number.parseFloat(style.width),
        height: Number.parseFloat(style.height),
      };
      return {
        index,
        rect,
        parentWidth: Number(parent?.clientWidth || 0),
        parentHeight: Number(parent?.clientHeight || 0),
      };
    });
    const interior = candidates.find((candidate) => (
      candidate.rect.x >= 40
      && candidate.rect.y >= 40
      && candidate.rect.x + candidate.rect.width <= candidate.parentWidth - 80
      && candidate.rect.y + candidate.rect.height <= candidate.parentHeight - 80
    ));
    return interior?.index ?? -1;
  });
  assert.notEqual(componentIndex, -1, '真实缩放必须选择四周留有画布余量的图表组件');
  const component = chartComponents.nth(componentIndex);
  await component.scrollIntoViewIfNeeded();
  await component.click({ position: { x: 12, y: 12 } });
  const componentId = await component.getAttribute('data-component-id');
  assert.ok(componentId, '真实缩放目标必须暴露 component id');
  const initialRect = await editorComponentLogicalRect(page, componentId);
  assert.ok(initialRect, '真实缩放前必须读取逻辑矩形');
  const interactions = [];
  const movements = {
    e: { x: 40, y: 0 },
    se: { x: 32, y: 24 },
    nw: { x: -24, y: -16 },
  };

  for (const [direction, movement] of Object.entries(movements)) {
    const rectBefore = await editorComponentLogicalRect(page, componentId);
    assert.ok(rectBefore, `${direction} 缩放前必须读取组件矩形`);
    const handleSelector = `[data-resize-direction="${direction}"]`;
    const handle = page.locator(handleSelector);
    await handle.waitFor({ state: 'visible' });
    const handleRect = await handle.boundingBox();
    assert.ok(handleRect, `${direction} 缩放手柄必须可测量`);
    const from = { x: handleRect.x + handleRect.width / 2, y: handleRect.y + handleRect.height / 2 };
    const to = { x: from.x + movement.x, y: from.y + movement.y };
    const redrawBefore = await page.evaluate((id) => {
      const component = document.querySelector(`.editor-component[data-component-id="${CSS.escape(id)}"]`);
      const host = component?.querySelector('.runtime-chart-echarts');
      return Number(host?.dataset.dashboardFinalQaRedrawCount || 0);
    }, componentId);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 8 });
    const previewLabel = (await page.locator('.resize-size-preview').textContent())?.trim() || '';
    assert.match(previewLabel, /^\d+ x \d+$/, `${direction} 拖动中必须显示实时尺寸`);
    await page.mouse.up();
    const settled = await page.evaluate(async (id) => {
      const component = document.querySelector(`.editor-component[data-component-id="${CSS.escape(id)}"]`);
      const host = component?.querySelector('.runtime-chart-echarts');
      if (!component || !host) throw new Error('缩放后组件或图表不存在');
      const startedAt = performance.now();
      let stableFrames = 0;
      let previous = '';
      let current = '';
      while (stableFrames < 2 && performance.now() - startedAt <= 200) {
        await new Promise((resolveFrame) => requestAnimationFrame(resolveFrame));
        const rect = component.getBoundingClientRect();
        current = `${rect.x}:${rect.y}:${rect.width}:${rect.height}:${host.clientWidth}:${host.clientHeight}`;
        stableFrames = current === previous ? stableFrames + 1 : 0;
        previous = current;
      }
      const resizeSettleMs = performance.now() - startedAt;
      host.dataset.dashboardFinalQaResizeSettleMs = String(resizeSettleMs);
      return {
        resizeSettleMs,
        stableFrames,
        redrawCount: Number(host.dataset.dashboardFinalQaRedrawCount || 0),
      };
    }, componentId);
    assert.equal(settled.stableFrames >= 2, true, `${direction} 缩放后必须稳定两帧`);
    assert.equal(settled.resizeSettleMs <= 200, true, `${direction} resizeSettleMs <= 200`);
    const rectAfter = await editorComponentLogicalRect(page, componentId);
    assert.ok(rectAfter, `${direction} 缩放后必须读取组件矩形`);
    assert.notDeepEqual(rectAfter, rectBefore, `${direction} 手柄必须改变组件矩形`);
    const sizeChanged = rectAfter.width !== rectBefore.width || rectAfter.height !== rectBefore.height;
    const redrawObserved = settled.redrawCount > redrawBefore;
    assert.equal(
      !sizeChanged || redrawObserved,
      true,
      `${direction} 改变内容宽高时必须触发图表重绘`,
    );
    interactions.push({
      direction,
      previewLabel,
      rectBefore,
      rectAfter,
      sizeChanged,
      redrawBefore,
      redrawObserved,
      ...settled,
    });
  }
  const finalRect = await editorComponentLogicalRect(page, componentId);
  assert.ok(finalRect, '真实缩放后必须读取逻辑矩形');
  assert.notDeepEqual(finalRect, initialRect, '真实缩放必须改变组件矩形');
  const resizedCharts = await chartEvidence(page);
  const resizedGeometryIssues = resizedCharts.flatMap((chart) => (
    chart.geometryIssues.map((issue) => ({
      title: chart.title || chart.chartType,
      chartType: chart.chartType,
      issue,
      sourceCategoryCount: chart.sourceCategoryCount,
      currentVisibleCategoryCount: chart.currentVisibleCategoryCount,
      visibleDataRange: chart.visibleDataRange,
      plotBounds: chart.plotBounds,
      chartRect: chart.chartRect,
      textOverlapPairs: chart.textOverlapPairs.slice(0, 4),
    }))
  ));
  assert.deepEqual(
    resizedGeometryIssues,
    [],
    `真实组件缩放后图表几何必须保持可读: ${JSON.stringify(resizedGeometryIssues.slice(0, 4))}`,
  );
  return { componentId, initialRect, finalRect, interactions, charts: resizedCharts };
}

function dashboardConfigPayload(config) {
  return Object.fromEntries([
    'dashboardName',
    'canvasStyle',
    'pages',
    'currentPageId',
    'layout',
    'components',
    'filters',
    'interactions',
    'drilldowns',
    'templateOrigin',
  ].filter((key) => config?.[key] !== undefined && config?.[key] !== null).map((key) => [key, config[key]]));
}

async function saveAndPublishEditorGeometry(page) {
  const saveButton = page.locator('.editor-toolbar .toolbar-right button').filter({ hasText: /保\s*存/ }).first();
  try {
    await saveButton.waitFor({ state: 'visible', timeout: 15_000 });
  } catch (error) {
    const diagnostics = {
      url: page.url(),
      toolbarButtons: await page.locator('.editor-toolbar .toolbar-right button').allTextContents(),
    };
    throw new Error(`未找到编辑器保存按钮：${JSON.stringify(diagnostics)}`, { cause: error });
  }
  await saveButton.click();
  await page.getByText('保存成功', { exact: true }).waitFor({ state: 'visible', timeout: 15_000 });
  const savedConfig = await apiJson(`/api/admin/dashboards/${dashboardId}/config`, { token: adminToken });
  const publishButton = page.getByRole('button', { name: /^(发布|重新发布)$/ }).first();
  const publishResponsePromise = page.waitForResponse((response) => (
    response.request().method() === 'POST'
    && new RegExp(`/api/admin/dashboards/${dashboardId}/publish(?:\\?|$)`).test(response.url())
  ), { timeout: 20_000 });
  await publishButton.click();
  const confirmation = page.locator('.ant-popconfirm').last();
  await confirmation.waitFor({ state: 'visible', timeout: 10_000 });
  await confirmation.locator('.ant-btn-primary').click();
  const publishResponse = await publishResponsePromise;
  assert.equal(
    publishResponse.ok(),
    true,
    `重新发布必须成功：${publishResponse.status()} ${await publishResponse.text()}`,
  );
  await page.getByText(/发布\s*成功/).waitFor({ state: 'visible', timeout: 10_000 });
  return savedConfig;
}

function assertRectClose(surface, actual, expected, tolerance = 1) {
  assert.ok(actual, `${surface} 必须找到目标组件矩形`);
  for (const field of ['x', 'y', 'width', 'height']) {
    assert.equal(Number.isFinite(actual[field]), true, `${surface} ${field} 必须是有限数值`);
    assert.equal(
      Math.abs(actual[field] - expected[field]) <= tolerance,
      true,
      `${surface} ${field} 与保存值误差不得超过 ${tolerance}px：${actual[field]}/${expected[field]}`,
    );
  }
}

async function verifySavedGeometryRoundTrip({
  editorPage,
  previewPage,
  portalPage,
  componentId,
  expectedRect,
  savedConfig,
}) {
  const savedComponent = savedConfig.components?.find((component) => (
    String(component.id || component.componentCode) === componentId
  ));
  assert.ok(savedComponent, '服务端保存配置必须包含缩放目标组件');
  const pixelsPerUnit = (Number(savedConfig.canvasStyle?.gridSize) || 10) * 2;
  const persistedRect = {
    x: Number(savedComponent.x) * pixelsPerUnit,
    y: Number(savedComponent.y) * pixelsPerUnit,
    width: Number(savedComponent.sizeX) * pixelsPerUnit,
    height: Number(savedComponent.sizeY) * pixelsPerUnit,
  };
  assertRectClose('服务端保存配置', persistedRect, expectedRect);

  await editorPage.reload({ waitUntil: 'networkidle' });
  await editorPage.getByRole('button', { name: '大屏布局' }).click();
  await waitForChart(editorPage);
  const editorRect = await editorComponentLogicalRect(editorPage, componentId);
  assertRectClose('编辑器重载', editorRect, persistedRect);

  const previewRect = await renderedComponentLogicalRect(previewPage, componentId);
  const portalRect = await renderedComponentLogicalRect(portalPage, componentId);
  assertRectClose('管理预览', previewRect, persistedRect);
  assertRectClose('Portal 发布页', portalRect, persistedRect);

  const configAfterRuntimeNavigation = await apiJson(`/api/admin/dashboards/${dashboardId}/config`, { token: adminToken });
  const beforePayload = JSON.stringify(dashboardConfigPayload(savedConfig));
  const afterPayload = JSON.stringify(dashboardConfigPayload(configAfterRuntimeNavigation));
  const payloadJitter = beforePayload === afterPayload ? 0 : 1;
  assert.equal(payloadJitter, 0, '类目导航运行时状态不得污染保存 payload');
  return { persistedRect, editorRect, previewRect, portalRect, payloadJitter };
}

async function restoreDashboardAfterQa(originalConfig, wasPublished) {
  const revisionState = await apiJson(`/api/admin/dashboards/${dashboardId}/revisions?sinceJournalRevision=0`, {
    token: adminToken,
  });
  assert.ok(revisionState.dashboardConfigRevision, '恢复配置前必须读取最新 dashboardConfigRevision');
  const restored = await apiJson(`/api/admin/dashboards/${dashboardId}/config`, {
    method: 'PUT',
    token: adminToken,
    body: dashboardConfigPayload(originalConfig),
    headers: {
      'If-Match': `"config:${dashboardId}:${revisionState.dashboardConfigRevision}"`,
    },
  });
  if (wasPublished) {
    assert.ok(restored.configRevision, '恢复配置后必须返回 configRevision');
    await apiJson(`/api/admin/dashboards/${dashboardId}/publish`, {
      method: 'POST',
      token: adminToken,
      body: { expectedConfigRevision: restored.configRevision },
    });
  }
  return restored;
}

async function dragCategoryNavigator(page, chartIndex) {
  await page.locator('.runtime-chart-renderer').nth(chartIndex).scrollIntoViewIfNeeded();
  await waitForRenderedFrame(page);
  const drag = await page.evaluate(async ({ chartIndex: targetIndex }) => {
    const resourceUrl = performance.getEntriesByType('resource')
      .map((entry) => entry.name)
      .find((name) => /\/echarts_core\.js(?:\?|$)/.test(name));
    if (!resourceUrl) throw new Error('未找到 ECharts 运行时资源');
    const { getInstanceByDom } = await import(resourceUrl);
    const renderer = document.querySelectorAll('.runtime-chart-renderer')[targetIndex];
    const host = renderer?.querySelector('.runtime-chart-echarts');
    const instance = host ? getInstanceByDom(host) : null;
    if (!instance) throw new Error(`第 ${targetIndex + 1} 个图表缺少 ECharts 实例`);
    const navigatorModel = instance.getModel().findComponents({ mainType: 'dataZoom' })
      .find((model) => model.id === 'dashboard-category-navigator');
    if (!navigatorModel) throw new Error(`第 ${targetIndex + 1} 个图表缺少系统导航器 model`);
    const navigatorView = instance.getViewOfComponentModel(navigatorModel);
    const transformedRect = (element) => {
      const localRect = element?.getBoundingRect?.();
      const rect = localRect?.clone?.() || localRect;
      const transform = element?.getComputedTransform?.();
      if (rect && transform) rect.applyTransform(transform);
      return rect;
    };
    const navigatorRect = transformedRect(navigatorView?.group);
    const fillerRect = transformedRect(navigatorView?._displayables?.filler);
    if (!navigatorRect || !(navigatorRect.width > 0) || !(navigatorRect.height > 0)) {
      throw new Error(`第 ${targetIndex + 1} 个图表无法读取导航器 view group 边界`);
    }
    const dragRect = fillerRect && fillerRect.width > 0 && fillerRect.height > 0
      ? fillerRect
      : navigatorRect;
    const hostRect = host.getBoundingClientRect();
    const scaleX = hostRect.width / Math.max(1, instance.getWidth());
    const scaleY = hostRect.height / Math.max(1, instance.getHeight());
    const trackRect = {
      x: hostRect.x + navigatorRect.x * scaleX,
      y: hostRect.y + navigatorRect.y * scaleY,
      width: navigatorRect.width * Math.abs(scaleX),
      height: navigatorRect.height * Math.abs(scaleY),
    };
    const draggableRect = {
      x: hostRect.x + dragRect.x * scaleX,
      y: hostRect.y + dragRect.y * scaleY,
      width: dragRect.width * Math.abs(scaleX),
      height: dragRect.height * Math.abs(scaleY),
    };
    const [start, end] = navigatorModel.getPercentRange();
    const shiftPercent = end <= 80
      ? Math.min(20, 100 - end)
      : -Math.min(20, start);
    if (Math.abs(shiftPercent) < 1) throw new Error('系统导航器没有可拖动余量');
    const orient = navigatorModel.get('orient');
    const from = orient === 'vertical'
      ? { x: draggableRect.x + draggableRect.width / 2, y: draggableRect.y + draggableRect.height / 2 }
      : { x: draggableRect.x + draggableRect.width / 2, y: draggableRect.y + draggableRect.height / 2 };
    const to = orient === 'vertical'
      ? { x: from.x, y: from.y + trackRect.height * shiftPercent / 100 }
      : { x: from.x + trackRect.width * shiftPercent / 100, y: from.y };

    window.__dashboardFinalQaDataZoomWait = new Promise((resolveZoom, rejectZoom) => {
      const timeout = setTimeout(() => {
        instance.off('datazoom', handleDataZoom);
        rejectZoom(new Error(`第 ${targetIndex + 1} 个图表鼠标拖动未触发 datazoom`));
      }, 5_000);
      const handleDataZoom = (event) => {
        clearTimeout(timeout);
        instance.off('datazoom', handleDataZoom);
        resolveZoom(event);
      };
      instance.on('datazoom', handleDataZoom);
    });
    return { from, to };
  }, { chartIndex });

  await page.mouse.move(drag.from.x, drag.from.y);
  await page.mouse.down();
  await page.mouse.move(drag.to.x, drag.to.y, { steps: 8 });
  await page.mouse.up();
  await page.evaluate(async () => {
    const wait = window.__dashboardFinalQaDataZoomWait;
    delete window.__dashboardFinalQaDataZoomWait;
    if (!wait) throw new Error('缺少 datazoom 等待句柄');
    await wait;
  });
  await waitForRenderedFrame(page);
}

async function dispatchNavigatorToTail(page, chartIndex, sourceCount, visibleCount) {
  await page.evaluate(async ({ chartIndex: targetIndex, sourceCount, visibleCount }) => {
    const resourceUrl = performance.getEntriesByType('resource')
      .map((entry) => entry.name)
      .find((name) => /\/echarts_core\.js(?:\?|$)/.test(name));
    if (!resourceUrl) throw new Error('未找到 ECharts 运行时资源');
    const { getInstanceByDom } = await import(resourceUrl);
    const renderer = document.querySelectorAll('.runtime-chart-renderer')[targetIndex];
    const host = renderer?.querySelector('.runtime-chart-echarts');
    const instance = host ? getInstanceByDom(host) : null;
    if (!instance) throw new Error(`第 ${targetIndex + 1} 个图表缺少 ECharts 实例`);
    await new Promise((resolveZoom, rejectZoom) => {
      const timeout = setTimeout(() => {
        instance.off('datazoom', handleDataZoom);
        rejectZoom(new Error(`第 ${targetIndex + 1} 个图表尾端 dispatchAction 未触发 datazoom`));
      }, 5_000);
      const handleDataZoom = (event) => {
        clearTimeout(timeout);
        instance.off('datazoom', handleDataZoom);
        resolveZoom(event);
      };
      instance.on('datazoom', handleDataZoom);
      instance.dispatchAction({
        type: 'dataZoom',
        dataZoomId: 'dashboard-category-navigator',
        startValue: sourceCount - visibleCount,
        endValue: sourceCount - 1,
      });
    });
  }, { chartIndex, sourceCount, visibleCount });
  await waitForRenderedFrame(page);
}

async function exerciseCategoryNavigation(page, surface, initialCharts) {
  const navigatedCharts = initialCharts
    .map((chart, index) => ({ chart, index }))
    .filter(({ chart }) => chart.navigatorCount === 1);
  const navigatedIndexes = navigatedCharts.map(({ index }) => index);
  if (navigatedIndexes.length === 0) return { afterMouseDrag: initialCharts, atTail: initialCharts };

  const mouseDragRepresentatives = new Map();
  navigatedCharts.forEach(({ chart, index }) => {
    const navigator = chart.navigator?.[0] || {};
    const orientation = navigator.orient || (chart.chartType === 'horizontalBar' ? 'vertical' : 'horizontal');
    if (validatedMouseDragOrientations.has(orientation)) return;
    const span = Math.abs(Number(navigator.end ?? 100) - Number(navigator.start ?? 0));
    const current = mouseDragRepresentatives.get(orientation);
    if (!current || span < current.span) mouseDragRepresentatives.set(orientation, { index, span, orientation });
  });
  const mouseDraggedIndexes = [...mouseDragRepresentatives.values()]
    .map(({ index }) => index)
    .sort((left, right) => left - right);

  for (const chartIndex of mouseDraggedIndexes) await dragCategoryNavigator(page, chartIndex);
  const afterMouseDrag = await chartEvidence(page);
  assert.equal(afterMouseDrag.length, initialCharts.length, `${surface} 导航拖动前后图表数量必须稳定`);
  mouseDraggedIndexes.forEach((chartIndex) => {
    const before = initialCharts[chartIndex];
    const after = afterMouseDrag[chartIndex];
    const seriesPointCountsBefore = before.seriesPointCounts;
    const seriesPointCountsAfter = after.seriesPointCounts;
    assert.equal(after.sourceCategoryCount, before.sourceCategoryCount, `${surface} 鼠标拖动不得改变源类目全集`);
    assert.deepEqual(seriesPointCountsAfter, seriesPointCountsBefore, `${surface} 鼠标拖动不得裁剪系列源点`);
    assert.notDeepEqual(after.visibleDataRange, before.visibleDataRange, `${surface} 鼠标拖动必须改变当前可见范围`);
    assert.deepEqual(after.geometryIssues, [], `${surface} 鼠标拖动后几何验收必须通过`);
    assert.deepEqual(after.labelOverlapPairs, [], `${surface} 鼠标拖动后当前窗口标签不得重叠`);
  });
  mouseDragRepresentatives.forEach(({ orientation }) => validatedMouseDragOrientations.add(orientation));

  for (const chartIndex of navigatedIndexes) {
    const chart = afterMouseDrag[chartIndex];
    await dispatchNavigatorToTail(
      page,
      chartIndex,
      chart.sourceCategoryCount,
      chart.currentVisibleCategoryCount,
    );
  }
  const atTail = await chartEvidence(page);
  navigatedIndexes.forEach((chartIndex) => {
    const chart = atTail[chartIndex];
    const sourceCount = chart.sourceCategoryCount;
    const visibleCount = chart.currentVisibleCategoryCount;
    assert.deepEqual(
      chart.visibleDataRange,
      { start: sourceCount - visibleCount, end: sourceCount - 1 },
      `${surface} 尾端导航范围必须覆盖最后源类目`,
    );
    assert.equal(chart.sourceCategories[sourceCount - 1] === undefined, false, `${surface} 最后源类目必须可访问`);
    chart.seriesGeometry.forEach((series, seriesIndex) => {
      if (series.expectedLabelCount === 0) return;
      const lastItem = series.items.find((item) => item.dataIndex === sourceCount - 1);
      assert.ok(lastItem, `${surface} 系列 ${seriesIndex} 必须渲染最后源数据点`);
      if (typeof lastItem.expectedText === 'string') {
        assert.equal(lastItem.text, lastItem.expectedText, `${surface} 系列 ${seriesIndex} 尾端标签必须保留原始 formatter 文本`);
      }
    });
    assert.deepEqual(chart.geometryIssues, [], `${surface} 尾端窗口几何验收必须通过`);
    assert.deepEqual(chart.labelOverlapPairs, [], `${surface} 尾端窗口标签不得重叠`);
  });
  return {
    mouseDraggedIndexes,
    validatedMouseDragOrientations: [...validatedMouseDragOrientations],
    afterMouseDrag,
    atTail,
  };
}

function assertLabelFontRecovery(surface, compactCharts, expandedCharts) {
  let comparedChartCount = 0;
  let strictlyRecoveredChartCount = 0;
  compactCharts.forEach((compact, index) => {
    if (compact.localLabelPairs.length === 0) return;
    const expanded = expandedCharts[index];
    assert.ok(expanded, `${surface} 放大后缺少第 ${index + 1} 个图表证据`);
    assert.equal(expanded.chartType, compact.chartType, `${surface} 放大前后图表类型必须稳定`);
    const sharedLabelKeys = new Set(expanded.localLabelPairs.map((pair) => (
      `${pair.seriesIndex}:${pair.dataIndex}`
    )));
    const comparableCompactPairs = compact.localLabelPairs.filter((pair) => (
      sharedLabelKeys.has(`${pair.seriesIndex}:${pair.dataIndex}`)
    ));
    const compactSeriesIndexes = [...new Set(compact.localLabelPairs.map((pair) => pair.seriesIndex))].sort();
    const sharedSeriesIndexes = [...new Set(comparableCompactPairs.map((pair) => pair.seriesIndex))].sort();
    assert.deepEqual(
      sharedSeriesIndexes,
      compactSeriesIndexes,
      `${surface} ${compact.title || compact.chartType} 放大前后每个系列必须保留至少一个同源数据点`,
    );
    const recovery = geometry.validateLabelFontRecovery(
      comparableCompactPairs,
      expanded.localLabelPairs,
      { requireStrictGrowth: false },
    );
    assert.deepEqual(recovery.issues, [], `${surface} ${compact.title || compact.chartType} 字号恢复失败：${recovery.issues.join('；')}；诊断=${JSON.stringify({
      compactChartRect: compact.chartRect,
      expandedChartRect: expanded.chartRect,
      compactFonts: compact.localLabelPairs.map((pair) => pair.fontSize),
      expandedFonts: expanded.localLabelPairs.map((pair) => pair.fontSize),
    })}`);
    if (recovery.strictlyRecovered) strictlyRecoveredChartCount += 1;
    comparedChartCount += 1;
  });
  assert.ok(comparedChartCount > 0, `${surface} 必须至少比较一个笛卡尔图的字号恢复证据`);
  return { comparedChartCount, strictlyRecoveredChartCount };
}

async function capture(page, filename) {
  const path = resolve(outputDir, filename);
  await page.screenshot({ path, fullPage: true });
  return path;
}

await mkdir(outputDir, { recursive: true });
const adminToken = await login('admin', 'admin123');
const portalToken = await login('tmall_test', 'tmall123');
const dashboardConfig = await apiJson(`/api/admin/dashboards/${dashboardId}/config`, { token: adminToken });
const dashboardDetail = await apiJson(`/api/admin/dashboards/${dashboardId}`, { token: adminToken });
const dashboardWasPublished = String(dashboardDetail.status || '').toLowerCase() === 'published';
assert.equal(dashboardWasPublished, true, 'Final QA 需要一个已发布看板，以验证保存、重新发布和 Portal 往返');
const analysisTableId = String(
  dashboardConfig.components?.find((component) => component?.viewConfig?.analysisTableId)?.viewConfig?.analysisTableId || '3',
);

const browser = await launchBrowser();
const report = {
  dashboardId,
  analysisTableId,
  adaptiveScenarioMatrix,
  screenshots: {},
  surfaces: {},
  navigation: {},
  pages: {},
};
let dashboardMutated = false;
let qaFailure = null;

try {
  report.adaptiveScenarios = await runAdaptiveScenarioMatrix();
  assert.equal(
    report.adaptiveScenarios.length,
    adaptiveScenarioMatrix.length,
    '受控自适应场景必须全部执行完成',
  );
  report.adaptiveCapacitySequence = await runAdaptiveCapacitySequence();
  const analysisPage = await browser.newPage({ viewport: { width: 1600, height: 960 } });
  report.pages.analysis = observePage(analysisPage, 'analysis');
  await installToken(analysisPage, adminBase, adminToken);
  await analysisPage.goto(`${adminBase}/analysis/tables/${analysisTableId}/editor`, { waitUntil: 'networkidle' });
  const chartStep = analysisPage.locator('.pipeline-step[data-step-type="chart"]').last();
  await chartStep.waitFor({ state: 'visible', timeout: 45_000 });
  await chartStep.click();
  await waitForChart(analysisPage);
  report.surfaces.analysis = await chartEvidence(analysisPage);
  assertChartEvidence('分析表', report.surfaces.analysis);
  report.navigation.analysis = await exerciseCategoryNavigation(analysisPage, '分析表', report.surfaces.analysis);
  report.screenshots.analysis = await capture(analysisPage, '01-analysis-editor.png');

  const editorPage = await browser.newPage({ viewport: { width: 1600, height: 960 } });
  report.pages.editor = observePage(editorPage, 'editor');
  await installToken(editorPage, adminBase, adminToken);
  await editorPage.goto(`${adminBase}/dashboard-center/dashboards/${dashboardId}/editor`, { waitUntil: 'networkidle' });
  await editorPage.getByRole('button', { name: '大屏布局' }).click();
  await waitForChart(editorPage);
  report.surfaces.editorCommand = await chartEvidence(editorPage);
  assertChartEvidence('看板编辑器大屏布局', report.surfaces.editorCommand);
  report.navigation.editorCommand = await exerciseCategoryNavigation(editorPage, '看板编辑器大屏布局', report.surfaces.editorCommand);
  report.componentResize = await exerciseComponentResize(editorPage);
  report.screenshots.editorCommand = await capture(editorPage, '02-dashboard-editor-command.png');
  await editorPage.getByRole('button', { name: '业务布局' }).click();
  await editorPage.waitForTimeout(800);
  await waitForChart(editorPage);
  report.surfaces.editorBusiness = await chartEvidence(editorPage);
  assertChartEvidence('看板编辑器业务布局', report.surfaces.editorBusiness, { businessChartSurface: true });
  report.surfaces.editorBusinessComponents = await componentSurfaceEvidence(editorPage);
  assertBusinessSurfaceEvidence('看板编辑器业务布局', report.surfaces.editorBusinessComponents);
  report.navigation.editorBusiness = await exerciseCategoryNavigation(editorPage, '看板编辑器业务布局', report.surfaces.editorBusiness);
  report.screenshots.editorBusiness = await capture(editorPage, '03-dashboard-editor-business.png');
  await editorPage.getByRole('button', { name: '大屏布局' }).click();
  await waitForChart(editorPage);
  const resizeTargetBeforeSave = await editorComponentLogicalRect(editorPage, report.componentResize.componentId);
  assert.ok(resizeTargetBeforeSave, '切回大屏布局后必须恢复本次缩放结果');
  dashboardMutated = true;
  const savedConfig = await saveAndPublishEditorGeometry(editorPage);
  const previewLayoutIsBusiness = savedConfig.canvasStyle?.layoutMode === 'business';

  const previewPage = await browser.newPage({ viewport: { width: 1600, height: 960 } });
  report.pages.preview = observePage(previewPage, 'preview');
  await installToken(previewPage, adminBase, adminToken);
  await previewPage.goto(`${adminBase}/dashboard-center/dashboards/${dashboardId}/preview`, { waitUntil: 'networkidle' });
  await waitForChart(previewPage);
  report.surfaces.preview = await chartEvidence(previewPage);
  assertChartEvidence('管理预览', report.surfaces.preview, {
    businessChartSurface: previewLayoutIsBusiness,
    commandScreenChartSurface: !previewLayoutIsBusiness,
  });
  report.navigation.preview = await exerciseCategoryNavigation(previewPage, '管理预览', report.surfaces.preview);
  report.screenshots.preview = await capture(previewPage, '04-dashboard-preview.png');

  const portalPage = await browser.newPage({ viewport: { width: 1024, height: 640 } });
  report.pages.portal = observePage(portalPage, 'portal');
  await installToken(portalPage, portalBase, portalToken);
  await portalPage.goto(`${portalBase}/dashboards/${dashboardId}`, { waitUntil: 'domcontentloaded' });
  await waitForChart(portalPage);
  const portalLayoutIsBusiness = await portalPage.locator('.dashboard-layout--business').count() > 0;
  report.surfaces.portalCompact = await chartEvidence(portalPage);
  assertChartEvidence('用户端紧凑视窗', report.surfaces.portalCompact, {
    businessChartSurface: portalLayoutIsBusiness,
    commandScreenChartSurface: !portalLayoutIsBusiness,
  });
  report.navigation.portalCompact = await exerciseCategoryNavigation(portalPage, '用户端紧凑视窗', report.surfaces.portalCompact);
  await portalPage.setViewportSize({ width: 1600, height: 960 });
  await portalPage.waitForTimeout(800);
  await waitForChart(portalPage);
  report.surfaces.portal = await chartEvidence(portalPage);
  assertChartEvidence('用户端', report.surfaces.portal, {
    businessChartSurface: portalLayoutIsBusiness,
    commandScreenChartSurface: !portalLayoutIsBusiness,
  });
  report.navigation.portal = await exerciseCategoryNavigation(portalPage, '用户端', report.surfaces.portal);
  report.fontRecovery = assertLabelFontRecovery(
    '用户端 1024×640→1600×960',
    report.navigation.portalCompact.atTail,
    report.surfaces.portal,
  );
  report.screenshots.portal = await capture(portalPage, '05-portal-dashboard.png');
  report.geometryRoundTrip = await verifySavedGeometryRoundTrip({
    editorPage,
    previewPage,
    portalPage,
    componentId: report.componentResize.componentId,
    expectedRect: resizeTargetBeforeSave,
    savedConfig,
  });

  Object.values(report.pages).forEach((pageEvidence) => {
    assert.deepEqual(pageEvidence.consoleErrors, [], `${pageEvidence.name} 不得出现控制台 error`);
    assert.deepEqual(pageEvidence.consoleWarnings, [], `${pageEvidence.name} 不得出现控制台 warning`);
    assert.deepEqual(pageEvidence.failedApiResponses, [], `${pageEvidence.name} 不得出现失败 API 响应`);
  });

  const reportPath = resolve(outputDir, 'visual-evidence.json');
  await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  console.log(JSON.stringify({
    ok: true,
    reportPath,
    screenshots: report.screenshots,
    chartCounts: Object.fromEntries(Object.entries(report.surfaces).map(([key, charts]) => [key, charts.length])),
    comboEvidence: Object.fromEntries(Object.entries(report.surfaces).map(([key, charts]) => {
      const combo = charts.find((chart) => chart.chartType === 'combo');
      return [key, combo ? {
        title: combo.title,
        axisTextCount: combo.axisTexts.length,
        seriesTextCount: combo.seriesTexts.length,
        legendTextCount: combo.legendTexts.length,
      } : null];
    })),
  }, null, 2));
} catch (error) {
  qaFailure = error;
} finally {
  try {
    if (dashboardMutated) {
      report.restore = await restoreDashboardAfterQa(dashboardConfig, dashboardWasPublished);
    }
  } catch (restoreError) {
    if (!qaFailure) throw restoreError;
    qaFailure.message += `；恢复失败：${restoreError instanceof Error ? restoreError.message : String(restoreError)}`;
  } finally {
    await browser.close();
  }
}
if (qaFailure) throw qaFailure;
