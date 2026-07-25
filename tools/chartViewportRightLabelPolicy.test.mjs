import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdir, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { measureText as measureZrenderText } from 'zrender/lib/contain/text.js';

const outdir = resolve('.tmp-chart-viewport-right-label-policy-test');
const outfile = resolve(outdir, 'chartGeometry.mjs');
await rm(outdir, { recursive: true, force: true });
await mkdir(outdir, { recursive: true });
await build({
  entryPoints: [resolve('apps/shared/chartGeometry.ts')],
  outfile,
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
});

const { resolveChartGeometry } = await import(`${pathToFileURL(outfile).href}?v=${Date.now()}`);

function rightLabelViewport({
  width,
  height,
  categoryCount,
  laneCount,
  labels,
  axesVisible = true,
  textBorderWidth = 2,
  renderScale = 1,
  measureText,
  categories = Array.from({ length: categoryCount }, (_, index) => `类目-${index + 1}`),
}) {
  return resolveChartGeometry({
    chartType: 'horizontalBar',
    logicalSize: { width, height },
    renderScale,
    categories,
    totalSeriesCount: laneCount,
    barSeriesCount: laneCount,
    legendRequested: false,
    axisFontSize: 9,
    dataLabelFontSize: 9,
    ...(measureText ? { measureText } : {}),
    viewportInput: {
      title: { visible: false, height: 0 },
      legend: { visible: false, position: 'none', height: 0 },
      axes: {
        x: { visible: axesVisible, type: 'value', labels: ['0', '100,000,000'], fontSize: 9 },
        yLeft: { visible: axesVisible, type: 'category', labels: categories, fontSize: 9 },
      },
      dataLabels: {
        visible: true,
        placement: 'right',
        labels,
        fontSize: 9,
        minimumFontSize: 6,
        textBorderWidth,
        laneCount,
        distance: 4,
      },
      categoryNavigation: {
        categoryCount,
        longestCategoryWidth: 70,
        longestValueLabelWidth: 90,
        labelHeight: 9,
        seriesCount: laneCount,
      },
    },
  }).viewport;
}

const longLabels = Array.from({ length: 21 * 6 }, (_, index) => `${99_999_999 - index}.00万元`);

test('right-label solver keeps six-series micro values visible and reserves accessible micro for truly infeasible input', () => {
  const sixSeriesMicro = rightLabelViewport({
    width: 100,
    height: 100,
    categoryCount: 21,
    laneCount: 6,
    labels: longLabels,
    axesVisible: false,
    textBorderWidth: 0,
  });
  const physicallyInfeasible = rightLabelViewport({
    width: 80,
    height: 60,
    categoryCount: 21,
    laneCount: 100,
    labels: Array.from({ length: 21 * 100 }, (_, index) => `${99_999_999 - index}.00万元`),
    axesVisible: false,
    textBorderWidth: 0,
  });
  const fiveSeriesFeasible = rightLabelViewport({
    width: 400,
    height: 100,
    categoryCount: 21,
    laneCount: 5,
    labels: longLabels.slice(0, 21 * 5),
  });
  const restoredSixSeries = rightLabelViewport({
    width: 400,
    height: 240,
    categoryCount: 21,
    laneCount: 6,
    labels: longLabels,
  });
  const scaledBelowPriorityBoundary = rightLabelViewport({
    width: 207,
    height: 207,
    renderScale: 0.485,
    categoryCount: 21,
    laneCount: 6,
    labels: longLabels,
    textBorderWidth: 0,
  });
  const scaledAbovePriorityBoundary = rightLabelViewport({
    width: 208,
    height: 208,
    renderScale: 0.485,
    categoryCount: 21,
    laneCount: 6,
    labels: longLabels,
    textBorderWidth: 0,
  });

  assert.equal(sixSeriesMicro.prioritizeCoreLabels, true);
  assert.equal(sixSeriesMicro.dataLabels.layoutFeasible, true);
  assert.equal(sixSeriesMicro.dataLabels.visibilityMode, 'visible');
  assert.equal(
    sixSeriesMicro.dataLabels.fontSize >= 11,
    true,
    JSON.stringify(sixSeriesMicro.dataLabels),
  );
  assert.equal(sixSeriesMicro.dataLabels.laneOffsets.length, 6);
  assert.equal(sixSeriesMicro.dataLabels.laneColumnOffsets.length, 6);
  assert.equal(physicallyInfeasible.dataLabels.layoutFeasible, false);
  assert.equal(physicallyInfeasible.dataLabels.visibilityMode, 'accessibleMicro');
  assert.equal(physicallyInfeasible.prioritizeCoreLabels, false);
  assert.deepEqual(physicallyInfeasible.dataLabels.laneOffsets, [], '不可行状态不得返回已知越界 lane');
  assert.deepEqual(physicallyInfeasible.dataLabels.laneColumnOffsets, [], '不可行状态不得返回伪造列坐标');
  assert.equal(fiveSeriesFeasible.dataLabels.layoutFeasible, true);
  assert.equal(fiveSeriesFeasible.dataLabels.visibilityMode, 'visible');
  assert.equal(fiveSeriesFeasible.dataLabels.laneOffsets.length, 5);
  assert.equal(restoredSixSeries.dataLabels.layoutFeasible, true);
  assert.equal(restoredSixSeries.dataLabels.visibilityMode, 'visible');
  assert.equal(restoredSixSeries.dataLabels.laneOffsets.length, 6);
  assert.equal(restoredSixSeries.prioritizeCoreLabels, false);
  assert.equal(scaledBelowPriorityBoundary.prioritizeCoreLabels, true);
  assert.equal(scaledBelowPriorityBoundary.dataLabels.layoutFeasible, true);
  assert.equal(
    scaledAbovePriorityBoundary.prioritizeCoreLabels,
    true,
    '越过微型阈值后，装饰布局仍不可行时必须继续优先核心值',
  );
  assert.equal(scaledAbovePriorityBoundary.dataLabels.layoutFeasible, true);
});

test('dense right-label search uses bounded monotonic evaluations and one character-measurement prepass', () => {
  const labels = Array.from({ length: 163 * 3 }, (_, index) => `${99_999_999 - index}.00万元`);
  const categories = Array.from({ length: 163 }, (_, index) => `业务类目-${index + 1}`);
  const viewport = rightLabelViewport({
    width: 400,
    height: 240,
    categoryCount: 163,
    laneCount: 3,
    labels,
    categories,
  });
  const search = viewport.dataLabels.layoutSearch;
  const uniqueDataCharacterCount = [...new Set(labels)]
    .reduce((sum, label) => sum + [...label].length, 0);
  const uniqueCategoryCharacterCount = [...new Set(categories)]
    .reduce((sum, label) => sum + [...label].length, 0);
  const maximumLabelLength = Math.max(
    ...labels.map((label) => [...label].length),
    ...categories.map((label) => [...label].length),
  );
  const binarySearchDepth = Math.ceil(Math.log2(maximumLabelLength + 1));
  const uniqueLabelCount = new Set(labels).size + new Set(categories).size;

  assert.ok(search, 'right-label solver 必须返回可审计的有界搜索 operation count');
  assert.equal(search.strategy, 'boundedMonotonic');
  assert.equal(search.insetEvaluations <= search.fontCandidates * 24, true, JSON.stringify(search));
  assert.equal(
    search.characterMeasurements <= uniqueCategoryCharacterCount + uniqueDataCharacterCount * search.fontCandidates,
    true,
    `每个字体的逐字符测量只能发生一次预计算: ${JSON.stringify(search)}`,
  );
  assert.equal(
    search.wrappedLabelEvaluations <= search.insetEvaluations * uniqueLabelCount,
    true,
    `每个候选宽度只能查询一次预计算文本索引: ${JSON.stringify(search)}`,
  );
  assert.equal(
    search.lineBreakSearches
      <= search.wrappedLabelEvaluations * maximumLabelLength * binarySearchDepth,
    true,
    `断行必须使用有界二分而非逐字符顺序扫描: ${JSON.stringify(search)}`,
  );
});

test('right-label measurement treats newline as a forced line and a ZWJ family as one grapheme', () => {
  const family = '👨‍👩‍👧‍👦';
  const measuredTexts = [];
  const measureText = (text, fontSize, fontFamily) => {
    measuredTexts.push(String(text));
    return measureZrenderText(String(text), `${fontSize}px ${fontFamily}`).width;
  };
  const viewport = rightLabelViewport({
    width: 140,
    height: 60,
    categoryCount: 21,
    laneCount: 6,
    labels: Array.from({ length: 21 * 6 }, (_, index) => (
      index % 2 === 0 ? `1${family}` : '1X\nY'
    )),
    axesVisible: false,
    textBorderWidth: 0,
    measureText,
  });

  assert.equal(viewport.dataLabels.layoutFeasible, true, '140x60 六系列短 grapheme 标签物理可行');
  assert.equal(viewport.dataLabels.visibilityMode, 'visible');
  assert.equal(measuredTexts.includes(family), true, 'ZWJ family 必须作为完整 grapheme 交给 zrender');
  assert.deepEqual(
    measuredTexts.filter((text) => ['👨', '👩', '👧', '👦', '\u200d', '\n'].includes(text)),
    [],
    '测量模型不得拆散 ZWJ grapheme，也不得把 newline 当可测字符',
  );
});

test('right-label metrics retain bounded per-series envelopes and reuse measurements', () => {
  let measurementCalls = 0;
  const measureText = (text, fontSize) => {
    measurementCalls += 1;
    return [...String(text)].length * fontSize;
  };
  const buildAuditedViewport = (categoryCount, laneCount) => rightLabelViewport({
    width: 400,
    height: 240,
    categoryCount,
    laneCount,
    categories: Array.from({ length: categoryCount }, (_, index) => `类目-${index + 1}`),
    labels: Array.from({ length: categoryCount * laneCount }, (_, index) => (
      `系列-${Math.floor(index / categoryCount) + 1}-99,999.00万元`
    )),
    measureText,
  });

  const common = buildAuditedViewport(163, 10);
  const firstCommonCalls = measurementCalls;
  measurementCalls = 0;
  buildAuditedViewport(163, 10);
  const repeatedCommonCalls = measurementCalls;
  measurementCalls = 0;
  const largeThree = buildAuditedViewport(10_000, 3);
  const largeThreeCalls = measurementCalls;
  measurementCalls = 0;
  const largeTen = buildAuditedViewport(10_000, 10);
  const largeTenCalls = measurementCalls;
  const performanceEvidence = {
    firstCommonCalls,
    repeatedCommonCalls,
    largeThreeCalls,
    largeTenCalls,
    retainedMeasurementSamples: {
      common: common.dataLabels.layoutSearch.retainedMeasurementSamples,
      largeThree: largeThree.dataLabels.layoutSearch.retainedMeasurementSamples,
      largeTen: largeTen.dataLabels.layoutSearch.retainedMeasurementSamples,
    },
  };
  console.log(`right-label metrics evidence ${JSON.stringify(performanceEvidence)}`);

  assert.equal(
    repeatedCommonCalls <= Math.max(8, firstCommonCalls * 0.1),
    true,
    JSON.stringify({ firstCommonCalls, repeatedCommonCalls }),
  );
  assert.equal(largeThreeCalls < 30_000, true, JSON.stringify({ largeThreeCalls }));
  assert.equal(largeTenCalls < 30_000, true, JSON.stringify({ largeTenCalls }));
  for (const [name, viewport, maximumSamples] of [
    ['163x10', common, 11],
    ['10k x3', largeThree, 4],
    ['10k x10', largeTen, 11],
  ]) {
    assert.equal(
      viewport.dataLabels.layoutSearch.retainedMeasurementSamples <= maximumSamples,
      true,
      `${name} 不得常驻 series×category grapheme 矩阵: ${JSON.stringify(viewport.dataLabels.layoutSearch)}`,
    );
  }
});

test.after(async () => {
  await rm(outdir, { recursive: true, force: true });
});
