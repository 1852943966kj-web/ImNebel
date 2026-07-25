import assert from 'node:assert/strict';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import vue from '@vitejs/plugin-vue';
import { createServer } from 'vite';
import { chromium } from 'playwright';

const sources = Object.fromEntries(await Promise.all(Object.entries({
  analysis: 'apps/admin/src/views/analysis/AnalysisTableEditorView.vue',
  editor: 'apps/admin/src/editor-components/chart/Component.vue',
  editorCanvas: 'apps/admin/src/editor-components/canvas/EditorComponent.vue',
  editorPage: 'apps/admin/src/views/dashboard-center/DashboardEditorView.vue',
  preview: 'apps/admin/src/views/dashboard-center/DashboardPreviewView.vue',
  previewCanvas: 'apps/admin/src/views/dashboard-center/DashboardCanvasRenderer.vue',
  templatePreview: 'apps/admin/src/views/dashboard-center/template-market/DashboardTemplatePreview.vue',
  portal: 'apps/portal/src/views/portal/PortalDashboardView.vue',
  renderer: 'apps/shared/components/RuntimeChartRenderer.vue',
}).map(async ([name, path]) => [name, await readFile(path, 'utf8')])));

for (const name of ['analysis', 'editor', 'portal']) {
  assert.match(sources[name], /RuntimeChartRenderer/, `${name} must use RuntimeChartRenderer`);
  assert.doesNotMatch(sources[name], /buildAxisChartOption|buildRuntimeChartOption/, `${name} must not build chart options outside the shared renderer`);
}
for (const name of ['analysis', 'editor', 'portal', 'renderer']) {
  assert.doesNotMatch(
    sources[name],
    /renderKey|render-key|chartRenderKey/,
    `${name} must not retain the obsolete renderKey remount contract`,
  );
}
assert.match(sources.renderer, /theme:\s*DashboardThemeRuntime/);
assert.match(sources.renderer, /container:\s*RuntimeChartContainer/);
assert.match(sources.renderer, /ref="plotRef"/, '共享 renderer 必须观测真实 plot 布局尺寸');
assert.match(sources.renderer, /new ResizeObserver/, '共享 renderer 必须在 autoresize 后重建尺寸相关 option');
assert.match(sources.renderer, /contentRect\.width/, '共享 renderer 必须读取未变换的 ResizeObserver contentRect 宽度');
assert.match(sources.renderer, /contentRect\.height/, '共享 renderer 必须读取未变换的 ResizeObserver contentRect 高度');
assert.match(sources.renderer, /observedPlotSize/, '共享 renderer 必须把观测尺寸纳入 chart option 计算依赖');
assert.doesNotMatch(sources.renderer, /getBoundingClientRect\(\)/, '共享 renderer 不得把变换后的 DOMRect 作为逻辑图表尺寸');
assert.match(sources.renderer, /const tokens = computed\(\(\) => props\.theme\.tokens\)/);
assert.match(sources.renderer, /class="runtime-chart-title"/, 'shared renderer must own the single visible title');
assert.match(sources.renderer, /axisFontSize\s*=\s*Math\.max\(12,\s*Math\.min\(16,/, 'presentation axis labels must be capped to avoid crowding small business charts');
assert.match(sources.renderer, /labelFontSize\s*=\s*Math\.max\(12,\s*Math\.min\(14,/, 'presentation data labels must be capped to avoid crowding small business charts');
assert.match(
  sources.renderer,
  /<template\s+v-if="hasChartData">[\s\S]*<HorizontalBarLabelLayer[\s\S]*<\/template>\s*<slot\s+v-else\s+name="empty"/,
  'empty state must be keyed to hasChartData, not to stale shared horizontal labels',
);

assert.match(sources.editorPage, /:theme-runtime="editorThemeRuntime"/, 'editor page must pass one page runtime into canvas components');
assert.match(sources.editorCanvas, /themeRuntime:\s*DashboardThemeRuntime/, 'editor canvas wrapper must receive the page runtime');
assert.match(sources.editorCanvas, /deriveDashboardComponentThemeRuntime/, 'editor component chrome must derive overrides from the page runtime');
assert.match(sources.editor, /themeRuntime:\s*DashboardThemeRuntime/, 'editor chart must receive a derived runtime');
assert.doesNotMatch(sources.editor, /resolveDashboardThemeRuntime/, 'editor chart must not resolve theme state independently');

assert.match(sources.preview, /const previewThemeRuntime = computed/, 'management preview must resolve one page runtime');
assert.match(sources.preview, /:theme-runtime="previewThemeRuntime"/, 'management preview must pass the page runtime into the canvas renderer');
assert.match(sources.previewCanvas, /themeRuntime:\s*DashboardThemeRuntime/, 'management canvas must receive the page runtime');
assert.match(sources.previewCanvas, /deriveDashboardComponentThemeRuntime/, 'management canvas must derive component overrides from the page runtime');
assert.doesNotMatch(sources.previewCanvas, /resolveDashboardRenderTokens/, 'management canvas must not independently resolve wrapper tokens');
assert.match(sources.templatePreview, /const pageThemeRuntime = computed/, 'template preview must resolve one page runtime');
assert.match(sources.templatePreview, /:theme-runtime="pageThemeRuntime"/, 'template preview must pass the page runtime to the canvas renderer');
for (const [name, source] of [
  ['editor page', sources.editorPage],
  ['management preview', sources.preview],
  ['template preview', sources.templatePreview],
  ['portal', sources.portal],
]) {
  assert.match(
    source,
    /(?:editor|preview|page|portal)ThemeRuntime = computed\(\(\) => resolveDashboardThemeRuntime\(\{[\s\S]*dashboardOverrides:/,
    `${name} must include page-level dashboard visual overrides in its base runtime`,
  );
}

assert.match(sources.portal, /const portalThemeRuntime = computed/, 'portal must resolve one published page runtime');
assert.match(sources.portal, /deriveDashboardComponentThemeRuntime\(\s*portalThemeRuntime\.value/, 'portal components must derive from the published page runtime');
assert.doesNotMatch(
  sources.portal.match(/function componentTheme[\s\S]*?\n\}/)?.[0] || '',
  /resolveDashboardThemeRuntime/,
  'portal componentTheme must not re-resolve theme id or snapshot per component',
);

const outdir = resolve('.tmp-runtime-chart-text-visibility-test');
const outfile = resolve(outdir, 'runtime.mjs');
await rm(outdir, { recursive: true, force: true });
await mkdir(outdir, { recursive: true });
await build({
  stdin: {
    resolveDir: resolve('.'),
    sourcefile: 'runtime-chart-text-visibility-entry.ts',
    contents: `
      export { buildRuntimeChartOption } from './apps/shared/chartRuntimeOption.ts';
      export { deriveDashboardComponentThemeRuntime, resolveDashboardThemeRuntime } from './apps/shared/dashboardThemeRuntime.ts';
    `,
  },
  outfile,
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
});

const {
  buildRuntimeChartOption,
  deriveDashboardComponentThemeRuntime,
  resolveDashboardThemeRuntime,
} = await import(`${pathToFileURL(outfile).href}?v=${Date.now()}`);

const pageRuntime = resolveDashboardThemeRuntime({ layoutMode: 'business', themeId: 'business-mist-light' });
const sameRuntime = deriveDashboardComponentThemeRuntime(pageRuntime);
assert.equal(sameRuntime.fingerprint, pageRuntime.fingerprint, 'no component overrides must preserve page fingerprint');
assert.deepEqual(sameRuntime, pageRuntime);

const overriddenRuntime = deriveDashboardComponentThemeRuntime(pageRuntime, {
  component: { background: '#F8FAFC', border: '#315A72', borderWidth: 2, radius: 4 },
  barRadius: 2,
});
assert.equal(overriddenRuntime.id, pageRuntime.id);
assert.equal(overriddenRuntime.layoutMode, pageRuntime.layoutMode);
assert.equal(overriddenRuntime.canvas.backgroundImage, pageRuntime.canvas.backgroundImage);
assert.equal(overriddenRuntime.tokens.surface.component, '#F8FAFC');
assert.equal(overriddenRuntime.component.border, '#315A72');
assert.equal(overriddenRuntime.component.borderWidth, 2);
assert.equal(overriddenRuntime.tokens.chart.bar.radius, 2);
assert.notEqual(overriddenRuntime.fingerprint, pageRuntime.fingerprint);

const borderedPageRuntime = resolveDashboardThemeRuntime({
  layoutMode: 'business',
  themeId: 'business-mist-light',
  dashboardOverrides: {
    component: { border: '#315A72', borderWidth: 3, radius: 4 },
  },
});
assert.equal(borderedPageRuntime.component.borderWidth, 3);
assert.equal(borderedPageRuntime.component.border, '#315A72');
const inheritedChartRuntime = deriveDashboardComponentThemeRuntime(borderedPageRuntime);
const inheritedFilterRuntime = deriveDashboardComponentThemeRuntime(borderedPageRuntime);
assert.equal(inheritedChartRuntime.fingerprint, borderedPageRuntime.fingerprint);
assert.equal(inheritedFilterRuntime.fingerprint, borderedPageRuntime.fingerprint);
assert.equal(inheritedChartRuntime.component.borderWidth, inheritedFilterRuntime.component.borderWidth);

const rows = Array.from({ length: 6 }, (_, index) => ({
  owner: `负责人${index + 1}`,
  sales: 80 + index * 10,
  rate: 60 + index * 5,
}));
const spec = {
  id: 'four-surface-combo',
  version: 2,
  chartType: 'combo',
  title: '销售目标完成情况',
  dataSource: { kind: 'analysis', analysisTableId: '1' },
  dimensions: [{ id: 'owner', field: 'owner', displayName: '负责人' }],
  measures: [
    { id: 'sales', kind: 'value', field: 'sales', displayName: '目标', aggregation: 'SUM', format: { decimalPlaces: 0 } },
    { id: 'rate', kind: 'value', field: 'rate', displayName: '完成率', aggregation: 'AVG', format: { unitSuffix: '%', decimalPlaces: 0 } },
  ],
  encodings: { x: ['owner'], y: ['sales', 'rate'], bar: ['sales'], line: ['rate'] },
  visual: { themeRole: 'panel' },
  interaction: { tooltip: true, legend: true, clickBehavior: 'none' },
};
const result = {
  state: 'ready',
  rows,
  categories: rows.map((row) => row.owner),
  series: [],
  diagnostics: [],
  sourceFingerprint: 'four-surface-fixture',
};
const option = buildRuntimeChartOption({
  spec,
  result,
  theme: pageRuntime,
  container: { width: 560, height: 340, role: 'panel', density: 'normal', renderScale: 1 },
});

assert.equal(option.title.show, false, 'ECharts title must stay disabled because the shared DOM title owns it');
assert.equal(option.xAxis.axisLabel.show, true, 'horizontal axis labels must remain enabled');
assert.equal(option.xAxis.data.length, 6, 'all small-category axis values must remain in the option');
assert.equal(option.yAxis[0].axisLabel.show, true, 'left value-axis labels must remain enabled');
assert.equal(option.yAxis[1].axisLabel.show, true, 'right value-axis labels must remain enabled');
assert.equal(option.series.every((series) => series.label.show), true, 'small-category data labels must remain visible');
assert.equal(option.legend.data.length, 2, 'multi-series legend must remain visible');
assert.equal(option.backgroundColor, 'transparent', 'plot background must blend into the themed component');
assert.equal(option.series[0].itemStyle.shadowBlur || 0, 0, 'business mist light charts must not keep command-screen bar glow');
assert.equal(option.series[1].lineStyle.shadowBlur || 0, 0, 'business mist light charts must not keep command-screen line glow');
assert.equal(option.series[1].areaStyle.opacity <= 0.06, true, 'business mist light line area must stay airy on white backgrounds');

const whiteRuntime = resolveDashboardThemeRuntime({ layoutMode: 'business', themeId: 'business-management-light' });
const whiteOption = buildRuntimeChartOption({
  spec,
  result,
  theme: whiteRuntime,
  container: { width: 560, height: 340, role: 'panel', density: 'normal', renderScale: 1 },
});
assert.equal(whiteOption.series[0].itemStyle.shadowBlur || 0, 0, 'pure white business charts must not use dark-scene bar glow');
assert.equal(whiteOption.series[1].lineStyle.shadowBlur || 0, 0, 'pure white business charts must not use dark-scene line glow');
assert.equal(whiteOption.series[1].areaStyle.opacity <= 0.06, true, 'pure white business charts must keep line area light');
assert.notDeepEqual(
  whiteOption.series[0].itemStyle.color,
  whiteOption.series[1].itemStyle.color,
  'pure white business charts must keep sales and target visually distinguishable',
);

const hiddenLabelOption = buildRuntimeChartOption({
  spec: {
    ...spec,
    visual: {
      ...spec.visual,
      showLabel: false,
      label: { visible: false },
    },
  },
  result,
  theme: pageRuntime,
  container: { width: 560, height: 340, role: 'panel', density: 'normal', renderScale: 1 },
});
assert.equal(
  hiddenLabelOption.series.every((series) => series.label.show === false),
  true,
  'runtime must honor an explicit nested label.visible=false setting',
);

const browserProbeDir = resolve(outdir, 'browser-probe');
await mkdir(browserProbeDir, { recursive: true });
await writeFile(resolve(browserProbeDir, 'index.html'), `
  <!doctype html><html><body><div id="app"></div><script type="module" src="./main.ts"></script></body></html>
`, 'utf8');
await writeFile(resolve(browserProbeDir, 'main.ts'), `
  import { createApp, h, nextTick, ref } from 'vue';
  import { getInstanceByDom } from 'echarts/core';
  import RuntimeChartRenderer from '../../apps/shared/components/RuntimeChartRenderer.vue';
  import { resolveDashboardThemeRuntime } from '../../apps/shared/dashboardThemeRuntime.ts';

  const state = ref({ width: 720, height: 420 });
  const theme = ref(resolveDashboardThemeRuntime({ layoutMode: 'business', themeId: 'business-mist-light' }));
  const spec = ref({
    id: 'single-instance-probe', version: 2, chartType: 'horizontalBar', title: '运行时图表标题',
    dataSource: { kind: 'analysis', analysisTableId: '1' },
    dimensions: [{ id: 'category', field: 'category', displayName: '类别' }],
    measures: [
      { id: 'value-a', kind: 'value', field: 'valueA', displayName: '数值A', aggregation: 'SUM' },
      { id: 'value-b', kind: 'value', field: 'valueB', displayName: '数值B', aggregation: 'SUM' },
    ],
    encodings: { x: ['category'], y: ['value-a', 'value-b'] },
    visual: { themeRole: 'panel', label: { visible: true } },
    interaction: { tooltip: true, legend: true, clickBehavior: 'none' },
  });
  const rows = Array.from({ length: 21 }, (_, index) => ({
    category: '类目-' + (index + 1),
    valueA: 12 + index,
    valueB: 42 + index,
    valueC: 72 + index,
  }));
  const result = ref({
    state: 'ready',
    rows,
    categories: rows.map((row) => row.category), series: [], diagnostics: [], sourceFingerprint: 'single-instance-probe',
  });
  const settle = async () => {
    await nextTick();
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  };
  const chartInstance = () => getInstanceByDom(document.querySelector('.runtime-chart-echarts'));
  const app = createApp({
    setup() {
      return () => h('div', {
        id: 'probe-host',
        style: { width: state.value.width + 'px', height: state.value.height + 'px' },
      }, [h(RuntimeChartRenderer, {
        spec: spec.value, result: result.value, theme: theme.value,
        container: { width: state.value.width, height: state.value.height, role: 'panel', density: 'normal' },
      })]);
    },
  });
  app.component('a-table', { render: () => null });
  app.mount('#app');
  window.__runtimeProbeResize = async (width, height) => {
    state.value = { width, height };
    await settle();
  };
  window.__runtimeProbeInteract = async () => {
    const chart = chartInstance();
    chart.dispatchAction({ type: 'dataZoom', dataZoomId: 'dashboard-category-navigator', startValue: 7, endValue: 20 });
    await settle();
    chartInstance().dispatchAction({ type: 'legendUnSelect', name: '数值A' });
    await new Promise((resolve) => requestAnimationFrame(resolve));
  };
  window.__runtimeProbeTheme = async () => {
    theme.value = resolveDashboardThemeRuntime({ layoutMode: 'business', themeId: 'business-management-light' });
    await settle();
  };
  window.__runtimeProbeReplaceSeries = async () => {
    spec.value = {
      ...spec.value,
      measures: [
        spec.value.measures[1],
        { id: 'value-c', kind: 'value', field: 'valueC', displayName: '数值C', aggregation: 'SUM' },
      ],
      encodings: { ...spec.value.encodings, y: ['value-b', 'value-c'] },
    };
    result.value = { ...result.value, sourceFingerprint: 'series-b-c' };
    await settle();
  };
  window.__runtimeProbePieAccessibility = async () => {
    const pieRows = [
      { category: '华东', value: 42 },
      { category: '华南', value: 20 },
      { category: '华北', value: 8 },
    ];
    state.value = { width: 420, height: 220 };
    spec.value = {
      id: 'pie-accessibility-probe', version: 2, chartType: 'pie', title: '区域占比',
      dataSource: { kind: 'analysis', analysisTableId: '1' },
      dimensions: [{ id: 'category', field: 'category', displayName: '区域' }],
      measures: [{ id: 'value', kind: 'value', field: 'value', displayName: '销售额', aggregation: 'SUM' }],
      encodings: { x: ['category'], y: ['value'], value: 'value' },
      visual: { label: { visible: true } },
      interaction: { tooltip: true, legend: true },
    };
    result.value = {
      state: 'ready', rows: pieRows, categories: pieRows.map((row) => row.category),
      series: [], diagnostics: [], sourceFingerprint: 'pie-accessibility-probe',
    };
    await settle();
    const option = chartInstance().getOption();
    const legend = Array.isArray(option.legend) ? option.legend[0] : option.legend;
    return {
      legend: { show: legend?.show, data: legend?.data || [] },
      summary: document.querySelector('.runtime-chart-series-summary')?.textContent?.trim() || '',
    };
  };
  window.__runtimeProbeChartState = () => {
    const option = chartInstance().getOption();
    const legend = Array.isArray(option.legend) ? option.legend[0] : option.legend;
    const dataZoom = Array.isArray(option.dataZoom) ? option.dataZoom[0] : option.dataZoom;
    return {
      legend: { show: legend?.show, data: legend?.data || [], selected: legend?.selected || {} },
      dataZoom: dataZoom ? {
        start: dataZoom.start,
        end: dataZoom.end,
        startValue: dataZoom.startValue,
        endValue: dataZoom.endValue,
      } : null,
      series: (Array.isArray(option.series) ? option.series : []).map((item) => ({
        id: item.id,
        name: item.name,
        labelShow: item.label?.show,
        sharedHorizontalLabels: item.__dashboardSharedHorizontalBarLabels,
      })),
    };
  };
`, 'utf8');

const vite = await createServer({
  root: resolve('.'),
  plugins: [vue()],
  logLevel: 'silent',
  server: { host: '127.0.0.1', port: 0 },
});
let browser;
try {
  await vite.listen();
  const address = vite.httpServer?.address();
  assert.equal(typeof address, 'object');
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 900, height: 700 }, deviceScaleFactor: 1 });
  const vueWarnings = [];
  page.on('console', (message) => {
    if (message.type() === 'warning' && message.text().includes('[Vue warn]')) {
      vueWarnings.push(message.text());
    }
  });
  await page.goto(`http://127.0.0.1:${address.port}/.tmp-runtime-chart-text-visibility-test/browser-probe/index.html`);
  await page.waitForSelector('.runtime-chart-echarts canvas, .runtime-chart-echarts svg');
  await page.waitForSelector('[data-horizontal-bar-label]');
  const initial = await page.evaluate(() => {
    const chart = document.querySelector('.runtime-chart-echarts');
    const renderRoot = chart?.querySelector('canvas, svg');
    chart?.setAttribute('data-probe-instance', 'initial');
    renderRoot?.setAttribute('data-probe-render-root', 'initial');
    return {
      chartCount: document.querySelectorAll('.runtime-chart-echarts').length,
      renderRootCount: document.querySelectorAll('.runtime-chart-echarts canvas, .runtime-chart-echarts svg').length,
      width: renderRoot instanceof HTMLCanvasElement ? renderRoot.width : renderRoot?.getBoundingClientRect().width,
      titleFontFamily: getComputedStyle(document.querySelector('.runtime-chart-title')).fontFamily,
      titleTextShadow: getComputedStyle(document.querySelector('.runtime-chart-title')).textShadow,
    };
  });
  assert.equal(initial.chartCount, 1, '首次挂载只能有一个 echarts-for-vue 根');
  assert.equal(initial.renderRootCount, 1, '首次挂载只能有一个活动 canvas/SVG 根');
  assert.match(initial.titleFontFamily, /SimSun.*宋体.*STSong/, '运行时 DOM 标题必须使用统一宋体栈');
  assert.equal(initial.titleTextShadow, 'none', '运行时 DOM 标题不得使用文字阴影');

  const initialRuntimeState = await page.evaluate(() => window.__runtimeProbeChartState());
  assert.equal(
    initialRuntimeState.series.every((item) => item.labelShow === false && item.sharedHorizontalLabels === true),
    true,
    `横向 auto 必须关闭 native label 并启用共享标签层: ${JSON.stringify(initialRuntimeState.series)}`,
  );
  const initialSharedLabels = await page.evaluate(() => {
    const labels = [...document.querySelectorAll('[data-horizontal-bar-label]')];
    const keys = labels.map((item) => item.getAttribute('data-horizontal-bar-label'));
    const firstStyle = labels[0] ? getComputedStyle(labels[0]) : null;
    return {
      count: labels.length,
      uniqueCount: new Set(keys).size,
      backgroundColor: firstStyle?.backgroundColor,
      textShadow: firstStyle?.textShadow,
      webkitTextStrokeWidth: firstStyle?.webkitTextStrokeWidth,
    };
  });
  assert.equal(initialSharedLabels.count > 0, true, '共享横条标签层必须产生真实 DOM 标签');
  assert.equal(initialSharedLabels.count, initialSharedLabels.uniqueCount, '共享横条标签不得重复绘制同一 datum');
  assert.equal(initialSharedLabels.backgroundColor, 'rgba(0, 0, 0, 0)');
  assert.equal(initialSharedLabels.textShadow, 'none');
  assert.equal(initialSharedLabels.webkitTextStrokeWidth, '0px');
  await page.evaluate(() => window.__runtimeProbeInteract());
  const interactedState = await page.evaluate(() => window.__runtimeProbeChartState());
  assert.equal(
    interactedState.legend.selected['数值A'],
    false,
    `交互后图例 A 必须处于取消状态: ${JSON.stringify(interactedState)}`,
  );
  assert.equal(
    interactedState.dataZoom.startValue > initialRuntimeState.dataZoom.startValue,
    true,
    `交互后 navigator 必须平移窗口: ${JSON.stringify({ initialRuntimeState, interactedState })}`,
  );
  const interactedDataZoom = [interactedState.dataZoom.startValue, interactedState.dataZoom.endValue];

  for (const [width, height] of [[300, 220], [560, 300], [280, 210]]) {
    await page.evaluate(([nextWidth, nextHeight]) => window.__runtimeProbeResize(nextWidth, nextHeight), [width, height]);
    const snapshot = await page.evaluate(() => {
      const chart = document.querySelector('.runtime-chart-echarts');
      const renderRoot = chart?.querySelector('canvas, svg');
      const canvas = renderRoot instanceof HTMLCanvasElement ? renderRoot : null;
      const context = canvas?.getContext('2d');
      const pixels = context && canvas
        ? context.getImageData(0, 0, canvas.width, canvas.height).data
        : null;
      let paintedPixels = 0;
      if (pixels) {
        for (let index = 3; index < pixels.length; index += 4) {
          if (pixels[index] > 0) paintedPixels += 1;
        }
      }
      return {
        chartCount: document.querySelectorAll('.runtime-chart-echarts').length,
        renderRootCount: document.querySelectorAll('.runtime-chart-echarts canvas, .runtime-chart-echarts svg').length,
        sameChart: chart?.getAttribute('data-probe-instance') === 'initial',
        sameRenderRoot: renderRoot?.getAttribute('data-probe-render-root') === 'initial',
        intrinsicWidth: canvas?.width,
        clientWidth: canvas?.clientWidth,
        paintedPixels,
      };
    });
    assert.equal(snapshot.chartCount, 1, `resize ${width}x${height} 后只能有一个 echarts-for-vue 根`);
    assert.equal(snapshot.renderRootCount, 1, `resize ${width}x${height} 后只能有一个活动 canvas/SVG 根`);
    assert.equal(snapshot.sameChart, true, `resize ${width}x${height} 不得替换 VChart 实例根`);
    assert.equal(snapshot.sameRenderRoot, true, `resize ${width}x${height} 不得遗留或替换渲染根`);
    assert.equal(snapshot.intrinsicWidth, snapshot.clientWidth, 'canvas backing store 必须匹配当前帧宽度，不能保留上一帧尺寸');
    assert.equal(snapshot.paintedPixels > 0, true, 'resize 后当前 canvas 必须包含一个非空活动帧');
    const runtimeState = await page.evaluate(() => window.__runtimeProbeChartState());
    assert.equal(runtimeState.legend.selected['数值A'], false, `resize ${width}x${height} 后图例状态必须保持`);
    assert.equal(
      runtimeState.dataZoom?.endValue,
      interactedDataZoom[1],
      `resize ${width}x${height} 后 navigator 必须保持尾端锚点`,
    );
    assert.equal(
      runtimeState.dataZoom?.startValue > 0,
      true,
      `resize ${width}x${height} 后 navigator 不得重置到首窗`,
    );
  }

  const resizedState = await page.evaluate(() => window.__runtimeProbeChartState());
  const resizedDataZoom = [resizedState.dataZoom.startValue, resizedState.dataZoom.endValue];
  await page.evaluate(() => window.__runtimeProbeTheme());
  const themedState = await page.evaluate(() => window.__runtimeProbeChartState());
  assert.equal(themedState.legend.selected['数值A'], false, '主题更新后图例状态必须保持');
  assert.deepEqual(
    [themedState.dataZoom?.startValue, themedState.dataZoom?.endValue],
    resizedDataZoom,
    '主题更新后 navigator 窗口必须保持',
  );

  const initialSeriesIds = Object.fromEntries(
    themedState.series.map((item) => [item.name, item.id]),
  );
  assert.equal(
    themedState.series.every((item) => typeof item.id === 'string' && item.id.length > 0),
    true,
    `series 必须具有稳定业务 id: ${JSON.stringify(themedState.series)}`,
  );
  await page.evaluate(() => window.__runtimeProbeReplaceSeries());
  const replacedState = await page.evaluate(() => window.__runtimeProbeChartState());
  assert.deepEqual(
    replacedState.series.map((item) => item.name).sort(),
    ['数值B', '数值C'],
    'series 更新必须保持两个目标系列且不得残留已删除的 A',
  );
  assert.equal(
    replacedState.series.find((item) => item.name === '数值B')?.id,
    initialSeriesIds['数值B'],
    '保留系列 B 必须复用稳定 id',
  );
  assert.deepEqual(
    [replacedState.dataZoom?.startValue, replacedState.dataZoom?.endValue],
    resizedDataZoom,
    'series 更新后 navigator 窗口必须保持',
  );
  const pieAccessibility = await page.evaluate(() => window.__runtimeProbePieAccessibility());
  assert.notEqual(pieAccessibility.legend.show, false, '正常 pie 必须显示视觉 category legend');
  assert.deepEqual(pieAccessibility.legend.data, ['华东', '华南', '华北']);
  assert.equal(pieAccessibility.summary, '类别: 华东, 华南, 华北',
    'RuntimeChartRenderer sr-only DOM 必须在正常 legend 下读出相同 category 摘要');
  assert.deepEqual(
    pieAccessibility.summary.replace(/^类别:\s*/, '').split(/,\s*/),
    pieAccessibility.legend.data,
    '真实 DOM 可访问文本必须与真实 ECharts legend data 一致',
  );
  assert.deepEqual(vueWarnings, [], `runtime Vue warning count 必须为 0: ${JSON.stringify(vueWarnings)}`);
} finally {
  await browser?.close();
  await vite.close();
}

assert.doesNotMatch(sources.renderer, /<v-chart[\s\S]*?:key=/, '共享 renderer 不得用 key 在 resize 期间替换活动 VChart 实例');

await rm(outdir, { recursive: true, force: true });
console.log('runtime chart text visibility and four-surface parity tests passed (Vue warnings: 0)');
