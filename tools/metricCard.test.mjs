import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdir, readFile, rm } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const outdir = new URL('../.tmp-metric-card-test/', import.meta.url);
await rm(outdir, { recursive: true, force: true });
await mkdir(outdir, { recursive: true });

const outfile = new URL('metricCard.mjs', outdir);
await build({
  entryPoints: ['apps/shared/metricCard.ts'],
  outfile: fileURLToPath(outfile),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
});

const {
  metricDisplayNumber,
  normalizeMetricCardConfig,
  resolveMetricRowValue,
  serializeMetricCardConfig,
  solveMetricCardLayout,
  solveMetricTypography,
  resolveMetricConditionalStyle,
} = await import(pathToFileURL(fileURLToPath(outfile)).href);

const metricCardComponentSource = await readFile(
  'apps/admin/src/editor-components/metricCard/Component.vue',
  'utf8',
);
const metricCardSharedSource = await readFile('apps/shared/metricCard.ts', 'utf8');
const metricCardAttrSource = await readFile(
  'apps/admin/src/editor-components/metricCard/Attr.vue',
  'utf8',
);
const analysisEditorSource = await readFile(
  'apps/admin/src/views/analysis/AnalysisTableEditorView.vue',
  'utf8',
);
const dashboardEditorSource = await readFile(
  'apps/admin/src/views/dashboard-center/DashboardEditorView.vue',
  'utf8',
);

const desktopMetrics = {
  logicalSize: { width: 480, height: 240 },
  visualSize: { width: 480, height: 240 },
  renderScale: 1,
  dpr: 1,
};

function solveLayout(layout, itemCount = 3) {
  return solveMetricCardLayout({ layout, itemCount, metrics: desktopMetrics, spacing: 12 });
}

test('编辑器指标卡消费 ChartDataResult 且不把缺失 ratio 静默变为 0', () => {
  assert.match(metricCardComponentSource, /ChartDataResult/);
  assert.match(metricCardComponentSource, /numeratorField[\s\S]*denominatorField/);
  assert.doesNotMatch(metricCardComponentSource, /Number\([^)]*\)\s*\|\|\s*0/);
});

test('typography uses per-item fit and token unit ratio without truncation flags', () => {
  const result = solveMetricTypography({
    metrics: { logicalSize: { width: 360, height: 184 }, visualSize: { width: 360, height: 184 }, renderScale: 1, dpr: 1 },
    itemRects: [{ x: 0, y: 0, width: 360, height: 184 }],
    items: [{ label: '销售额', fullText: '￥123.5万元含税', unit: '万元' }],
    unitRatio: 0.44,
    measureText: ({ text, size }) => text.length * size * 0.55,
  });
  assert.equal(result.length, 1);
  assert.equal(result[0].unitFontSize, result[0].valueFontSize * 0.44);
  assert.equal(result[0].contentOverflow, false);
  assert.equal('truncate' in result[0], false);
});

test('短行指标字号必须连同紧凑内边距完整落在可用高度内', () => {
  const result = solveMetricTypography({
    metrics: { logicalSize: { width: 250, height: 48 }, visualSize: { width: 250, height: 48 }, renderScale: 1, dpr: 1 },
    itemRects: [{ x: 0, y: 0, width: 250, height: 48 }],
    items: [{ label: '销售数量求和', fullText: '2,109' }],
    unitRatio: 0.44,
    measureText: ({ text, size }) => text.length * size * 0.55,
  });
  assert.ok(result[0].valueLineHeight + 8 <= 48);
});

test('layout solver returns min size and vertical overflow instead of shrinking below contract', () => {
  const small = solveMetricCardLayout({
    layout: 'equal-strip', itemCount: 8,
    metrics: { logicalSize: { width: 180, height: 128 }, visualSize: { width: 180, height: 128 }, renderScale: 1, dpr: 1 },
    spacing: 12,
  });
  assert.equal(small.resolvedMode, 'stacked-overflow');
  assert.equal(small.overflow, 'vertical');
  assert.deepEqual(small.minVisualSize, { width: 464, height: 184 });
  assert.ok(small.contentVisualHeight >= 184);
  for (let index = 0; index < small.itemRects.length; index += 1) {
    const rect = small.itemRects[index];
    assert.ok(rect.width >= 104 && rect.height >= 76);
    for (let other = index + 1; other < small.itemRects.length; other += 1) {
      const candidate = small.itemRects[other];
      const overlaps = rect.x < candidate.x + candidate.width && rect.x + rect.width > candidate.x
        && rect.y < candidate.y + candidate.height && rect.y + rect.height > candidate.y;
      assert.equal(overlaps, false);
    }
  }
});

test('default-flow 将全部指标纵向等分并逐行满铺', () => {
  const result = solveLayout('default-flow');
  assert.equal(result.resolvedMode, 'default-grid');
  assert.equal(result.columns, 1);
  assert.equal(result.rows, 3);
  assert.equal(result.overflow, 'none');
  assert.equal(result.itemRects.length, 3);
  for (const rect of result.itemRects) {
    assert.equal(rect.x, 0);
    assert.equal(rect.width, desktopMetrics.visualSize.width);
  }
  assert.ok(result.itemRects[0].y < result.itemRects[1].y);
  assert.ok(result.itemRects[1].y < result.itemRects[2].y);
  const last = result.itemRects.at(-1);
  assert.equal(last.y + last.height, desktopMetrics.visualSize.height);
});

test('hero-support-1 和 hero-support-2 使用满宽主指标与满宽辅助指标行', () => {
  for (const layout of ['hero-support-1', 'hero-support-2']) {
    const result = solveLayout(layout);
    assert.equal(result.heroIndex, 0);
    assert.equal(result.itemRects[0].x, 0);
    assert.equal(result.itemRects[0].width, desktopMetrics.visualSize.width);
    assert.ok(result.itemRects[0].height > result.itemRects[1].height);
    for (const rect of result.itemRects.slice(1)) {
      assert.equal(rect.x, 0);
      assert.equal(rect.width, desktopMetrics.visualSize.width);
    }
    assert.ok(result.itemRects[1].y < result.itemRects[2].y);
    const last = result.itemRects.at(-1);
    assert.equal(last.y + last.height, desktopMetrics.visualSize.height);
  }
});

test('hero-support-3 将辅助指标等权铺满主指标下方', () => {
  const result = solveLayout('hero-support-3');
  assert.equal(result.resolvedMode, 'hero-3');
  assert.equal(result.heroIndex, 0);
  assert.equal(result.itemRects[0].width, desktopMetrics.visualSize.width);
  assert.equal(result.itemRects[1].y, result.itemRects[2].y);
  assert.equal(result.itemRects[1].height, result.itemRects[2].height);
  assert.equal(result.itemRects[1].width, result.itemRects[2].width);
  assert.equal(result.itemRects[1].x, 0);
  assert.equal(result.itemRects[2].x + result.itemRects[2].width, desktopMetrics.visualSize.width);
});

test('equal-pair 和 equal-strip 以等权单元格满铺可用区域', () => {
  const pair = solveLayout('equal-pair', 4);
  assert.equal(pair.columns, 2);
  assert.equal(pair.rows, 2);
  assert.equal(pair.itemRects[0].width, pair.itemRects[1].width);
  assert.equal(pair.itemRects[0].height, pair.itemRects[2].height);
  assert.equal(pair.itemRects[3].x + pair.itemRects[3].width, desktopMetrics.visualSize.width);
  assert.equal(pair.itemRects[3].y + pair.itemRects[3].height, desktopMetrics.visualSize.height);

  const strip = solveLayout('equal-strip', 4);
  assert.equal(strip.columns, 4);
  assert.equal(strip.rows, 1);
  assert.equal(strip.itemRects[0].height, desktopMetrics.visualSize.height);
  assert.equal(strip.itemRects[3].x + strip.itemRects[3].width, desktopMetrics.visualSize.width);
});

test('equal-pair 在参考卡片高度下保持双列满铺而不是提前滚动', () => {
  const result = solveMetricCardLayout({
    layout: 'equal-pair',
    itemCount: 3,
    metrics: {
      logicalSize: { width: 280, height: 174 },
      visualSize: { width: 280, height: 174 },
      renderScale: 1,
      dpr: 1,
    },
    spacing: 8,
  });
  assert.equal(result.resolvedMode, 'equal-pair');
  assert.equal(result.overflow, 'none');
  assert.equal(result.columns, 2);
  assert.equal(result.rows, 2);
  assert.equal(result.itemRects[0].width, result.itemRects[1].width);
  assert.equal(result.itemRects[0].height, result.itemRects[2].height);
  assert.equal(result.itemRects[2].x, 0);
  assert.equal(result.itemRects[2].width, 280);
});

test('看板与分析表编辑器暴露同一组六种指标卡布局', () => {
  const layouts = [
    'default-flow',
    'hero-support-1',
    'hero-support-2',
    'hero-support-3',
    'equal-pair',
    'equal-strip',
  ];
  for (const layout of layouts) {
    assert.match(metricCardSharedSource, new RegExp(layout));
  }
  assert.match(metricCardAttrSource, /METRIC_CARD_LAYOUT_OPTIONS/);
  assert.match(analysisEditorSource, /METRIC_CARD_LAYOUT_OPTIONS/);
  assert.match(metricCardAttrSource, /metricCardSchemaVersion\s*=\s*2/);
});

test('分析表导入看板时保留指标卡布局版本与所选模板', () => {
  assert.match(
    dashboardEditorSource,
    /normalizeMetricCardConfig\(\{[\s\S]*metricCardLayout:\s*cfg\.metricCardLayout,[\s\S]*metricCardSchemaVersion:\s*cfg\.metricCardSchemaVersion/,
  );
  assert.match(dashboardEditorSource, /metricCardSchemaVersion:\s*metricCardSchemaVersion/);
});

test('legacy layout intent remains byte-stable until explicit selection', () => {
  const normalized = normalizeMetricCardConfig({
    metricItems: [{ field: 'sales' }, { field: 'profit' }],
    metricCardLayout: 'vertical-strip',
  });
  assert.equal(normalized.schemaVersion, 1);
  assert.equal(normalized.persistedLayout, 'vertical-strip');
  assert.equal(normalized.requestedLayout, 'default-flow');
  assert.equal(normalized.legacyMode, 'legacy-vertical');
  const untouched = serializeMetricCardConfig(normalized, { layoutSelectionChanged: false });
  assert.equal(untouched.metricCardLayout, 'vertical-strip');
  assert.equal('metricCardSchemaVersion' in untouched, false);
  const explicit = serializeMetricCardConfig(normalized, { layoutSelectionChanged: true, selectedLayout: 'hero-support-2' });
  assert.equal(explicit.metricCardSchemaVersion, 2);
  assert.equal(explicit.metricCardLayout, 'hero-support-2');
});

test('旧 yFields 配置迁移为稳定的多指标配置', () => {
  const normalized = normalizeMetricCardConfig({
    yFields: [
      {
        field: 'sales',
        displayName: '销售额',
        aggregation: 'AVG',
        unit: 'wan',
        unitSuffix: '万元',
        decimalPlaces: 2,
        color: '#1677ff',
        conditionalRules: [{ id: 'high', operator: 'gt', value: 100, icon: 'arrow-up' }],
      },
      'profit',
    ],
  });

  assert.equal(normalized.metricCardLayout, 'hero-support');
  assert.deepEqual(normalized.metricItems, [
    {
      id: 'metric-sales-0',
      field: 'sales',
      displayName: '销售额',
      aggregation: 'AVG',
      unit: 'wan',
      unitSuffix: '万元',
      decimalPlaces: 2,
      color: '#1677ff',
      conditionalRules: [{ id: 'high', operator: 'gt', value: 100, icon: 'arrow-up' }],
    },
    {
      id: 'metric-profit-1',
      field: 'profit',
      aggregation: 'SUM',
    },
  ]);
});

test('旧 roles.currentValue 配置可迁移为单指标', () => {
  const normalized = normalizeMetricCardConfig({
    roles: {
      currentValue: {
        field: 'profit_rate',
        displayName: '利润率',
        aggregation: 'MAX',
        unit: '%',
        unitSuffix: '%',
        color: '#52c41a',
        conditionalRules: [{ id: 'low', operator: 'lte', value: 20, icon: 'arrow-down' }],
      },
    },
  });

  assert.deepEqual(normalized.metricItems, [{
    id: 'metric-profit_rate-0',
    field: 'profit_rate',
    displayName: '利润率',
    aggregation: 'MAX',
    unit: '%',
    unitSuffix: '%',
    color: '#52c41a',
    conditionalRules: [{ id: 'low', operator: 'lte', value: 20, icon: 'arrow-down' }],
  }]);
});

test('metricItems 优先于旧字段并保留已有 id', () => {
  const normalized = normalizeMetricCardConfig({
    metricItems: [{ id: 'existing-profit', field: 'profit', aggregation: 'MIN' }],
    yFields: [{ field: 'sales' }],
    roles: { currentValue: { field: 'orders' } },
  });

  assert.deepEqual(normalized.metricItems, [{
    id: 'existing-profit',
    field: 'profit',
    aggregation: 'MIN',
  }]);
});

test('指标卡标准化必须保留 ratio 分子分母元数据', () => {
  const normalized = normalizeMetricCardConfig({
    metricItems: [{
      field: '人员费比_含短视频',
      displayName: '人员费比',
      aggregation: 'RATIO',
      metricKind: 'ratio',
      numeratorField: '总花费_含短视频',
      denominatorField: '实际销售额',
      numeratorAggregation: 'SUM',
      denominatorAggregation: 'SUM',
      ratioMultiplier: 100,
      unit: '%',
      decimalPlaces: 2,
    }],
  });

  assert.deepEqual(normalized.metricItems[0], {
    id: 'metric-人员费比_含短视频-0',
    field: '人员费比_含短视频',
    displayName: '人员费比',
    aggregation: 'RATIO',
    metricKind: 'ratio',
    numeratorField: '总花费_含短视频',
    denominatorField: '实际销售额',
    numeratorAggregation: 'SUM',
    denominatorAggregation: 'SUM',
    ratioMultiplier: 100,
    unit: '%',
    decimalPlaces: 2,
  });
});

test('指标标准化过滤空字段并最多保留八项', () => {
  const metricItems = [
    { field: '' },
    null,
    ...Array.from({ length: 10 }, (_, index) => ({ field: `metric_${index + 1}` })),
  ];
  const normalized = normalizeMetricCardConfig({ metricItems });

  assert.equal(normalized.metricItems.length, 8);
  assert.deepEqual(
    normalized.metricItems.map((item) => item.field),
    Array.from({ length: 8 }, (_, index) => `metric_${index + 1}`),
  );
  assert.equal(normalized.metricItems[0].id, 'metric-metric_1-0');
  assert.equal(normalized.metricItems[7].id, 'metric-metric_8-7');
});

test('四种布局有效且未知布局回退主辅布局', () => {
  for (const layout of ['hero-support', 'equal-grid', 'horizontal-strip', 'vertical-strip']) {
    assert.equal(normalizeMetricCardConfig({ metricCardLayout: layout }).metricCardLayout, layout);
  }
  assert.equal(normalizeMetricCardConfig({ metricCardLayout: 'unknown' }).metricCardLayout, 'hero-support');
  assert.equal(normalizeMetricCardConfig({}).metricCardLayout, 'hero-support');
});

test('最终显示数值沿用万亿千和百分比语义', () => {
  assert.equal(metricDisplayNumber(1_234_560, { unit: 'wan', decimalPlaces: 2 }), 123.46);
  assert.equal(metricDisplayNumber(250_000_000, { unit: 'yi', decimalPlaces: 2 }), 2.5);
  assert.equal(metricDisplayNumber(12_345, { unit: 'qian', decimalPlaces: 1 }), 12.3);
  assert.equal(metricDisplayNumber(26.694, { unit: '%', decimalPlaces: 2 }), 26.69);
  assert.equal(metricDisplayNumber(26.694, { unit: '百分比', decimalPlaces: 1 }), 26.7);
});

test('指标行取值在 rows 为 null 时使用 series 兜底，避免管理端指标卡显示 --', () => {
  const row = {
    实际销售额: 172263596.97,
    人员费比_含短视频: null,
    '人员费比_不含短视频(SUM)': '',
  };

  assert.equal(
    resolveMetricRowValue(row, { field: '人员费比_含短视频', displayName: '人员费比_含短视频' }, 0),
    0,
  );
  assert.equal(
    resolveMetricRowValue(row, { field: '人员费比_不含短视频', displayName: '人员费比_不含短视频', aggregation: 'SUM' }, 0.12),
    0.12,
  );
  assert.equal(
    resolveMetricRowValue(row, { field: '实际销售额', displayName: '实际销售额' }, 0),
    172263596.97,
  );
});

test('非有限值和空值没有可参与条件判断的显示数值', () => {
  assert.equal(metricDisplayNumber(undefined, { unit: 'wan' }), null);
  assert.equal(metricDisplayNumber(null, { unit: 'wan' }), null);
  assert.equal(metricDisplayNumber('', { unit: 'wan' }), null);
  assert.equal(metricDisplayNumber(Number.NaN, { unit: 'wan' }), null);
  assert.equal(metricDisplayNumber(Number.POSITIVE_INFINITY, { unit: 'wan' }), null);
});

test('between 包含边界并按第一条命中规则返回全部样式字段', () => {
  const rules = [
    {
      id: 'healthy',
      operator: 'between',
      value: [80, 120],
      textColor: '#c63d3d',
      backgroundColor: '#fff1f0',
      icon: 'arrow-up',
      bold: true,
    },
    {
      id: 'fallback',
      operator: 'gte',
      value: 80,
      textColor: '#1677ff',
      icon: 'arrow-flat',
      bold: false,
    },
  ];

  assert.deepEqual(resolveMetricConditionalStyle(80, rules), {
    textColor: '#c63d3d',
    backgroundColor: '#fff1f0',
    icon: 'arrow-up',
    bold: true,
  });
  assert.deepEqual(resolveMetricConditionalStyle(120, rules), {
    textColor: '#c63d3d',
    backgroundColor: '#fff1f0',
    icon: 'arrow-up',
    bold: true,
  });
});

test('支持全部比较运算并在未命中时返回空样式', () => {
  const cases = [
    ['gt', 101, 100],
    ['gte', 100, 100],
    ['lt', 99, 100],
    ['lte', 100, 100],
    ['eq', 100, 100],
  ];

  for (const [operator, displayValue, threshold] of cases) {
    assert.deepEqual(resolveMetricConditionalStyle(displayValue, [{
      id: operator,
      operator,
      value: threshold,
      textColor: '#123456',
      backgroundColor: '#f5f5f5',
      icon: 'none',
      bold: false,
    }]), {
      textColor: '#123456',
      backgroundColor: '#f5f5f5',
      icon: 'none',
      bold: false,
    });
  }

  assert.deepEqual(resolveMetricConditionalStyle(100, [{
    id: 'high',
    operator: 'gt',
    value: 100,
    textColor: '#c63d3d',
  }]), {});
  assert.deepEqual(resolveMetricConditionalStyle(null, [{
    id: 'low',
    operator: 'lte',
    value: 100,
    textColor: '#168260',
    icon: 'arrow-down',
  }]), {});
  assert.deepEqual(resolveMetricConditionalStyle(Number.NaN, [{
    id: 'nan', operator: 'gt', value: 0, textColor: '#c63d3d',
  }]), {});
  assert.deepEqual(resolveMetricConditionalStyle(Number.POSITIVE_INFINITY, [{
    id: 'infinity', operator: 'gt', value: 0, textColor: '#c63d3d',
  }]), {});
});
