import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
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

function unwrap(payload) {
  return payload?.data ?? payload;
}

async function apiJson(path, { method = 'GET', token, body } = {}) {
  const response = await fetch(`${apiBase}${path}`, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!response.ok) throw new Error(`${method} ${path} failed: ${response.status}`);
  return unwrap(await response.json());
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

function observePage(page, name) {
  const evidence = { name, consoleErrors: [], failedApiResponses: [] };
  page.on('console', (message) => {
    if (message.type() === 'error') evidence.consoleErrors.push(message.text());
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
        return geometry.collectSeriesGeometry(
          model,
          metrics,
          seriesOption.type || '',
          categoryAxis ? visibleDataRange : undefined,
          { expectedLabelTexts, sourceDataCount: seriesOption.data?.length },
        );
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
      const horizontalBar = chartType === 'horizontalBar';
      const navigatorBand = horizontalBar ? 18 : 20;
      const navigatorAxisLength = Number(horizontalBar ? plotBounds?.height : plotBounds?.width);
      const minimumNavigatorSlot = horizontalBar
        ? Math.max(26, Math.max(configuredLabelHeight, renderedLabelHeight) * 2.4)
        : Math.max(32, longestCategoryWidth + 10, Math.max(configuredValueLabelWidth, renderedValueLabelWidth) * 1.15);
      const navigatorCapacity = Math.max(
        1,
        Math.floor(Math.max(0, navigatorAxisLength - navigatorBand) / Math.max(1, minimumNavigatorSlot)),
      );
      const navigatorRequired = geometry.cartesianChartTypes.includes(chartType)
        && sourceCategoryCount > navigatorCapacity;
      const seriesTexts = seriesGeometry.flatMap((series) => series.items
        .filter((item) => item.label)
        .map((item) => ({ text: item.text, dataIndex: item.dataIndex, ...item.label })));
      const legendModel = instance.getModel().getComponent('legend', 0);
      const legendTexts = groupTexts(legendModel ? instance.getViewOfComponentModel(legendModel)?.group : null, metrics);
      const seriesPointCounts = seriesGeometry.map((series, index) => (
        Array.isArray(option.series?.[index]?.data) ? option.series[index].data.length : series.totalDataCount
      ));
      const disclosureText = renderer.querySelector('.runtime-chart-disclosure')?.textContent?.trim() || '';
      const plotAreaRatio = plotBounds
        ? (plotBounds.width * plotBounds.height) / Math.max(1, hostRect.width * hostRect.height)
        : 0;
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
      });
      const canvas = host.querySelector('canvas');
      let nonTransparentSamples = 0;
      if (canvas) {
        const context = canvas.getContext('2d', { willReadFrequently: true });
        const pixels = context?.getImageData(0, 0, canvas.width, canvas.height).data;
        if (pixels) {
          const pixelStep = Math.max(4, Math.floor((canvas.width * canvas.height) / 60_000)) * 4;
          for (let index = 3; index < pixels.length; index += pixelStep) {
            if (pixels[index] > 0) nonTransparentSamples += 1;
          }
        }
      }
      return {
        chartType,
        title: renderer.querySelector('.runtime-chart-title')?.textContent?.trim() || '',
        width: Math.round(hostRect.width),
        height: Math.round(hostRect.height),
        chartRect,
        nonTransparentSamples,
        plotBounds,
        gridRect: plotBounds,
        plotAreaRatio,
        sourceCategoryCount,
        currentVisibleCategoryCount,
        visibleDataRange,
        sourceCategories,
        seriesPointCounts,
        navigator,
        navigatorCount: navigator.length,
        navigatorModelCount: dataZoomModels.length,
        navigatorRequired,
        navigatorCapacity,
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

function minimumRatioForSize(rect, chartType) {
  if (chartType === 'horizontalBar') return 0.56;
  if (rect.width <= 180 || rect.height <= 130) return 0.42;
  if (rect.width <= 260 || rect.height <= 180) return 0.56;
  return 0.7;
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
        chart.plotAreaRatio >= minimumRatioForSize(chart.chartRect, chart.chartType),
        `${surface} ${chart.title || chart.chartType} 绘图区利用率不足：${JSON.stringify({ plotAreaRatio: chart.plotAreaRatio, minimum: minimumRatioForSize(chart.chartRect, chart.chartType), chartRect: chart.chartRect, plotBounds: chart.plotBounds })}`,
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
      `${surface} ${chart.title || chart.chartType} 几何验收失败：${chart.geometryIssues.join('；')}；诊断=${JSON.stringify({ plotBounds: chart.plotBounds, chartRect: chart.chartRect, sourceCategoryCount: chart.sourceCategoryCount, currentVisibleCategoryCount: chart.currentVisibleCategoryCount, visibleDataRange: chart.visibleDataRange, localBindingDiagnostics, textOverlapPairs: chart.textOverlapPairs.slice(0, 4) })}`,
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
      combo.legend.length > 0 && combo.legendTexts.length > 0,
      `${surface} 组合图图例必须实际渲染：${JSON.stringify({ title: combo.title, legend: combo.legend, legendTexts: combo.legendTexts, series: combo.series })}`,
    );
  });
}

async function waitForRenderedFrame(page) {
  await page.evaluate(() => new Promise((resolveFrame) => {
    requestAnimationFrame(() => requestAnimationFrame(resolveFrame));
  }));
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
    const recovery = geometry.validateLabelFontRecovery(
      compact.localLabelPairs,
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
  assert.ok(strictlyRecoveredChartCount > 0, `${surface} 必须至少有一张空间充分的图表在放大后严格恢复字号`);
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
const analysisTableId = String(
  dashboardConfig.components?.find((component) => component?.viewConfig?.analysisTableId)?.viewConfig?.analysisTableId || '3',
);

const browser = await launchBrowser();
const report = { dashboardId, analysisTableId, screenshots: {}, surfaces: {}, navigation: {}, pages: {} };

try {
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
  report.screenshots.editorCommand = await capture(editorPage, '02-dashboard-editor-command.png');
  await editorPage.getByRole('button', { name: '业务布局' }).click();
  await editorPage.waitForTimeout(800);
  await waitForChart(editorPage);
  report.surfaces.editorBusiness = await chartEvidence(editorPage);
  assertChartEvidence('看板编辑器业务布局', report.surfaces.editorBusiness, { businessChartSurface: true });
  report.navigation.editorBusiness = await exerciseCategoryNavigation(editorPage, '看板编辑器业务布局', report.surfaces.editorBusiness);
  report.screenshots.editorBusiness = await capture(editorPage, '03-dashboard-editor-business.png');

  const previewPage = await browser.newPage({ viewport: { width: 1600, height: 960 } });
  report.pages.preview = observePage(previewPage, 'preview');
  await installToken(previewPage, adminBase, adminToken);
  await previewPage.goto(`${adminBase}/dashboard-center/dashboards/${dashboardId}/preview`, { waitUntil: 'networkidle' });
  await waitForChart(previewPage);
  report.surfaces.preview = await chartEvidence(previewPage);
  assertChartEvidence('管理预览', report.surfaces.preview, { businessChartSurface: true });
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
    report.surfaces.portalCompact,
    report.surfaces.portal,
  );
  report.screenshots.portal = await capture(portalPage, '05-portal-dashboard.png');

  Object.values(report.pages).forEach((pageEvidence) => {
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
} finally {
  await browser.close();
}
