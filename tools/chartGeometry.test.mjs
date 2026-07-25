import assert from 'node:assert/strict';
import { mkdir, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const outdir = resolve('.tmp-chart-geometry-test');
const outfile = resolve(outdir, 'chartGeometry.mjs');
await rm(outdir, { recursive: true, force: true });
await mkdir(outdir, { recursive: true });

try {
  await build({
    entryPoints: [resolve('apps/shared/chartGeometry.ts')],
    outfile,
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node20',
  });

  const geometryModuleUrl = pathToFileURL(outfile).href;
  const geometryModule = await import(`${geometryModuleUrl}?v=${Date.now()}`);
  const {
    CHART_FONT_FAMILY,
    measureCategoryMetrics,
    resolveBarGroupGeometry,
    resolveChartGeometry,
  } = geometryModule;

  const twoPhaseFixture = {
    chartType: 'horizontalBar',
    logicalSize: { width: 360, height: 220 },
    renderScale: 1,
    categories: ['首窗', '尾窗'],
    totalSeriesCount: 1,
    barSeriesCount: 1,
    longestValueLabelWidth: 66,
  };
  const measuredFixture = {
    generation: 'g-tail',
    plotRect: { x: 20, y: 8, width: 120, height: 80 },
    visibleWindow: { startRawIndex: 150, endRawIndex: 151 },
    marks: [{
      seriesId: 'sales',
      rawIndex: 150,
      categoryIndex: 150,
      barRect: { x: 20, y: 20, width: 18, height: 10 },
      barHostSamples: [{ status: 'sampled', r: 64, g: 64, b: 64, a: 1 }],
    }],
    labels: [{
      seriesId: 'sales',
      rawIndex: 150,
      text: '123456789',
      fontFamily: 'SimSun',
      fontSize: 11,
      measuredWidth: 66,
      measuredHeight: 12,
    }],
    surfaceHostSamples: [{ status: 'sampled', r: 255, g: 255, b: 255, a: 1 }],
  };
  const initial = resolveChartGeometry({ ...twoPhaseFixture, rendered: undefined });
  assert.equal(initial.phase, 'initial');
  assert.equal(initial.requiresRemeasure, true);
  assert.equal(initial.labels.items.length, 0);

  const final = resolveChartGeometry({ ...twoPhaseFixture, rendered: measuredFixture });
  const finalAgain = resolveChartGeometry({ ...twoPhaseFixture, rendered: measuredFixture });
  assert.equal(final.phase, 'final');
  assert.equal(final.requiresRemeasure, false);
  assert.equal(final.signature, finalAgain.signature);
  assert.equal(final.session.generation, 'g-tail');
  assert.equal(final.session.railRemeasureCount <= 1, true);
  assert.equal(final.labels.items.every((item) => Number.isInteger(item.rawIndex)), true);

  const segmenterDescriptor = Object.getOwnPropertyDescriptor(Intl, 'Segmenter');
  Object.defineProperty(Intl, 'Segmenter', {
    configurable: true,
    writable: true,
    value: undefined,
  });
  let fallbackGeometryModule;
  try {
    fallbackGeometryModule = await import(`${geometryModuleUrl}?fallback=${Date.now()}`);
  } finally {
    if (segmenterDescriptor) {
      Object.defineProperty(Intl, 'Segmenter', segmenterDescriptor);
    } else {
      delete Intl.Segmenter;
    }
  }

  assert.equal(CHART_FONT_FAMILY, 'SimSun, "宋体", STSong, serif');

  function chartTextMeasurementCalls(module, text) {
    const calls = [];
    module.resolveChartGeometry({
      chartType: 'bar',
      logicalSize: { width: 400, height: 240 },
      renderScale: 1,
      categories: [text],
      totalSeriesCount: 1,
      barSeriesCount: 1,
      measureText(value, fontSize) {
        calls.push(value);
        return [...value].length * fontSize;
      },
    });
    return calls;
  }

  for (const [name, text] of [
    ['ZWJ family', '\u{1F468}\u200D\u{1F469}\u200D\u{1F467}\u200D\u{1F466}'],
    ['combining mark', 'e\u0301'],
    ['variation selector', '\u2708\uFE0F'],
    ['skin tone', '\u{1F44D}\u{1F3FD}'],
    ['regional flag', '\u{1F1E8}\u{1F1F3}'],
    ['Hangul Jamo', '\u1100\u1161'],
    ['Indic ZWJ conjunct', '\u0915\u094D\u200D\u0937'],
    ['Prepend', '\u0600A'],
    ['forced newlines', 'A\r\nB\nC'],
  ]) {
    const nativeCalls = chartTextMeasurementCalls(geometryModule, text);
    const fallbackCalls = chartTextMeasurementCalls(fallbackGeometryModule, text);
    assert.deepEqual(
      fallbackCalls,
      nativeCalls,
      `${name} 在无 Intl.Segmenter 时必须保持与原生 grapheme 分段一致`,
    );
    assert.equal(
      fallbackCalls.every((value) => !/[\r\n]/.test(value)),
      true,
      `${name} 的强制换行符不得作为 grapheme 进入文本测量`,
    );
  }

  const denseCategories = Array.from({ length: 163 }, (_, index) => (
    index === 91 ? '华东区域高端环保净味抗菌全效内墙乳胶漆重点经销商专项销售目标' : `类目-${index + 1}`
  ));
  const denseColumn = resolveChartGeometry({
    chartType: 'bar',
    logicalSize: { width: 560, height: 360 },
    renderScale: 1,
    categories: denseCategories,
    totalSeriesCount: 3,
    barSeriesCount: 3,
    legendRequested: true,
    longestValueLabelWidth: 56,
  });
  assert.equal(denseColumn.navigator.orientation, 'horizontal');
  assert.equal(denseColumn.navigator.visibleCount < denseCategories.length, true);
  assert.equal(denseColumn.bar.minimumSlotSpan >= 25, true);
  assert.equal(denseColumn.bar.minimumSlotSpan <= 96, true);
  assert.deepEqual(denseColumn.legend, { visible: true, position: 'bottom', mode: 'scroll' });

  const horizontalShort = resolveChartGeometry({
    chartType: 'horizontalBar',
    logicalSize: { width: 520, height: 180 },
    renderScale: 1,
    categories: denseCategories,
    totalSeriesCount: 1,
    barSeriesCount: 1,
    longestValueLabelWidth: 56,
  });
  const horizontalTall = resolveChartGeometry({
    ...horizontalShort.normalizedInput,
    logicalSize: { width: 520, height: 520 },
  });
  assert.equal(horizontalShort.navigator.orientation, 'vertical');
  assert.equal(horizontalShort.navigator.visibleCount >= 3, true);
  assert.equal(horizontalTall.navigator.visibleCount > horizontalShort.navigator.visibleCount, true);
  assert.equal(horizontalShort.bar.minimumSlotSpan, horizontalTall.bar.minimumSlotSpan);

  const narrowColumns = resolveChartGeometry({
    chartType: 'bar',
    logicalSize: { width: 260, height: 280 },
    renderScale: 1,
    categories: denseCategories,
    totalSeriesCount: 2,
    barSeriesCount: 2,
  });
  const wideColumns = resolveChartGeometry({
    ...narrowColumns.normalizedInput,
    logicalSize: { width: 880, height: 280 },
  });
  assert.equal(wideColumns.navigator.visibleCount > narrowColumns.navigator.visibleCount, true);

  const shortTwentyOneCategories = Array.from({ length: 21 }, (_, index) => `C${index + 1}`);
  const wideShortColumns = resolveChartGeometry({
    chartType: 'bar',
    logicalSize: { width: 800, height: 360 },
    renderScale: 1,
    categories: shortTwentyOneCategories,
    totalSeriesCount: 2,
    barSeriesCount: 2,
    categoryGapPercent: 10,
    seriesGapPercent: 0,
    longestValueLabelWidth: 0,
  });
  assert.equal(wideShortColumns.normalizedInput.sourceCategoryCount, 21);
  assert.equal(
    wideShortColumns.navigator.visibleCount,
    21,
    '800x360 的 21 个短类目柱状图应使用可用绘图区完整展示，不应被 48px 固定槽位误判为需要 slider',
  );
  assert.equal(wideShortColumns.navigator.enabled, false);

  const denseCapacity = resolveChartGeometry({
    chartType: 'bar',
    logicalSize: { width: 800, height: 360 },
    renderScale: 1,
    categories: Array.from({ length: 163 }, (_, index) => `C${index + 1}`),
    totalSeriesCount: 3,
    barSeriesCount: 3,
    categoryGapPercent: 10,
    seriesGapPercent: 0,
    longestValueLabelWidth: 0,
  });
  const looseCapacity = resolveChartGeometry({
    ...denseCapacity.normalizedInput,
    categoryGapPercent: 60,
    seriesGapPercent: 80,
  });
  assert.equal(denseCapacity.navigator.orientation, 'horizontal');
  assert.equal(denseCapacity.normalizedInput.sourceCategoryCount, 163);
  assert.equal(denseCapacity.navigator.visibleCount < 163, true, '163 个柱状图类目放不下时必须保留横向 slider');
  assert.ok(
    denseCapacity.bar.barWidth > looseCapacity.bar.barWidth
      || denseCapacity.navigator.visibleCount > looseCapacity.navigator.visibleCount,
    '更小类目/组内间距必须转换成更宽柱体或更大可见容量',
  );
  assert.notEqual(denseCapacity.bar.seriesGap, looseCapacity.bar.seriesGap);

  const wideHorizontalCapacity = resolveChartGeometry({
    chartType: 'horizontalBar',
    logicalSize: { width: 800, height: 360 },
    renderScale: 1,
    categories: Array.from({ length: 163 }, (_, index) => `H${index + 1}`),
    totalSeriesCount: 1,
    barSeriesCount: 1,
    longestValueLabelWidth: 0,
  });
  assert.equal(wideHorizontalCapacity.navigator.orientation, 'vertical');
  assert.equal(wideHorizontalCapacity.normalizedInput.sourceCategoryCount, 163);
  assert.equal(wideHorizontalCapacity.navigator.visibleCount < 163, true, '163 个条形图类目放不下时必须保留纵向 slider');

  const highGapMultiSeriesColumn = resolveChartGeometry({
    chartType: 'bar',
    logicalSize: { width: 800, height: 360 },
    renderScale: 1,
    categories: Array.from({ length: 163 }, (_, index) => `C${index + 1}`),
    totalSeriesCount: 9,
    barSeriesCount: 9,
    categoryGapPercent: 80,
    seriesGapPercent: 100,
    longestValueLabelWidth: 0,
  });
  assert.equal(
    highGapMultiSeriesColumn.bar.minimumSlotSpan > 96,
    true,
    '多系列高间距柱状图的最小槽位不能被文本阅读上限压到 96px',
  );
  assert.equal(
    highGapMultiSeriesColumn.bar.minimumWidthFeasible,
    true,
    '容量求解必须先收窄可见窗口，保证组内每根柱子仍达到最小可读宽度',
  );

  const oneBar = resolveBarGroupGeometry({ categorySlotSpan: 72, barSeriesCount: 1 });
  assert.equal(oneBar.seriesGap, 0);
  const threeBars = resolveBarGroupGeometry({ categorySlotSpan: 72, barSeriesCount: 3 });
  assert.equal(threeBars.categoryGap > 0, true);
  assert.equal(threeBars.seriesGap > 0, true);
  assert.equal(threeBars.groupSpan < 72, true);
  assert.equal(threeBars.barMaxWidth * 3 + threeBars.seriesGap * 2 <= threeBars.groupSpan + 0.001, true);

  const singleSeries = resolveChartGeometry({
    chartType: 'line', logicalSize: { width: 480, height: 300 }, renderScale: 1,
    categories: ['一月'], totalSeriesCount: 1, barSeriesCount: 0,
  });
  assert.deepEqual(singleSeries.legend, { visible: false, position: 'none', mode: 'plain' });

  const invalid = resolveChartGeometry({
    chartType: 'bar', logicalSize: { width: Number.NaN, height: Infinity }, renderScale: -1,
    categories: denseCategories, totalSeriesCount: Number.NaN, barSeriesCount: Infinity,
    longestValueLabelWidth: Number.NaN,
  });
  assert.equal(Object.values(invalid.viewport.grid).filter((value) => typeof value === 'number').every(Number.isFinite), true);
  assert.equal(Number.isFinite(invalid.navigator.visibleCount), true);
  assert.equal(Number.isFinite(invalid.bar.minimumSlotSpan), true);

  const horizontalNames = Array.from({ length: 163 }, (_, index) => `项${index + 1}`);
  const horizontalOutlier = horizontalNames.map((label, index) => (
    index === 47 ? '超长类目名称'.repeat(80) : label
  ));
  const horizontalExtreme = horizontalNames.map(() => '极长类目名称'.repeat(80));
  const horizontalCapacity = [horizontalNames, horizontalOutlier, horizontalExtreme].map((categories) => (
    resolveChartGeometry({
      chartType: 'horizontalBar',
      logicalSize: { width: 720, height: 240 },
      renderScale: 1,
      categories,
      totalSeriesCount: 9,
      barSeriesCount: 1,
    }).navigator.visibleCount
  ));
  assert.deepEqual(
    horizontalCapacity,
    [horizontalCapacity[0], horizontalCapacity[0], horizontalCapacity[0]],
    '横条容量只能由 plot 高度、barSeriesCount 与最小字号决定',
  );

  const twoLineCappedLabels = Array.from({ length: 163 }, (_, index) => (
    index < 129 ? 'X'.repeat(12) : '超长标签'.repeat(80)
  ));
  const twoLineGeometry = resolveChartGeometry({
    chartType: 'bar', logicalSize: { width: 720, height: 320 }, renderScale: 1,
    categories: twoLineCappedLabels, totalSeriesCount: 2, barSeriesCount: 2,
  });
  assert.equal(twoLineGeometry.bar.minimumSlotSpan >= 48, true, '两行阅读槽位必须覆盖 80 分位标签的半宽和留白');
  assert.equal(twoLineGeometry.bar.minimumSlotSpan < 96, true, '两行可读时不得退回 96px 单行保守槽位');

  const denseGap = resolveBarGroupGeometry({
    categorySlotSpan: 100,
    barSeriesCount: 3,
    categoryGapPercent: '10%',
    seriesGapPercent: '10%',
    widthMode: 'auto',
  });
  const sparseGap = resolveBarGroupGeometry({
    categorySlotSpan: 100,
    barSeriesCount: 3,
    categoryGapPercent: '80%',
    seriesGapPercent: '100%',
    widthMode: 'auto',
  });
  assert.notEqual(denseGap.groupSpan, sparseGap.groupSpan);
  assert.notEqual(denseGap.seriesGap, sparseGap.seriesGap);
  const fixedBar = resolveBarGroupGeometry({
    categorySlotSpan: 5,
    barSeriesCount: 3,
    categoryGapPercent: '80%',
    seriesGapPercent: '100%',
    widthMode: 'fixed',
    fixedWidth: 96,
  });
  assert.equal(fixedBar.barWidth * 3 + fixedBar.seriesGap * 2 <= fixedBar.groupSpan + 0.001, true);
  for (const categorySlotSpan of [0, 0.1, 1, 5]) {
    const geometry = resolveBarGroupGeometry({
      categorySlotSpan,
      barSeriesCount: 3,
      categoryGapPercent: '80%',
      seriesGapPercent: '100%',
      widthMode: 'auto',
    });
    assert.equal(geometry.barWidth * 3 + geometry.seriesGap * 2 <= geometry.groupSpan + 0.001, true);
  }
  const minimumWidthFeasible = resolveBarGroupGeometry({
    categorySlotSpan: 72,
    barSeriesCount: 3,
    categoryGapPercent: 20,
    seriesGapPercent: 30,
    minimumWidth: 4,
  });
  const minimumWidthInfeasible = resolveBarGroupGeometry({
    categorySlotSpan: 1,
    barSeriesCount: 3,
    categoryGapPercent: 80,
    seriesGapPercent: 100,
    minimumWidth: 4,
  });
  assert.equal(minimumWidthFeasible.minimumWidthFeasible, true, '可用槽位必须声明最小柱宽可行');
  assert.equal(minimumWidthInfeasible.minimumWidthFeasible, false, '极小槽位必须声明最小柱宽不可行');
  assert.equal(minimumWidthInfeasible.groupSpan <= 1 + 0.001, true, '最小柱宽不可行时不得溢出槽位');

  const microMulti = resolveChartGeometry({
    chartType: 'bar', logicalSize: { width: 100, height: 100 }, renderScale: 1,
    categories: denseCategories, totalSeriesCount: 3, barSeriesCount: 3, legendRequested: true,
  });
  assert.deepEqual(microMulti.legend, { visible: false, position: 'none', mode: 'plain' });
  const tallDenseMulti = resolveChartGeometry({
    chartType: 'bar', logicalSize: { width: 560, height: 360 }, renderScale: 1,
    categories: denseCategories, totalSeriesCount: 3, barSeriesCount: 3, legendRequested: true,
  });
  assert.deepEqual(tallDenseMulti.legend, { visible: true, position: 'bottom', mode: 'scroll' });

  const eightChineseSlot = resolveChartGeometry({
    chartType: 'bar', logicalSize: { width: 720, height: 320 }, renderScale: 1,
    categories: Array.from({ length: 163 }, () => '中文标签中文标签'),
    totalSeriesCount: 1, barSeriesCount: 1,
  });
  assert.equal(eightChineseSlot.bar.minimumSlotSpan >= 50, true, '8 个中文字符应按两行可读宽度预留槽位');
  assert.equal(eightChineseSlot.bar.minimumSlotSpan < 96, true, '两行中文标签不应被 96px 单行槽位误判为更低容量');
  const robustSlot = resolveChartGeometry({
    chartType: 'bar', logicalSize: { width: 720, height: 320 }, renderScale: 1,
    categories: Array.from({ length: 163 }, (_, index) => index < 131 ? '短' : '异常超长标签'.repeat(80)),
    totalSeriesCount: 1, barSeriesCount: 1,
  });
  assert.equal(robustSlot.bar.minimumSlotSpan <= 30, true, '异常超长标签不得污染 80 分位的短标签槽位');

  for (const fixedWidth of [0, 1, 8, 96, 1000]) {
    const fixed = resolveBarGroupGeometry({
      categorySlotSpan: 500,
      barSeriesCount: 3,
      categoryGapPercent: 10,
      seriesGapPercent: 10,
      widthMode: 'fixed',
      fixedWidth,
    });
    const expectedWidth = fixedWidth <= 8 ? 8 : fixedWidth >= 96 ? 96 : fixedWidth;
    assert.equal(fixed.barWidth, expectedWidth, `fixedWidth=${fixedWidth} 必须钳制到 8..96`);
    assert.equal(fixed.groupSpan, fixed.barWidth * 3 + fixed.seriesGap * 2, 'groupSpan 必须是实际占用');
  }
  for (const categorySlotSpan of [0, 0.1, 1, 5]) {
    const fixed = resolveBarGroupGeometry({
      categorySlotSpan,
      barSeriesCount: 3,
      categoryGapPercent: 80,
      seriesGapPercent: 100,
      widthMode: 'fixed',
      fixedWidth: 96,
    });
    assert.equal(fixed.groupSpan <= categorySlotSpan + 0.001, true, '小槽位 fixed 模式不得溢出类目槽位');
    assert.equal(fixed.groupSpan, fixed.barWidth * 3 + fixed.seriesGap * 2);
  }

  for (const [legendRequested, totalSeriesCount, size, expectedLegend] of [
    [false, 1, { width: 480, height: 300 }, { visible: false, position: 'none', mode: 'plain' }],
    [true, 1, { width: 480, height: 300 }, { visible: false, position: 'none', mode: 'plain' }],
    [false, 3, { width: 480, height: 300 }, { visible: false, position: 'none', mode: 'plain' }],
    [true, 3, { width: 480, height: 300 }, { visible: true, position: 'bottom', mode: 'scroll' }],
    [false, 3, { width: 100, height: 100 }, { visible: false, position: 'none', mode: 'plain' }],
    [true, 3, { width: 100, height: 100 }, { visible: false, position: 'none', mode: 'plain' }],
  ]) {
    const geometry = resolveChartGeometry({
      chartType: 'bar', logicalSize: size, renderScale: 1, categories: ['一月'],
      totalSeriesCount, barSeriesCount: totalSeriesCount, legendRequested,
    });
    const visible = Boolean(legendRequested) && totalSeriesCount > 1;
    assert.deepEqual(
      geometry.legend,
      expectedLegend,
      `legendRequested=${legendRequested}, totalSeriesCount=${totalSeriesCount}`,
    );
    assert.equal(geometry.viewport.legend.band > 0, expectedLegend.visible, '视觉图例隐藏时不得保留 legend band');
  }

  const nineBars = resolveChartGeometry({
    chartType: 'horizontalBar', logicalSize: { width: 720, height: 240 }, renderScale: 1,
    categories: Array.from({ length: 163 }, (_, index) => `类目${index + 1}`),
    totalSeriesCount: 9, barSeriesCount: 9, categoryGapPercent: 20, seriesGapPercent: 30,
  });
  assert.equal(nineBars.bar.minimumSlotSpan >= 57, true, '9 柱类目槽位必须可容纳 4px 最小柱宽及组内间隔');
  assert.equal(nineBars.bar.barWidth >= 4, true, '正常 720x240 容器的 9 柱宽不得低于 4px');

  const sourceCategories = Array.from({ length: 163 }, (_, index) => `源类目${index + 1}`);
  const sourceCountGeometry = resolveChartGeometry({
    chartType: 'bar', logicalSize: { width: 360, height: 240 }, renderScale: 1,
    categories: sourceCategories, totalSeriesCount: 1, barSeriesCount: 1,
    viewportInput: { categoryNavigation: { categoryCount: 1, seriesCount: 1, longestCategoryWidth: 0, longestValueLabelWidth: 0, labelHeight: 11 } },
  });
  assert.equal(sourceCountGeometry.normalizedInput.sourceCategoryCount, 163);
  assert.equal(sourceCountGeometry.navigator.visibleCount < 163, true, 'viewportInput 不得覆盖 categories 的源类目数');

  const scaledFontGeometry = resolveChartGeometry({
    chartType: 'bar', logicalSize: { width: 480, height: 300 }, renderScale: 0.5,
    categories: ['一月'], totalSeriesCount: 1, barSeriesCount: 1,
    axisFontSize: 14, dataLabelFontSize: 12, titleFontSize: 16,
  });
  assert.equal(scaledFontGeometry.strategy.text.axisFontSize * 0.5 >= 11, true);
  assert.equal(scaledFontGeometry.strategy.text.labelFontSize * 0.5 >= 11, true);
  assert.equal(scaledFontGeometry.strategy.text.titleFontSize * 0.5 >= 11, true);
  assert.equal(scaledFontGeometry.strategy.text.minimumVisualFontSize, 11);

  const measuredCategories = ['甲', '乙', '丙'];
  const measurementCalls = [];
  const measuredMetrics = measureCategoryMetrics(
    measuredCategories,
    11,
    (category, fontSize) => {
      measurementCalls.push({ category, fontSize });
      return String(category).length * fontSize;
    },
  );
  assert.equal(measurementCalls.length, measuredCategories.length, '每个类目只允许测量一次');
  assert.deepEqual(measurementCalls.map(({ category }) => category), measuredCategories);
  assert.equal(measuredMetrics.widths.length, measuredCategories.length);

  const extreme = resolveChartGeometry({
    chartType: 'bar', logicalSize: { width: Number.MAX_VALUE, height: Number.MAX_VALUE }, renderScale: Number.MAX_VALUE,
    categories: Array.from({ length: 10_000 }, (_, index) => `极大类目${index}`),
    totalSeriesCount: Number.MAX_VALUE, barSeriesCount: Number.MAX_VALUE,
  });
  assertFiniteTree(extreme);

  function assertFiniteTree(value) {
    if (typeof value === 'number') assert.equal(Number.isFinite(value), true, `必须是有限数值：${value}`);
    if (Array.isArray(value)) value.forEach(assertFiniteTree);
    if (value && typeof value === 'object') Object.values(value).forEach(assertFiniteTree);
  }
  assertFiniteTree(invalid);
} finally {
  await rm(outdir, { recursive: true, force: true });
}

console.log('chartGeometry tests passed');
