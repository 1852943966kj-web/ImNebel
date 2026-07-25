import assert from 'node:assert/strict';
import { mkdir, rm } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import * as echarts from 'echarts';

const outdir = new URL('../.tmp-horizontal-bar-label-background-test/', import.meta.url);
await rm(outdir, { recursive: true, force: true });
await mkdir(outdir, { recursive: true });

const outfile = new URL('chartConfig.mjs', outdir);
await build({
  entryPoints: ['apps/shared/chartConfig.ts'],
  outfile: fileURLToPath(outfile),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
});

const { buildAxisChartOption } = await import(pathToFileURL(fileURLToPath(outfile)).href);

function transformedRect(item) {
  const rect = item.getBoundingRect().clone();
  const transform = item.getComputedTransform();
  if (transform) rect.applyTransform(transform);
  return rect;
}

function contrastRatio(foreground, background) {
  const luminance = (color) => {
    const channels = color.slice(1).match(/.{2}/g).map((channel) => parseInt(channel, 16) / 255);
    const linear = channels.map((channel) => (
      channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
    ));
    return linear[0] * 0.2126 + linear[1] * 0.7152 + linear[2] * 0.0722;
  };
  const first = luminance(foreground);
  const second = luminance(background);
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
}

const size = { width: 400, height: 240 };
const tooltipBackground = '#050507';
const renderTokens = {
  text: { primary: '#F7F8FA', secondary: '#D9DEE7', muted: '#9AA4B2' },
  border: { subtle: '#3A4350' },
  surface: { component: '#20242A', plot: 'transparent' },
  chart: {
    axis: '#697586',
    grid: '#353C46',
    palette: ['#176C69'],
    label: { color: '#F7F8FA', fontSize: 12 },
  },
  tooltip: { background: tooltipBackground, text: '#FFFFFF', border: '#3A4350' },
};
const longUnitSuffix = '超长标签安全区完整核心数据内容';
const expectedLabels = [
  `12.00${longUnitSuffix}`,
  `98.00${longUnitSuffix}`,
  `50.00${longUnitSuffix}`,
];
const option = buildAxisChartOption({
  config: {
    chartType: 'horizontalBar',
    xField: ['category'],
    yFields: [{ field: 'value', decimalPlaces: 2, unitSuffix: longUnitSuffix }],
    labelPosition: 'auto',
    showLabel: true,
  },
  rows: [
    { category: '短条', value: 12 },
    { category: '长条', value: 98 },
    { category: '安全区', value: 50 },
  ],
  renderTokens,
  size,
});
option.animation = false;

const placements = new Map();
const rawLabelLayout = option.series[0].labelLayout;
assert.equal(typeof rawLabelLayout, 'function', 'horizontal auto labels must use the shared datum layout');
option.series[0].labelLayout = (params) => {
  const layout = rawLabelLayout(params);
  placements.set(params.dataIndex, layout.placement);
  return layout;
};

const chart = echarts.init(null, null, { renderer: 'svg', ssr: true, ...size });
try {
  chart.setOption(option);
  const displayList = chart.getZr().storage.getDisplayList(true);
  const renderedLabels = displayList
    .filter((item) => item.type === 'tspan' && expectedLabels.includes(String(item.style?.text ?? '')))
    .map((item) => ({
      text: String(item.style.text),
      color: item.style.fill,
      rect: transformedRect(item),
    }));
  const darkBackgroundShapes = displayList
    .filter((item) => item.type === 'rect' && item.style?.fill === tooltipBackground)
    .map((item) => {
      const rect = transformedRect(item);
      return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
    });
  const plotRect = chart.getModel().getComponent('grid', 0)?.coordinateSystem?.getRect?.();

  assert.deepEqual(
    new Set(placements.values()),
    new Set(['outside-end', 'inside-end', 'safe-band']),
    `fixture must exercise all horizontal label placements: ${JSON.stringify([...placements])}`,
  );
  assert.ok(plotRect, 'real ECharts render must expose the safe plot rectangle');
  assert.equal(renderedLabels.length, expectedLabels.length, 'each complete data label must render exactly once');
  for (const expected of expectedLabels) {
    assert.equal(renderedLabels.some(({ text }) => text === expected), true, `complete data label must render: ${expected}`);
  }
  const renderedCoordinates = renderedLabels.map(({ rect }) => `${rect.x.toFixed(2)},${rect.y.toFixed(2)}`);
  assert.equal(new Set(renderedCoordinates).size, renderedCoordinates.length, 'labels must not duplicate at the same coordinates');
  renderedLabels.forEach(({ text, rect }) => {
    assert.equal(rect.x >= plotRect.x - 0.5, true, `${text} must stay within the safe plot left edge`);
    assert.equal(rect.x + rect.width <= plotRect.x + plotRect.width + 0.5, true, `${text} must stay within the safe plot right edge`);
    assert.equal(rect.y >= plotRect.y - 0.5, true, `${text} must stay within the safe plot top edge`);
    assert.equal(rect.y + rect.height <= plotRect.y + plotRect.height + 0.5, true, `${text} must stay within the safe plot bottom edge`);
  });
  for (const [dataIndex, placement] of placements) {
    const label = renderedLabels.find(({ text }) => text === expectedLabels[dataIndex]);
    const hostColor = placement === 'inside-end'
      ? renderTokens.chart.palette[0]
      : renderTokens.surface.component;
    assert.equal(label.color, renderTokens.text.primary, `${placement} must retain the shared readable label color`);
    assert.equal(
      contrastRatio(label.color, hostColor) >= 4.5,
      true,
      `${placement} label must remain readable against its actual host background`,
    );
  }
  assert.equal(
    darkBackgroundShapes.length,
    0,
    `normal data labels must not render opaque tooltip-colored rectangles: ${JSON.stringify(darkBackgroundShapes)}`,
  );
  assert.equal(option.series[0].label.backgroundColor, undefined, 'normal data labels must remain background-free');
  assert.equal(option.tooltip.backgroundColor, tooltipBackground, 'tooltip must retain its themed background');
} finally {
  chart.dispose();
  await rm(outdir, { recursive: true, force: true });
}

console.log('horizontal bar label background regression test passed');
