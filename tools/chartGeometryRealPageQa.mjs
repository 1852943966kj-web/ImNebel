import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import vue from '@vitejs/plugin-vue';

const workspaceRoot = resolve('.');
const tempRoot = resolve('.tmp/chart-geometry-real-page-qa');
const harnessRoot = resolve(tempRoot, 'browser-probe');
const artifactDir = resolve('artifacts/chart-geometry-final');
const evidencePath = resolve(artifactDir, 'visual-evidence.json');

function issue(record, message) {
  return `${record.surface}: ${message}`;
}

function validateRecord(record) {
  const errors = [];
  for (const key of [
    'surface',
    'viewport',
    'signature',
    'sourceCategoryCount',
    'visibleRawWindow',
    'paintedPixels',
    'minimumContrast',
    'overlaps',
    'screenshot',
  ]) {
    if (!Object.hasOwn(record, key)) errors.push(issue(record, `missing ${key}`));
  }
  if (!String(record.signature || '').trim()) errors.push(issue(record, 'missing geometry signature'));
  if (record.chartType === 'scatter' || record.chartType === 'bubble') {
    if (!(Number(record.seriesPointCount) > 0)) errors.push(issue(record, 'seriesPointCount must be positive for scatter-like charts'));
  } else {
    if (!(Number(record.sourceCategoryCount) > 0)) errors.push(issue(record, 'sourceCategoryCount must be positive'));
    if (!(Number(record.axisCategoryCount) > 0)) errors.push(issue(record, 'axisCategoryCount must be positive for category charts'));
  }
  if (!(Number(record.renderedTextCount) > 0)) errors.push(issue(record, 'renderedTextCount must be positive'));
  if (!(Number(record.paintedPixels) > 0)) errors.push(issue(record, 'paintedPixels must be positive'));
  if (!(Number(record.minimumContrast) >= 4.5)) errors.push(issue(record, `minimumContrast ${record.minimumContrast} is below 4.5`));
  if (!Array.isArray(record.overlaps)) {
    errors.push(issue(record, 'overlaps must be an array'));
  } else if (record.overlaps.length) {
    errors.push(issue(record, `overlaps must be empty: ${JSON.stringify(record.overlaps)}`));
  }
  const start = Number(record.visibleRawWindow?.startRawIndex);
  const end = Number(record.visibleRawWindow?.endRawIndex);
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end < start) {
    errors.push(issue(record, 'visibleRawWindow must contain a valid raw index range'));
  }
  return errors;
}

function validateEvidence(evidence) {
  const records = Array.isArray(evidence?.records) ? evidence.records : [];
  const errors = [];
  if (!records.length) errors.push('evidence must include at least one rendered record');
  for (const record of records) errors.push(...validateRecord(record));
  return errors;
}

function runSelfTest() {
  const good = {
    surface: 'self-test-good',
    chartType: 'horizontalBar',
    viewport: { width: 600, height: 320 },
    signature: '{"ok":true}',
    sourceRowCount: 21,
    axisCategoryCount: 21,
    seriesPointCount: 21,
    renderedTextCount: 12,
    sourceCategoryCount: 21,
    visibleRawWindow: { startRawIndex: 0, endRawIndex: 20 },
    paintedPixels: 4200,
    minimumContrast: 7.2,
    overlaps: [],
    screenshot: 'self-test-good.png',
  };
  assert.deepEqual(validateEvidence({ records: [good] }), []);
  const errors = validateEvidence({
    records: [
      { ...good, surface: 'empty-canvas', paintedPixels: 0 },
      { ...good, surface: 'low-contrast', minimumContrast: 2.1 },
      { ...good, surface: 'overlap', overlaps: [{ a: 'label-a', b: 'label-b' }] },
      { ...good, surface: 'missing-signature', signature: '' },
      { ...good, surface: 'missing-categories', sourceCategoryCount: 0 },
      { ...good, surface: 'missing-axis-categories', axisCategoryCount: 0 },
      { ...good, surface: 'missing-scatter-points', chartType: 'scatter', sourceCategoryCount: 0, axisCategoryCount: 0, seriesPointCount: 0 },
    ],
  }).join('\n');
  for (const expected of [
    'empty-canvas: paintedPixels must be positive',
    'low-contrast: minimumContrast 2.1 is below 4.5',
    'overlap: overlaps must be empty',
    'missing-signature: missing geometry signature',
    'missing-categories: sourceCategoryCount must be positive',
    'missing-axis-categories: axisCategoryCount must be positive for category charts',
    'missing-scatter-points: seriesPointCount must be positive for scatter-like charts',
  ]) {
    assert.match(errors, new RegExp(expected.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  }
  console.log('chart geometry real page QA self-test passed');
}

function harnessSource() {
  return `
    import { createApp, h, nextTick } from 'vue';
    import { getInstanceByDom } from 'echarts/core';
    import RuntimeChartRenderer from '../../../apps/shared/components/RuntimeChartRenderer.vue';
    import { resolveDashboardThemeRuntime } from '../../../apps/shared/dashboardThemeRuntime.ts';

    const theme = resolveDashboardThemeRuntime({ layoutMode: 'business', themeId: 'business-mist-light' });
    const settle = async () => {
      await nextTick();
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      await new Promise((resolve) => setTimeout(resolve, 60));
    };
    const horizontalRows = Array.from({ length: 163 }, (_, index) => ({
      category: '主产品' + (index + 1),
      revenue: 120 + index * 3,
      cost: 72 + index * 2,
    }));
    const comboRows = Array.from({ length: 21 }, (_, index) => ({
      category: '门店' + (index + 1),
      revenue: 80 + index * 5,
      rate: 58 + index,
    }));
    const scatterRows = Array.from({ length: 18 }, (_, index) => ({
      x: 10 + index * 2,
      profit: 20 + index * 4,
      category: '样本' + (index + 1),
    }));
    const fixtures = [
      {
        surface: 'dashboard-editor',
        width: 600,
        height: 320,
        spec: {
          id: 'qa-dashboard-horizontal', version: 2, chartType: 'horizontalBar', title: '主产品销售额',
          dataSource: { kind: 'analysis', analysisTableId: 'qa' },
          dimensions: [{ id: 'category', field: 'category', displayName: '主产品' }],
          measures: [
            { id: 'revenue', kind: 'value', field: 'revenue', displayName: '收入', aggregation: 'SUM' },
            { id: 'cost', kind: 'value', field: 'cost', displayName: '成本', aggregation: 'SUM' },
          ],
          encodings: { x: ['category'], y: ['revenue', 'cost'] },
          visual: { label: { visible: true }, bar: { categoryGapPercent: 18, seriesGapPercent: 10 } },
          interaction: { tooltip: true, legend: true, clickBehavior: 'none' },
        },
        rows: horizontalRows,
      },
      {
        surface: 'analysis-editor',
        width: 600,
        height: 320,
        spec: {
          id: 'qa-analysis-combo', version: 2, chartType: 'combo', title: '店铺销售与完成率',
          dataSource: { kind: 'analysis', analysisTableId: 'qa' },
          dimensions: [{ id: 'category', field: 'category', displayName: '店铺' }],
          measures: [
            { id: 'revenue', kind: 'value', field: 'revenue', displayName: '销售额', aggregation: 'SUM' },
            { id: 'rate', kind: 'value', field: 'rate', displayName: '完成率', aggregation: 'AVG', format: { unitSuffix: '%', decimalPlaces: 0 } },
          ],
          encodings: { x: ['category'], y: ['revenue', 'rate'], bar: ['revenue'], line: ['rate'] },
          visual: { label: { visible: true } },
          interaction: { tooltip: true, legend: true, clickBehavior: 'none' },
        },
        rows: comboRows,
      },
      {
        surface: 'portal-dashboard',
        width: 600,
        height: 320,
        spec: {
          id: 'qa-portal-scatter', version: 2, chartType: 'scatter', title: '利润分布',
          dataSource: { kind: 'analysis', analysisTableId: 'qa' },
          dimensions: [{ id: 'x', field: 'x', displayName: '客单价' }],
          measures: [{ id: 'profit', kind: 'value', field: 'profit', displayName: '利润', aggregation: 'SUM' }],
          encodings: { x: ['x'], y: ['profit'] },
          visual: { label: { visible: true } },
          interaction: { tooltip: true, legend: true, clickBehavior: 'none' },
        },
        rows: scatterRows,
      },
    ];

    function resultFor(rows, sourceFingerprint) {
      return {
        state: 'ready',
        rows,
        categories: rows.map((row) => String(row.category ?? row.x)),
        series: [],
        diagnostics: [],
        sourceFingerprint,
      };
    }

    function axisArray(value) {
      return Array.isArray(value) ? value : value ? [value] : [];
    }
    function parseRgb(value) {
      const match = String(value || '').match(/rgba?\\(([^)]+)\\)/);
      if (!match) return null;
      const [r, g, b, a = '1'] = match[1].split(',').map((item) => Number.parseFloat(item));
      return Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)
        ? { r, g, b, a: Number.isFinite(a) ? a : 1 }
        : null;
    }
    function parseColor(value) {
      const text = String(value || '').trim();
      const rgb = parseRgb(text);
      if (rgb) return rgb;
      const hex = text.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
      if (!hex) return null;
      const raw = hex[1].length === 3
        ? hex[1].split('').map((item) => item + item).join('')
        : hex[1];
      return {
        r: Number.parseInt(raw.slice(0, 2), 16),
        g: Number.parseInt(raw.slice(2, 4), 16),
        b: Number.parseInt(raw.slice(4, 6), 16),
        a: 1,
      };
    }
    function luminance(channel) {
      const value = channel / 255;
      return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    }
    function contrast(foreground, background) {
      const first = 0.2126 * luminance(foreground.r) + 0.7152 * luminance(foreground.g) + 0.0722 * luminance(foreground.b);
      const second = 0.2126 * luminance(background.r) + 0.7152 * luminance(background.g) + 0.0722 * luminance(background.b);
      return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
    }
    function paintedPixels(renderRoot) {
      if (renderRoot instanceof HTMLCanvasElement) {
        const context = renderRoot.getContext('2d', { willReadFrequently: true });
        if (!context) return 0;
        const image = context.getImageData(0, 0, renderRoot.width, renderRoot.height).data;
        let count = 0;
        for (let index = 3; index < image.length; index += 16) {
          if (image[index] > 0) count += 1;
        }
        return count;
      }
      if (renderRoot instanceof SVGElement) return renderRoot.querySelectorAll('*').length;
      return 0;
    }
    function chartInstance(root) {
      const host = root?.querySelector('.runtime-chart-echarts');
      return host ? getInstanceByDom(host) : null;
    }
    function transformedTextRects(instance) {
      const list = instance?.getZr?.()?.storage?.getDisplayList?.() || [];
      return list.flatMap((item, index) => {
        const text = String(item?.style?.text ?? '').trim();
        if (!text || typeof item?.getBoundingRect !== 'function') return [];
        const sourceRect = item.getBoundingRect();
        const rect = typeof sourceRect?.clone === 'function' ? sourceRect.clone() : sourceRect;
        if (rect && item.transform && typeof rect.applyTransform === 'function') rect.applyTransform(item.transform);
        const width = Number(rect?.width || 0);
        const height = Number(rect?.height || 0);
        if (!(width > 1) || !(height > 1)) return [];
        return [{
          id: 'zrender-text-' + index,
          text,
          color: parseColor(item?.style?.fill) || null,
          rect: {
            left: Number(rect.x || 0),
            top: Number(rect.y || 0),
            right: Number(rect.x || 0) + width,
            bottom: Number(rect.y || 0) + height,
            width,
            height,
          },
        }];
      });
    }
    function intersects(first, second) {
      return first.left < second.right && first.right > second.left && first.top < second.bottom && first.bottom > second.top;
    }
    function collectRecords() {
      return fixtures.map((fixture) => {
        const host = document.querySelector('[data-surface="' + fixture.surface + '"]');
        const root = host?.querySelector('.runtime-chart-renderer');
        const option = JSON.parse(root?.getAttribute('data-runtime-chart-option') || '{}');
        const renderRoot = root?.querySelector('.runtime-chart-echarts canvas, .runtime-chart-echarts svg');
        const instance = chartInstance(root);
        const axes = [...axisArray(option.xAxis), ...axisArray(option.yAxis)];
        const categoryAxis = axes.find((axis) => Array.isArray(axis?.data));
        const dataZoom = axisArray(option.dataZoom).find((item) => item?.type === 'slider') || null;
        const series = axisArray(option.series);
        const axisCategoryCount = Number(categoryAxis?.data?.length || 0);
        const seriesPointCount = Math.max(0, ...series.map((item) => Array.isArray(item?.data) ? item.data.length : 0));
        const hostStyle = getComputedStyle(host);
        const rootStyle = getComputedStyle(root);
        const background = parseRgb(hostStyle.backgroundColor) || { r: 255, g: 255, b: 255, a: 1 };
        const optionTextColors = [
          ...axes.map((axis) => axis?.axisLabel?.color),
          ...series.map((item) => item?.label?.color),
        ].map(parseColor).filter(Boolean);
        const zrenderTextRects = transformedTextRects(instance);
        const contrastSamples = [root, ...root.querySelectorAll('.runtime-chart-title, [data-horizontal-bar-label]')]
          .filter(Boolean)
          .map((node) => parseRgb(getComputedStyle(node).color))
          .filter(Boolean)
          .concat(optionTextColors, zrenderTextRects.map((item) => item.color).filter(Boolean))
          .map((color) => contrast(color, background));
        const labelRects = Array.from(root.querySelectorAll('[data-horizontal-bar-label]'))
          .map((node, index) => ({ id: node.getAttribute('data-label-key') || 'label-' + index, rect: node.getBoundingClientRect() }))
          .filter((item) => item.rect.width > 1 && item.rect.height > 1);
        const overlaps = [];
        for (let i = 0; i < labelRects.length; i += 1) {
          for (let j = i + 1; j < labelRects.length; j += 1) {
            if (intersects(labelRects[i].rect, labelRects[j].rect)) {
              overlaps.push({ a: labelRects[i].id, b: labelRects[j].id });
            }
          }
        }
        return {
          surface: fixture.surface,
          viewport: { width: fixture.width, height: fixture.height, deviceScaleFactor: window.devicePixelRatio || 1 },
          signature: root?.getAttribute('data-geometry-signature') || '',
          chartType: root?.getAttribute('data-chart-type') || fixture.spec.chartType,
          sourceRowCount: fixture.rows.length,
          axisCategoryCount,
          seriesPointCount,
          sourceCategoryCount: axisCategoryCount,
          renderedTextCount: zrenderTextRects.length,
          visibleRawWindow: dataZoom
            ? {
                startRawIndex: Number(dataZoom.startValue ?? 0),
                endRawIndex: Number(dataZoom.endValue ?? Math.max(0, fixture.rows.length - 1)),
              }
            : { startRawIndex: 0, endRawIndex: Math.max(0, fixture.rows.length - 1) },
          paintedPixels: paintedPixels(renderRoot),
          minimumContrast: Number((Math.min(...contrastSamples, 21)).toFixed(2)),
          overlaps,
          screenshot: fixture.surface + '.png',
          backgroundColor: rootStyle.backgroundColor,
        };
      });
    }
    const app = createApp({
      setup() {
        return () => h('main', { id: 'qa-surfaces' }, fixtures.map((fixture) =>
          h('section', {
            'data-surface': fixture.surface,
            'data-source-count': fixture.rows.length,
            style: {
              width: fixture.width + 'px',
              height: fixture.height + 'px',
              margin: '16px',
              padding: '0',
              background: '#ffffff',
              color: '#1f2329',
            },
          }, [
            h(RuntimeChartRenderer, {
              spec: fixture.spec,
              result: resultFor(fixture.rows, fixture.surface),
              theme,
              container: { width: fixture.width, height: fixture.height, role: 'panel', density: 'normal', renderScale: 1 },
            }),
          ])
        ));
      },
    });
    app.component('a-table', { render: () => null });
    app.mount('#app');
    window.__chartGeometryQa = { settle, collectRecords };
    settle().then(() => { window.__chartGeometryQaReady = true; });
  `;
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

async function runBrowserQa() {
  await rm(harnessRoot, { recursive: true, force: true });
  await mkdir(harnessRoot, { recursive: true });
  await mkdir(artifactDir, { recursive: true });
  await writeFile(resolve(harnessRoot, 'index.html'), '<!doctype html><html><body><div id="app"></div><script type="module" src="./main.ts"></script></body></html>', 'utf8');
  await writeFile(resolve(harnessRoot, 'main.ts'), harnessSource(), 'utf8');

  const server = await createServer({
    root: workspaceRoot,
    plugins: [vue()],
    logLevel: 'silent',
    server: { host: '127.0.0.1', port: 0 },
  });
  let browser;
  try {
    await server.listen();
    const address = server.httpServer?.address();
    assert.equal(typeof address, 'object');
    browser = await launchBrowser();
    const page = await browser.newPage({ viewport: { width: 1280, height: 1100 }, deviceScaleFactor: 1 });
    const consoleErrors = [];
    const consoleWarnings = [];
    const pageErrors = [];
    page.on('console', (message) => {
      if (message.type() === 'error') consoleErrors.push(message.text());
      if (message.type() === 'warning') consoleWarnings.push(message.text());
    });
    page.on('pageerror', (error) => pageErrors.push(error.stack || error.message));
    await page.goto(`http://127.0.0.1:${address.port}/.tmp/chart-geometry-real-page-qa/browser-probe/index.html`, { waitUntil: 'networkidle' });
    try {
      await page.waitForFunction(() => window.__chartGeometryQaReady === true, { timeout: 30_000 });
    } catch (error) {
      const diagnostics = await page.evaluate(() => ({
        hasApp: Boolean(document.querySelector('#app')),
        bodyText: document.body.innerText.slice(0, 500),
        runtimeCount: document.querySelectorAll('.runtime-chart-renderer').length,
        hasQaApi: Boolean(window.__chartGeometryQa),
      }));
      throw new Error(`timed out waiting for QA harness ready: ${JSON.stringify({ diagnostics, consoleErrors, consoleWarnings, pageErrors })}`, { cause: error });
    }
    try {
      await page.waitForFunction(() => Array.from(document.querySelectorAll('.runtime-chart-renderer')).every((node) =>
        String(node.getAttribute('data-geometry-signature') || '').trim().length > 0,
      ), { timeout: 30_000 });
    } catch (error) {
      const diagnostics = await page.evaluate(() => Array.from(document.querySelectorAll('[data-surface]')).map((host) => {
        const root = host.querySelector('.runtime-chart-renderer');
        const option = JSON.parse(root?.getAttribute('data-runtime-chart-option') || '{}');
        return {
          surface: host.getAttribute('data-surface'),
          chartType: root?.getAttribute('data-chart-type') || '',
          signatureLength: String(root?.getAttribute('data-geometry-signature') || '').length,
          optionSignatureLength: String(option.__dashboardGeometrySignature || '').length,
          hasRenderRoot: Boolean(root?.querySelector('.runtime-chart-echarts canvas, .runtime-chart-echarts svg')),
          horizontalLabels: root?.querySelectorAll('[data-horizontal-bar-label]').length || 0,
        };
      }));
      throw new Error(`timed out waiting for geometry signatures: ${JSON.stringify({ diagnostics, consoleErrors, consoleWarnings, pageErrors })}`, { cause: error });
    }
    for (const surface of ['dashboard-editor', 'analysis-editor', 'portal-dashboard']) {
      await page.locator(`[data-surface="${surface}"]`).screenshot({ path: resolve(artifactDir, `${surface}.png`) });
    }
    const records = await page.evaluate(async () => {
      await window.__chartGeometryQa.settle();
      return window.__chartGeometryQa.collectRecords();
    });
    const allowedWarningPattern = /Canvas2D: Multiple readback operations using getImageData are faster with the willReadFrequently attribute set to true/;
    const allowedConsoleWarnings = consoleWarnings.filter((message) => allowedWarningPattern.test(message));
    const unexpectedConsoleWarnings = consoleWarnings.filter((message) => !allowedWarningPattern.test(message));
    const evidence = {
      generatedAt: new Date().toISOString(),
      commit: execFileSync('git', ['rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim(),
      status: 'complete',
      records,
      consoleErrors,
      consoleWarnings: unexpectedConsoleWarnings,
      allowedConsoleWarningCount: allowedConsoleWarnings.length,
      pageErrors,
    };
    const errors = validateEvidence(evidence);
    assert.deepEqual(errors, [], `chart geometry real page evidence failed:\n${errors.join('\n')}`);
    assert.deepEqual(consoleErrors, [], `browser console errors must stay clean: ${JSON.stringify(consoleErrors)}`);
    assert.deepEqual(pageErrors, [], `browser page errors must stay clean: ${JSON.stringify(pageErrors)}`);
    assert.deepEqual(unexpectedConsoleWarnings, [], `browser console warnings must stay clean: ${JSON.stringify(unexpectedConsoleWarnings)}`);
    await writeFile(evidencePath, `${JSON.stringify(evidence, null, 2)}\n`, 'utf8');
    console.log(JSON.stringify({
      ok: true,
      records: records.map((record) => ({
        surface: record.surface,
        chartType: record.chartType,
        sourceCategoryCount: record.sourceCategoryCount,
        visibleRawWindow: record.visibleRawWindow,
        paintedPixels: record.paintedPixels,
        minimumContrast: record.minimumContrast,
      })),
      evidencePath,
    }, null, 2));
  } finally {
    await browser?.close();
    await server.close();
  }
}

if (process.argv.includes('--self-test')) {
  runSelfTest();
} else {
  await runBrowserQa();
}
