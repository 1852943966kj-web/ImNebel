import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright';

const apiBase = process.env.QA_API_BASE || 'http://localhost:3000';
const adminBase = process.env.QA_ADMIN_BASE || 'http://localhost:5173';
const portalBase = process.env.QA_PORTAL_BASE || 'http://localhost:5174';
const dashboardId = process.env.QA_DASHBOARD_ID || '20';
const artifactDir = '.tmp/prototype-real-page-qa';
const validDashboardLayoutModes = new Set(['business', 'commandScreen']);
const allowedConsoleWarningPattern = /Canvas2D: Multiple readback operations using getImageData are faster with the willReadFrequently attribute set to true/;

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
  const data = await apiJson('/api/common/auth/login', {
    method: 'POST',
    body: { username, password },
  });
  const token = data?.accessToken;
  assert.ok(token, `login must return accessToken for ${username}`);
  return token;
}

function firstText(value) {
  return String(value ?? '').trim();
}

function assertCanvasThemeContract({ adminConfig, portalDetail }) {
  const adminThemeId = firstText(adminConfig?.canvasStyle?.themeId);
  const adminLayoutMode = firstText(adminConfig?.canvasStyle?.layoutMode);
  const portalThemeId = firstText(portalDetail?.canvasStyle?.themeId);
  const portalLayoutMode = firstText(portalDetail?.canvasStyle?.layoutMode);
  const portalSnapshotThemeId = firstText(portalDetail?.themeSnapshot?.id);

  assert.ok(adminThemeId, 'admin dashboard canvas themeId must be present');
  assert.ok(validDashboardLayoutModes.has(adminLayoutMode), `admin dashboard layoutMode must be valid: ${adminLayoutMode}`);
  assert.equal(portalThemeId, adminThemeId, 'portal dashboard canvas theme must match admin config');
  assert.equal(portalLayoutMode, adminLayoutMode, 'portal dashboard layoutMode must match admin config');
  assert.equal(portalSnapshotThemeId, adminThemeId, 'portal dashboard theme snapshot must match the published canvas theme');
}

function seriesHasVisibleValueLabels(series) {
  return (series || []).some((item) => {
    if (item?.label?.show === true) return true;
    return (item?.data || []).some((datum) =>
      datum && typeof datum === 'object' && !Array.isArray(datum) && datum.label?.show === true,
    );
  });
}

function chartSeriesColorKind(series) {
  const color = series?.itemStyle?.color;
  if (typeof color === 'string' && color.trim()) return 'solid';
  if (color && typeof color === 'object' && firstText(color.type)) return firstText(color.type);
  return '';
}

function assertThemedBarSeriesColor(series, context) {
  const colorKind = chartSeriesColorKind(series);
  assert.ok(
    colorKind === 'solid' || colorKind === 'linear',
    `${context} must use a themed solid color or gradient, got ${colorKind || 'empty'}`,
  );
}

function unexpectedConsoleMessages(messages) {
  return messages.filter((message) => !allowedConsoleWarningPattern.test(message));
}

function sharedGeometryLabelCount(option) {
  try {
    const signature = JSON.parse(firstText(option?.geometrySignature) || '{}');
    return Array.isArray(signature?.labels?.items) ? signature.labels.items.length : 0;
  } catch {
    return 0;
  }
}

function chartHasReadableValueLabels(option) {
  return option?.hasVisibleValueLabels === true || sharedGeometryLabelCount(option) > 0;
}

function findAnalysisTableId(config) {
  const components = Array.isArray(config?.components) ? config.components : [];
  const preferred = components.find((component) =>
    firstText(component?.viewConfig?.title || component?.title || component?.label).includes('主产品销售额') &&
    firstText(component?.viewConfig?.analysisTableId || component?.viewConfig?.sourceRef?.analysisTableId),
  );
  const fallback = components.find((component) =>
    firstText(component?.viewConfig?.analysisTableId || component?.viewConfig?.sourceRef?.analysisTableId),
  );
  return firstText(
    preferred?.viewConfig?.analysisTableId ||
    preferred?.viewConfig?.sourceRef?.analysisTableId ||
    fallback?.viewConfig?.analysisTableId ||
    fallback?.viewConfig?.sourceRef?.analysisTableId,
  );
}

async function installToken(page, baseUrl, token) {
  await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
  await page.evaluate((value) => localStorage.setItem('accessToken', value), token);
}

async function openAuthed(page, baseUrl, path, token) {
  await installToken(page, baseUrl, token);
  await page.goto(new URL(path, baseUrl).toString(), { waitUntil: 'networkidle' });
  if (new URL(page.url()).pathname === '/login') {
    throw new Error(`auth token was not accepted for ${baseUrl}${path}`);
  }
}

async function launchQaBrowser() {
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

async function renderedCategoryAxisEvidence(page) {
  return page.evaluate(async () => {
    const compactText = (value) => String(value || '').replace(/\s+/g, '').trim();
    const categoryTextMatches = (rendered, expected) => {
      const text = compactText(rendered);
      const label = compactText(expected);
      if (!text || !label) return false;
      if (text === label) return true;
      if (text.endsWith('...')) {
        const prefix = text.slice(0, -3);
        return prefix.length >= 2 && label.startsWith(prefix);
      }
      if (text.startsWith('...')) {
        const suffix = text.slice(3);
        return suffix.length >= 2 && label.endsWith(suffix);
      }
      return text.length >= 2 && label.includes(text);
    };
    const resourceUrl = performance.getEntriesByType('resource')
      .map((entry) => entry.name)
      .find((name) => /\/echarts_core\.js(?:\?|$)/.test(name));
    if (!resourceUrl) return { error: '未加载 ECharts 运行时模块', charts: [] };
    const { getInstanceByDom } = await import(resourceUrl);
    const charts = Array.from(document.querySelectorAll('.runtime-chart-echarts')).flatMap((node) => {
      const instance = getInstanceByDom(node);
      if (!instance) return [];
      const option = instance.getOption();
      const axes = [...(option.xAxis || []), ...(option.yAxis || [])]
        .filter((axis) => axis?.type === 'category' && Array.isArray(axis?.data));
      const renderedText = new Set(
        instance.getZr().storage.getDisplayList()
          .map((item) => String(item?.style?.text || ''))
          .filter(Boolean),
      );
      return axes.map((axis) => {
        const expectedLabels = axis.data.map((item) => String(item || '')).filter(Boolean);
        const formatter = axis?.axisLabel?.formatter;
        const formattedLabels = expectedLabels.flatMap((label, index) => {
          if (typeof formatter === 'function') {
            const formatted = formatter(label, index);
            return String(formatted || '').split('\n').filter(Boolean);
          }
          if (typeof formatter === 'string' && formatter.includes('{value}')) {
            return [formatter.replace('{value}', label)];
          }
          return [label];
        });
        const matchedCategoryLabels = [...renderedText].filter((text) =>
          formattedLabels.some((label) => categoryTextMatches(text, label))
            || expectedLabels.some((label) => categoryTextMatches(text, label)),
        );
        return {
          chartType: node.closest('.runtime-chart-renderer')?.getAttribute('data-chart-type') || '',
          expectedLabels,
          formattedLabels,
          renderedLabels: matchedCategoryLabels,
        };
      });
    });
    return { charts };
  });
}

function assertRenderedCategoryAxisLabels(evidence, context) {
  assert.equal(evidence.error, undefined, `${context} 无法读取 ECharts 运行时实例：${evidence.error}`);
  assert.ok(evidence.charts.length > 0, `${context} 必须至少渲染一条分类轴`);
  for (const chart of evidence.charts) {
    assert.ok(chart.expectedLabels.length > 0, `${context} 分类轴必须有数据`);
    assert.ok(
      chart.renderedLabels.length > 0,
      `${context} 分类轴配置存在但没有实际绘制文字：${JSON.stringify(chart)}`,
    );
  }
}

async function portalEvidence(browser, token) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on('console', (message) => {
    if (['error', 'warning'].includes(message.type())) errors.push(`${message.type()}: ${message.text()}`);
  });
  try {
    await openAuthed(page, portalBase, `/dashboards/${dashboardId}`, token);
    await page.locator('[data-runtime-chart-option]').first().waitFor({ state: 'attached', timeout: 45_000 });
    await page.screenshot({ path: `${artifactDir}/portal-dashboard.png`, fullPage: false });
    const evidence = await page.evaluate(() => {
      const seriesHasVisibleValueLabels = (series) => (series || []).some((item) => {
        if (item?.label?.show === true) return true;
        return (item?.data || []).some((datum) =>
          datum && typeof datum === 'object' && !Array.isArray(datum) && datum.label?.show === true,
        );
      });
      const view = document.querySelector('.dashboard-view');
      const canvas = document.querySelector('.portal-presentation-canvas');
      const widgets = Array.from(document.querySelectorAll('.portal-widget-card'));
      const optionNodes = Array.from(document.querySelectorAll('[data-runtime-chart-option]'));
      const parsedOptions = optionNodes.flatMap((node) => {
        const raw = node.getAttribute('data-runtime-chart-option') || '{}';
        try {
          const option = JSON.parse(raw);
          return [{
            chartType: node.getAttribute('data-chart-type'),
            geometrySignature: node.getAttribute('data-geometry-signature') || '',
            title: option?.title?.text || '',
            backgroundColor: option?.backgroundColor,
            xAxis: option?.xAxis,
            yAxis: option?.yAxis,
            grid: option?.grid,
            series: option?.series,
            hasVisibleValueLabels: seriesHasVisibleValueLabels(option?.series),
            widgetBackground: getComputedStyle(node.closest('.portal-widget-card') || node).backgroundColor,
            rendererTextColor: getComputedStyle(node).color,
          }];
        } catch {
          return [];
        }
      });
      return {
        url: location.href,
        bodyText: document.body.innerText.replace(/\s+/g, ' ').slice(0, 500),
        viewVars: view ? {
          canvas: getComputedStyle(view).getPropertyValue('--portal-surface-canvas').trim(),
          component: getComputedStyle(view).getPropertyValue('--portal-surface-component').trim(),
          textPrimary: getComputedStyle(view).getPropertyValue('--portal-text-primary').trim(),
          textSecondary: getComputedStyle(view).getPropertyValue('--portal-text-secondary').trim(),
        } : null,
        canvasBackground: canvas ? getComputedStyle(canvas).backgroundColor : '',
        widgetCount: widgets.length,
        whiteWidgetCount: widgets.filter((node) => {
          const bg = getComputedStyle(node).backgroundColor.replace(/\s+/g, '');
          return bg === 'rgb(255,255,255)' || bg === 'rgba(255,255,255,1)';
        }).length,
        runtimeTitles: Array.from(document.querySelectorAll('.runtime-chart-title')).map((node) => {
          const rect = node.getBoundingClientRect();
          const style = getComputedStyle(node);
          return {
            text: node.textContent?.trim() || '',
            width: Math.round(rect.width),
            height: Math.round(rect.height),
            fontSize: Number.parseFloat(style.fontSize) || 0,
            color: style.color,
          };
        }),
        options: parsedOptions,
        hasToolbar: Boolean(document.querySelector('.dashboard-toolbar')),
      };
    });
    const renderedCategoryAxes = await renderedCategoryAxisEvidence(page);
    assertRenderedCategoryAxisLabels(renderedCategoryAxes, 'portal');
    const horizontal = evidence.options.find((option) => option.chartType === 'horizontalBar')
      || evidence.options.find((option) => option.yAxis?.type === 'category');
    assert.ok(horizontal, 'portal must render at least one horizontal/category chart option');
    assert.ok(firstText(horizontal.geometrySignature), 'portal horizontal/category chart must expose shared geometry signature');
    assert.ok(Array.isArray(horizontal.yAxis?.data) && horizontal.yAxis.data.length > 0, 'portal yAxis.data must be visible and non-empty');
    assert.equal(horizontal.yAxis?.axisLabel?.interval, 0, 'portal horizontal y-axis labels must show all categories');
    assert.ok(firstText(horizontal.yAxis?.axisLabel?.color), 'portal y-axis label color must be set by theme tokens');
    assert.ok(firstText(horizontal.xAxis?.axisLabel?.color), 'portal x-axis label color must be set by theme tokens');
    assert.ok(Number(horizontal.yAxis?.axisLabel?.width || 0) >= 120, 'portal horizontal y-axis labels must reserve readable label width');
    assert.ok(evidence.runtimeTitles.length >= 4, 'portal must visibly render shared chart titles in the dashboard DOM');
    for (const requiredTitle of ['目标完成度', '店铺销售', '主产品销售额']) {
      assert.ok(
        evidence.runtimeTitles.some((item) => item.text.includes(requiredTitle) && item.height > 0 && item.fontSize >= 12),
        `portal must visibly render chart title: ${requiredTitle}`,
      );
    }
    assert.equal(horizontal.backgroundColor, 'transparent', 'portal chart plot background must be transparent');
    assertThemedBarSeriesColor(horizontal.series?.[0], 'portal bar series');
    for (const option of evidence.options.filter((item) => ['bar', 'horizontalBar', 'combo', 'line', 'area'].includes(item.chartType))) {
      assert.equal(chartHasReadableValueLabels(option), true, `portal ${option.chartType} must keep readable value labels`);
    }
    assert.ok(firstText(evidence.viewVars?.canvas), 'portal canvas must expose a resolved theme canvas token');
    assert.ok(firstText(evidence.viewVars?.textPrimary), 'portal canvas must expose a readable primary text token');
    assert.equal(evidence.whiteWidgetCount, 0, 'portal widgets must blend with the themed canvas instead of rendering opaque white cards');
    assert.deepEqual(unexpectedConsoleMessages(errors), [], `portal console must stay clean: ${JSON.stringify(errors)}`);
    return { ...evidence, checkedHorizontal: horizontal, renderedCategoryAxes };
  } finally {
    await page.close();
  }
}

async function editorEvidence(browser, token) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  try {
    await openAuthed(page, adminBase, `/dashboard-center/dashboards/${dashboardId}/editor`, token);
    await page.locator('.layout-mode-switch button').first().waitFor({ state: 'visible', timeout: 45_000 });
    await page.locator('[data-runtime-chart-option]').first().waitFor({ state: 'attached', timeout: 45_000 });
    const before = await page.evaluate(() => Array.from(document.querySelectorAll('.layout-mode-switch button')).map((button) => ({
      text: button.textContent?.trim(),
      pressed: button.getAttribute('aria-pressed'),
      className: button.className,
    })));
    await page.getByRole('button', { name: '业务布局', exact: true }).click();
    await page.waitForTimeout(600);
    const afterBusiness = await page.evaluate(() => ({
      buttons: Array.from(document.querySelectorAll('.layout-mode-switch button')).map((button) => ({
        text: button.textContent?.trim(),
        pressed: button.getAttribute('aria-pressed'),
      })),
      canvasBackground: getComputedStyle(document.querySelector('.canvas-grid')).backgroundColor,
      componentRects: Array.from(document.querySelectorAll('.editor-component')).map((node) => {
        const rect = node.getBoundingClientRect();
        return {
          id: node.getAttribute('data-component-id') || '',
          left: Math.round(rect.left),
          top: Math.round(rect.top),
          width: Math.round(rect.width),
          height: Math.round(rect.height),
        };
      }),
      runtimeTitles: Array.from(document.querySelectorAll('.runtime-chart-title')).map((node) => {
        const style = getComputedStyle(node);
        const rect = node.getBoundingClientRect();
        return {
          text: node.textContent?.trim() || '',
          fontSize: Number.parseFloat(style.fontSize) || 0,
          screenHeight: rect.height,
        };
      }),
    }));
    await page.getByRole('button', { name: '大屏布局', exact: true }).click();
    await page.waitForTimeout(600);
    const afterCommand = await page.evaluate(() => {
      const seriesHasVisibleValueLabels = (series) => (series || []).some((item) => {
        if (item?.label?.show === true) return true;
        return (item?.data || []).some((datum) =>
          datum && typeof datum === 'object' && !Array.isArray(datum) && datum.label?.show === true,
        );
      });
      return {
      buttons: Array.from(document.querySelectorAll('.layout-mode-switch button')).map((button) => ({
        text: button.textContent?.trim(),
        pressed: button.getAttribute('aria-pressed'),
      })),
      hasKeyboardLayoutText: document.body.innerText.includes('键盘布局调整'),
      editorSurfaces: (() => {
        const surface = (selector) => {
          const node = document.querySelector(selector);
          return node ? getComputedStyle(node).backgroundColor : '';
        };
        return {
          shell: surface('.dashboard-editor'),
          leftPanel: surface('.analysis-source-panel'),
          rightPanel: surface('.editor-right'),
          workbench: surface('.canvas-workbench'),
        };
      })(),
      canvasScale: (() => {
        const node = document.querySelector('.canvas-scaler');
        if (!node) return 1;
        const transform = getComputedStyle(node).transform;
        const matrix = transform && transform !== 'none'
          ? transform.match(/matrix\(([^)]+)\)/)
          : null;
        if (!matrix) return 1;
        const [a, b] = matrix[1].split(',').map((value) => Number(value.trim()));
        return Number.isFinite(a) && Number.isFinite(b) ? Math.hypot(a, b) : 1;
      })(),
      runtimeTitles: Array.from(document.querySelectorAll('.runtime-chart-title')).map((node) => {
        const style = getComputedStyle(node);
        const rect = node.getBoundingClientRect();
        return {
          text: node.textContent?.trim() || '',
          fontSize: Number.parseFloat(style.fontSize) || 0,
          screenHeight: rect.height,
        };
      }),
      canvasBackground: getComputedStyle(document.querySelector('.canvas-grid')).backgroundColor,
      componentRects: Array.from(document.querySelectorAll('.editor-component')).map((node) => {
        const rect = node.getBoundingClientRect();
        return {
          id: node.getAttribute('data-component-id') || '',
          left: Math.round(rect.left),
          top: Math.round(rect.top),
          width: Math.round(rect.width),
          height: Math.round(rect.height),
        };
      }),
      options: Array.from(document.querySelectorAll('[data-runtime-chart-option]')).flatMap((node) => {
        try {
          const option = JSON.parse(node.getAttribute('data-runtime-chart-option') || '{}');
          return [{
            chartType: node.getAttribute('data-chart-type'),
            geometrySignature: node.getAttribute('data-geometry-signature') || '',
            xAxis: option?.xAxis,
            yAxis: option?.yAxis,
            grid: option?.grid,
            series: option?.series,
            hasVisibleValueLabels: seriesHasVisibleValueLabels(option?.series),
            backgroundColor: option?.backgroundColor,
            widgetBackground: getComputedStyle(node.closest('.editor-component') || node).backgroundColor,
          }];
        } catch {
          return [];
        }
      }),
    };
    });
    const renderedCategoryAxes = await renderedCategoryAxisEvidence(page);
    assertRenderedCategoryAxisLabels(renderedCategoryAxes, '看板编辑器');
    await page.screenshot({ path: `${artifactDir}/admin-editor.png`, fullPage: false });
    assert.equal(
      before.filter((item) => item.pressed === 'true').length,
      1,
      'editor must expose exactly one active layout before switching',
    );
    assert.equal(afterBusiness.buttons.find((item) => item.text === '业务布局')?.pressed, 'true', 'business layout click must update pressed state');
    assert.equal(afterCommand.buttons.find((item) => item.text === '大屏布局')?.pressed, 'true', 'command layout click must update pressed state');
    assert.ok(afterBusiness.componentRects.length > 0, 'business layout click must leave visible canvas components');
    assert.ok(afterCommand.componentRects.length > 0, 'command layout click must leave visible canvas components');
    assert.equal(afterBusiness.componentRects.length, 9, 'business layout must materialize exactly the prototype slots without duplicate residual metrics');
    assert.equal(afterCommand.componentRects.length, 8, 'command layout must materialize exactly the command-screen prototype slots');
    assert.notEqual(
      JSON.stringify(afterBusiness.componentRects),
      JSON.stringify(afterCommand.componentRects),
      'business and command layout clicks must produce different visible canvas geometry',
    );
    assert.equal(afterCommand.hasKeyboardLayoutText, false, 'editor must not show useless keyboard layout adjustment text');
    for (const [name, background] of Object.entries(afterCommand.editorSurfaces)) {
      const match = String(background).match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
      assert.ok(match, `editor ${name} surface background must be inspectable`);
      const [, r, g, b] = match.map(Number);
      assert.ok(
        r >= 238 && g >= 238 && b >= 238 && Math.abs(g - b) <= 18,
        `editor ${name} surface must stay neutral white/gray instead of cyan glass: ${background}`,
      );
    }
    assert.ok(afterCommand.runtimeTitles.length > 0, 'editor must visibly render shared chart titles');
    const titleEffectivePixels = afterCommand.runtimeTitles
      .filter((item) => firstText(item.text))
      .map((item) => item.fontSize * afterCommand.canvasScale);
    assert.ok(titleEffectivePixels.length > 0, 'editor chart titles must have non-empty text');
    assert.ok(
      Math.min(...titleEffectivePixels) >= 11,
      `editor chart titles must remain readable after canvas scaling: ${JSON.stringify(afterCommand.runtimeTitles)}`,
    );
    const editorCategory = afterCommand.options.find((option) => option.yAxis?.type === 'category' || option.xAxis?.type === 'category');
    assert.ok(editorCategory, 'editor must render a category chart option after command layout is restored');
    assert.ok(firstText(editorCategory.geometrySignature), 'editor category chart must expose shared geometry signature');
    const categoryAxis = editorCategory.yAxis?.type === 'category' ? editorCategory.yAxis : editorCategory.xAxis;
    assert.ok(firstText(categoryAxis?.axisLabel?.color), 'editor category axis label color must be visible');
    assert.equal(categoryAxis?.axisLabel?.interval, 0, 'editor category axis labels must stay visible in command layout');
    assert.equal(editorCategory.backgroundColor, 'transparent', 'editor chart plot background must stay transparent');
    const editorHorizontal = afterCommand.options.find((option) => option.chartType === 'horizontalBar');
    assert.ok(Number(editorHorizontal?.yAxis?.axisLabel?.width || 0) >= 120, 'editor horizontal bar labels must reserve readable label width');
    const editorCombo = afterCommand.options.find((option) => option.chartType === 'combo' && Array.isArray(option.series));
    if (editorCombo) {
      const barColors = editorCombo.series
        .filter((series) => series?.type === 'bar')
        .map((series) => JSON.stringify(series?.itemStyle?.color));
      assert.equal(new Set(barColors).size, barColors.length, 'editor combo bar series must use distinct themed colors');
    }
    for (const option of afterCommand.options.filter((item) => ['bar', 'horizontalBar', 'combo', 'line', 'area'].includes(item.chartType))) {
      assert.equal(chartHasReadableValueLabels(option), true, `editor ${option.chartType} must keep readable value labels`);
    }
    return { before, afterBusiness, afterCommand, renderedCategoryAxes };
  } finally {
    await page.close();
  }
}

async function analysisEvidence(browser, token, analysisTableId) {
  if (!analysisTableId) return { skipped: true, reason: 'dashboard has no analysis table id' };
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  try {
    await openAuthed(page, adminBase, `/analysis/tables/${analysisTableId}/editor`, token);
    const chartStep = page.locator('.pipeline-step').filter({ hasText: '图表' }).first();
    await chartStep.waitFor({ state: 'visible', timeout: 45_000 });
    await chartStep.click();
    const horizontalSelector = '.pipeline-step[data-step-type="chart"][data-chart-type="horizontalBar"][data-chart-title="主产品销售额"]';
    const horizontalStep = page.locator(horizontalSelector).first();
    if (await horizontalStep.count()) {
      await horizontalStep.evaluate((node) => {
        node.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));
      });
    }
    if (await horizontalStep.count()) {
      await page.locator('[data-runtime-chart-option][data-chart-type="horizontalBar"]').first().waitFor({ state: 'attached', timeout: 45_000 });
    } else {
      await page.locator('[data-runtime-chart-option]').first().waitFor({ state: 'attached', timeout: 45_000 });
    }
    await page.screenshot({ path: `${artifactDir}/analysis-editor.png`, fullPage: false });
    const evidence = await page.evaluate(() => {
      const seriesHasVisibleValueLabels = (series) => (series || []).some((item) => {
        if (item?.label?.show === true) return true;
        return (item?.data || []).some((datum) =>
          datum && typeof datum === 'object' && !Array.isArray(datum) && datum.label?.show === true,
        );
    });
      const options = Array.from(document.querySelectorAll('[data-runtime-chart-option]')).flatMap((node) => {
        try {
          const option = JSON.parse(node.getAttribute('data-runtime-chart-option') || '{}');
          return [{
            chartType: node.getAttribute('data-chart-type'),
            geometrySignature: node.getAttribute('data-geometry-signature') || '',
            title: option?.title?.text || '',
            xAxis: option?.xAxis,
            yAxis: option?.yAxis,
            grid: option?.grid,
            series: option?.series,
            hasVisibleValueLabels: seriesHasVisibleValueLabels(option?.series),
            backgroundColor: option?.backgroundColor,
            rendererTextColor: getComputedStyle(node).color,
          }];
        } catch {
          return [];
        }
      });
      return {
        url: location.href,
        visibleText: document.body.innerText.replace(/\s+/g, ' ').slice(0, 500),
      runtimeTitles: Array.from(document.querySelectorAll('.runtime-chart-title')).map((node) => {
        const rect = node.getBoundingClientRect();
        const style = getComputedStyle(node);
        return {
          text: node.textContent?.trim() || '',
          height: Math.round(rect.height),
          fontSize: Number.parseFloat(style.fontSize) || 0,
        };
      }),
      options,
    };
  });
    const renderedCategoryAxes = await renderedCategoryAxisEvidence(page);
    assertRenderedCategoryAxisLabels(renderedCategoryAxes, '分析表编辑器');
    const categoryOption = evidence.options.find((option) => option.yAxis?.type === 'category' || option.xAxis?.type === 'category');
    assert.ok(categoryOption, 'analysis editor must render a category chart option');
    assert.ok(firstText(categoryOption.geometrySignature), 'analysis editor category chart must expose shared geometry signature');
    const categoryAxis = categoryOption.yAxis?.type === 'category' ? categoryOption.yAxis : categoryOption.xAxis;
    assert.ok(Array.isArray(categoryAxis?.data) && categoryAxis.data.length > 0, 'analysis editor category axis data must not disappear');
    assert.equal(categoryAxis?.axisLabel?.interval, 0, 'analysis editor category labels must be visible');
    assert.ok(firstText(categoryAxis?.axisLabel?.color), 'analysis editor category labels must have a readable theme color');
    assert.equal(categoryOption.backgroundColor, 'transparent', 'analysis editor chart plot background must stay transparent');
    assertThemedBarSeriesColor(categoryOption.series?.[0], 'analysis editor bar series');
    assert.equal(chartHasReadableValueLabels(categoryOption), true, 'analysis editor chart must keep readable value labels');
    assert.ok(
      evidence.runtimeTitles.some((item) => item.text && item.height > 0 && item.fontSize >= 12),
      'analysis editor must visibly render runtime chart title text',
    );
    if (categoryOption.chartType === 'horizontalBar') {
      assert.ok(Number(categoryAxis?.axisLabel?.width || 0) >= 120, 'analysis editor horizontal category labels must reserve readable width');
    }
    return { ...evidence, renderedCategoryAxes };
  } finally {
    await page.close();
  }
}

await mkdir(artifactDir, { recursive: true });
const adminToken = await login('admin', 'admin123');
const portalToken = await login('tmall_test', 'tmall123');
const adminConfig = await apiJson(`/api/admin/dashboards/${dashboardId}/config`, { token: adminToken });
const portalDetail = await apiJson(`/api/portal/dashboards/${dashboardId}`, { token: portalToken });
const adminPortalDetail = await apiJson(`/api/portal/dashboards/${dashboardId}`, { token: adminToken });
const analysisTableId = findAnalysisTableId(adminConfig);

assertCanvasThemeContract({ adminConfig, portalDetail });
assert.equal(adminPortalDetail.dashboardName, portalDetail.dashboardName, 'admin account must be able to verify the published dashboard in portal');

const browser = await launchQaBrowser();
try {
  const portal = await portalEvidence(browser, portalToken);
  const editor = await editorEvidence(browser, adminToken);
  const analysis = await analysisEvidence(browser, adminToken, analysisTableId);
  const report = {
    generatedAt: new Date().toISOString(),
    dashboardId,
    analysisTableId,
    api: {
      adminTheme: adminConfig.canvasStyle?.themeId,
      adminLayout: adminConfig.canvasStyle?.layoutMode,
      portalCanvasTheme: portalDetail.canvasStyle?.themeId,
      portalSnapshotTheme: portalDetail.themeSnapshot?.id || '',
    },
    portal,
    editor,
    analysis,
  };
  await writeFile(`${artifactDir}/report.json`, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  console.log(JSON.stringify({
    ok: true,
    analysisTableId,
    portalTheme: report.api.portalCanvasTheme,
    portalSnapshotTheme: report.api.portalSnapshotTheme,
    portalHorizontalCategories: portal.checkedHorizontal.yAxis.data.length,
    portalYAxisLabelColor: portal.checkedHorizontal.yAxis.axisLabel.color,
    portalBarColorKind: chartSeriesColorKind(portal.checkedHorizontal.series[0]),
    editorBusinessPressed: editor.afterBusiness.buttons.find((item) => item.text === '业务布局')?.pressed,
    editorCommandPressed: editor.afterCommand.buttons.find((item) => item.text === '大屏布局')?.pressed,
    analysisOptions: analysis.options?.length ?? 0,
  }, null, 2));
} finally {
  await browser.close();
}
