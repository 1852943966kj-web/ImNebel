import assert from 'node:assert/strict';
import { mkdir, readFile, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const outdir = resolve('.tmp-chart-viewport-test');
const outfile = resolve(outdir, 'chartViewport.mjs');
const categoryNavigatorOutfile = resolve(outdir, 'categoryNavigator.mjs');
await rm(outdir, { recursive: true, force: true });
await mkdir(outdir, { recursive: true });
try {
await build({
  entryPoints: [resolve('apps/shared/chartViewport.ts')],
  outfile,
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
});
await build({
  entryPoints: [resolve('apps/shared/categoryNavigator.ts')],
  outfile: categoryNavigatorOutfile,
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
});

const { resolveChartViewport } = await import(`${pathToFileURL(outfile).href}?v=${Date.now()}`);
const {
  buildCategoryNavigator,
  DASHBOARD_CATEGORY_NAVIGATOR_ID,
} = await import(`${pathToFileURL(categoryNavigatorOutfile).href}?v=${Date.now()}`);
const viewportSource = await readFile(resolve('apps/shared/chartViewport.ts'), 'utf8');
assert.doesNotMatch(viewportSource, /rotate\??:/, 'viewport 输入不应继续承载旋转决策');

const verticalNavigatorInput = {
  chartType: 'combo',
  categoryCount: 163,
  plotWidth: 290,
  plotHeight: 156,
  longestCategoryWidth: 48,
  longestValueLabelWidth: 54,
  labelHeight: 10,
  minimumCategorySpan: 64,
};
const verticalNavigator = buildCategoryNavigator(verticalNavigatorInput);
assert.equal(verticalNavigator.enabled, true);
assert.equal(verticalNavigator.orientation, 'horizontal');
assert.equal(verticalNavigator.visibleCount, 4);
assert.equal(verticalNavigator.band, 20);
assert.equal(verticalNavigator.option.id, DASHBOARD_CATEGORY_NAVIGATOR_ID);
assert.equal(verticalNavigator.option.type, 'slider');
assert.equal(verticalNavigator.option.orient, 'horizontal');
assert.equal(verticalNavigator.option.xAxisIndex, 0);
assert.equal('yAxisIndex' in verticalNavigator.option, false);
assert.deepEqual(
  [verticalNavigator.option.startValue, verticalNavigator.option.endValue],
  [0, verticalNavigator.visibleCount - 1],
);
assert.equal(verticalNavigator.option.zoomLock, true);
assert.equal(verticalNavigator.option.filterMode, 'filter');
assert.equal(verticalNavigator.option.showDataShadow, false);
assert.equal(verticalNavigator.option.showDetail, false);
assert.equal(verticalNavigator.option.brushSelect, false);
assert.equal(verticalNavigator.option.realtime, true);
assert.equal(Object.values(verticalNavigator.option).includes(undefined), false);

const horizontalNavigatorInput = {
  chartType: 'horizontalBar',
  categoryCount: 163,
  plotWidth: 300,
  plotHeight: 156,
  longestCategoryWidth: 100,
  longestValueLabelWidth: 54,
  labelHeight: 10,
  minimumCategorySpan: 26,
};
const horizontalNavigator = buildCategoryNavigator(horizontalNavigatorInput);
assert.equal(horizontalNavigator.enabled, true);
assert.equal(horizontalNavigator.orientation, 'vertical');
assert.equal(horizontalNavigator.visibleCount, 5);
assert.equal(horizontalNavigator.band, 18);
assert.equal(horizontalNavigator.option.id, DASHBOARD_CATEGORY_NAVIGATOR_ID);
assert.equal(horizontalNavigator.option.type, 'slider');
assert.equal(horizontalNavigator.option.orient, 'vertical');
assert.equal(horizontalNavigator.option.yAxisIndex, 0);
assert.equal('xAxisIndex' in horizontalNavigator.option, false);
assert.deepEqual(
  [horizontalNavigator.option.startValue, horizontalNavigator.option.endValue],
  [0, horizontalNavigator.visibleCount - 1],
);
assert.equal(horizontalNavigator.option.zoomLock, true);
assert.equal(horizontalNavigator.option.filterMode, 'filter');
assert.equal(horizontalNavigator.option.showDataShadow, false);
assert.equal(horizontalNavigator.option.showDetail, false);
assert.equal(horizontalNavigator.option.brushSelect, false);
assert.equal(horizontalNavigator.option.realtime, true);
assert.equal(Object.values(horizontalNavigator.option).includes(undefined), false);

const smallNavigator = buildCategoryNavigator({
  chartType: 'bar',
  categoryCount: 6,
  plotWidth: 720,
  plotHeight: 360,
  longestCategoryWidth: 32,
  longestValueLabelWidth: 38,
  labelHeight: 10,
  minimumCategorySpan: 32,
});
assert.equal(smallNavigator.enabled, false);

function assertNavigatorDisabled(navigator, categoryCount, description) {
  assert.equal(navigator.enabled, false, `${description} 不得启用导航器`);
  assert.equal(navigator.band, 0, `${description} 不得预留交互带`);
  assert.equal(navigator.visibleCount, categoryCount, `${description} 必须保留完整类目数量`);
  assert.equal('option' in navigator, false, `${description} 不得生成 slider`);
}

for (const categoryCount of [0, 1, 2]) {
  assertNavigatorDisabled(
    buildCategoryNavigator({ ...verticalNavigatorInput, categoryCount }),
    categoryCount,
    `${categoryCount} 个类目`,
  );
}

for (const [field, value] of [
  ['plotWidth', 0],
  ['plotHeight', 0],
  ['plotWidth', Number.NaN],
  ['plotHeight', Number.NaN],
  ['plotWidth', Number.POSITIVE_INFINITY],
  ['plotHeight', Number.POSITIVE_INFINITY],
]) {
  assertNavigatorDisabled(
    buildCategoryNavigator({ ...verticalNavigatorInput, [field]: value }),
    163,
    `无效 ${field}`,
  );
}

for (const [field, value] of [
  ['plotWidth', 0],
  ['plotHeight', 0],
  ['plotWidth', Number.NaN],
  ['plotHeight', Number.NaN],
  ['plotWidth', Number.POSITIVE_INFINITY],
  ['plotHeight', Number.POSITIVE_INFINITY],
]) {
  assertNavigatorDisabled(
    buildCategoryNavigator({ ...horizontalNavigatorInput, [field]: value }),
    163,
    `横条图无效 ${field}`,
  );
}

const oneSlotNavigator = buildCategoryNavigator({ ...verticalNavigatorInput, plotWidth: 143 });
assert.equal(oneSlotNavigator.enabled, true, '不足两个最小槽位时仍必须保留单类目导航');
assert.equal(oneSlotNavigator.visibleCount, 1);
assert.deepEqual([oneSlotNavigator.option.startValue, oneSlotNavigator.option.endValue], [0, 0]);
assertNavigatorDisabled(
  buildCategoryNavigator({ ...verticalNavigatorInput, chartType: 'pie' }),
  163,
  '不支持的图表类型',
);

const policyConstrainedNavigator = buildCategoryNavigator({
  ...verticalNavigatorInput,
  minimumCategorySpan: 200,
});
assert.equal(
  policyConstrainedNavigator.visibleCount,
  1,
  '导航容量必须直接消费自适应策略给出的 minimumCategorySpan',
);

const navigatorSource = await readFile(resolve('apps/shared/categoryNavigator.ts'), 'utf8');
assert.doesNotMatch(
  navigatorSource,
  /option\??:\s*Record<string,\s*unknown>/,
  '导航器 option 必须是可供下游消费的窄类型',
);
assert.doesNotMatch(
  navigatorSource,
  /export type CategoryNavigator\s*=\s*\{[\s\S]*?enabled:\s*boolean;/,
  'CategoryNavigator 必须使用 enabled 判别联合，不能保留 boolean 与可选 option 的弱合同',
);
assert.match(
  navigatorSource,
  /export type CategoryNavigator\s*=\s*\|\s*\{[\s\S]*?enabled:\s*true;[\s\S]*?option:\s*CategoryNavigatorOption;[\s\S]*?\}\s*\|\s*\{[\s\S]*?enabled:\s*false;[\s\S]*?band:\s*0;[\s\S]*?option\?:\s*never;/,
  '启用导航必须提供窄类型 option，禁用导航必须明确 band=0 且不能携带 option',
);

const horizontal = resolveChartViewport({
  chartType: 'horizontalBar',
  logicalSize: { width: 560, height: 760 },
  renderScale: 0.4,
  title: { visible: false, height: 0 },
  legend: { visible: false, position: 'none', height: 0 },
  axes: {
    x: { visible: true, type: 'value', labels: ['0', '706万'], fontSize: 30 },
    yLeft: {
      visible: true,
      type: 'category',
      labels: Array.from({ length: 84 }, (_, index) => `主产品-${index + 1}-水性环保系列`),
      fontSize: 30,
    },
  },
  dataLabels: { visible: true, placement: 'inside', labels: [], fontSize: 30, laneCount: 1 },
});
assert.equal(horizontal.grid.containLabel, false);
assert.equal(horizontal.grid.left < 250, true);
assert.equal(horizontal.axes.yLeft.labelWidth > 0, true);
assert.equal(horizontal.axes.yLeft.labelWidth < horizontal.grid.left, true);
assert.equal(horizontal.plotAreaRatio >= 0.56, true);

const wideHorizontal = resolveChartViewport({
  ...horizontal,
  chartType: 'horizontalBar',
  logicalSize: { width: 1200, height: 720 },
  renderScale: 1,
  title: { visible: false, height: 0 },
  legend: { visible: false, position: 'none', height: 0 },
  axes: {
    x: { visible: true, type: 'value', labels: ['0', '9999万'], fontSize: 12 },
    yLeft: {
      visible: true,
      type: 'category',
      labels: ['这是一个用于验证宽容器绝对上限的超长中文类目标签'.repeat(4)],
      fontSize: 12,
    },
  },
  dataLabels: { visible: true, placement: 'inside', labels: ['9999万'], fontSize: 11, laneCount: 1 },
});
assert.equal(wideHorizontal.grid.left < 250, true, '宽容器长标签也必须遵守绝对左边界上限');
assert.equal(wideHorizontal.plotAreaRatio >= 0.56, true);

const scaledHorizontal = resolveChartViewport({
  chartType: 'horizontalBar',
  logicalSize: { width: 476, height: 340.8 },
  renderScale: 0.49,
  title: { visible: false, height: 0 },
  legend: { visible: false, position: 'none', height: 0 },
  axes: {
    x: { visible: true, type: 'value', labels: ['0', '800'], fontSize: 20 },
    yLeft: {
      visible: true,
      type: 'category',
      labels: ['这是一个必须完整保留的超长主产品名称'.repeat(3)],
      fontSize: 20,
    },
  },
  dataLabels: { visible: true, placement: 'inside', labels: ['706.02万'], fontSize: 20, laneCount: 1 },
});
const scaledVisualWidth = 476 * 0.49;
assert.equal(
  scaledHorizontal.grid.left * 0.49 <= scaledVisualWidth * 0.31 + 0.001,
  true,
  '分数缩放时逻辑像素取整不得让横条图类目带突破 31% 视觉预算',
);

const compactNavigatedHorizontal = resolveChartViewport({
  chartType: 'horizontalBar',
  logicalSize: { width: 480, height: 344 },
  renderScale: 0.485,
  title: { visible: false, height: 0 },
  legend: { visible: false, position: 'none', height: 0 },
  axes: {
    x: { visible: true, type: 'value', labels: ['0', '900万'], fontSize: 12.361 },
    yLeft: {
      visible: true,
      type: 'category',
      labels: Array.from({ length: 84 }, (_, index) => (
        index === 15 ? '大理石漆（液态瓷砖漆）-地坪漆' : `主产品-${index + 1}-水性环保系列`
      )),
      fontSize: 12.361,
    },
  },
  dataLabels: { visible: true, placement: 'inside', labels: ['706.02万'], fontSize: 12.361, laneCount: 1 },
  categoryNavigation: {
    categoryCount: 84,
    longestCategoryWidth: 112,
    longestValueLabelWidth: 48,
    labelHeight: 12.361,
  },
});
assert.equal(compactNavigatedHorizontal.navigator.enabled, true, '密集横条图必须保留纵向滑动轴');
assert.equal(compactNavigatedHorizontal.navigator.visibleCount, 4, '真实业务尺寸应保留四个清晰类目槽位');
assert.equal(
  compactNavigatedHorizontal.plotAreaRatio >= 0.56,
  true,
  `多行类目带与滑动轴并存时绘图区利用率不得低于 56%：${compactNavigatedHorizontal.plotAreaRatio}`,
);

function comboFixture({ width, height, categories, labels } = {}) {
  const count = categories ?? labels?.length ?? 84;
  return {
    chartType: 'combo',
    logicalSize: { width: width ?? 560, height: height ?? 360 },
    renderScale: 1,
    title: { visible: false, height: 0 },
    legend: { visible: true, position: 'bottom', height: 24 },
    axes: {
      x: {
        visible: true,
        type: 'category',
        labels: labels ?? Array.from({ length: count }, (_, index) => `类目-${index + 1}`),
        fontSize: 11,
      },
      yLeft: { visible: true, type: 'value', labels: ['0万', '20万'], fontSize: 10 },
      yRight: { visible: true, type: 'value', labels: ['0%', '500%'], fontSize: 10 },
    },
    dataLabels: {
      visible: true,
      placement: 'above',
      labels: Array.from({ length: count * 3 }, (_, index) => `${index}.00`),
      fontSize: 10,
      laneCount: 4,
    },
  };
}

const combo = resolveChartViewport(comboFixture({ width: 560, height: 360, categories: 84 }));
assert.equal(combo.grid.containLabel, false);
assert.equal(combo.grid.left <= 10, true, '纵向图左侧必须贴近容器边缘');
assert.equal(combo.grid.right <= 10, true, '纵向图右侧必须贴近容器边缘');
assert.equal(combo.axes.yLeft.inside, true);
assert.equal(combo.axes.yRight.inside, true);
assert.equal(combo.axes.x.fontSize >= 6 && combo.axes.x.fontSize <= 11, true);
assert.equal(combo.axes.x.slotWidth > 0, true);
assert.equal(['character-wrap', 'staggered-wrap'].includes(combo.axes.x.wrapMode), true);
assert.equal(combo.axes.x.maxLines >= 1, true);
assert.equal(combo.axes.x.labelBand + 24 <= 360 * 0.22 + 1, true, '横轴文字带与底部图例不能挤占超过约 22% 视觉高度');
assert.equal(combo.plotAreaRatio >= 0.7, true);

const compressedDenseCombo = comboFixture({ width: 598, height: 322, categories: 163 });
compressedDenseCombo.renderScale = 0.485;
const compressedDenseViewport = resolveChartViewport(compressedDenseCombo);
assert.notEqual(compressedDenseViewport.axes.x.wrapMode, 'single-line');
assert.equal(compressedDenseViewport.axes.x.maxLines, 1, '缩放后的密集类目应暴露文字带不足这一约束');
assert.equal(
  compressedDenseViewport.axes.x.inside,
  true,
  '没有外部文字带时，密集类目标签必须进入绘图区，不能以单行越过图表边界',
);
assert.equal(
  compressedDenseViewport.axes.x.labelBand,
  0,
  '进入绘图区的密集类目标签不得继续从图表边界预留空白',
);

const expanded = resolveChartViewport(comboFixture({ width: 1200, height: 520, categories: 21 }));
assert.equal(expanded.axes.x.fontSize > combo.axes.x.fontSize, true, '宽容器必须恢复横轴字号');
assert.equal(expanded.axes.x.wrapMode, 'single-line');
assert.equal(expanded.axes.x.maxLines, 1);

const hiddenXAxis = comboFixture({ width: 560, height: 360, categories: 84 });
hiddenXAxis.axes.x.visible = false;
const hiddenXAxisViewport = resolveChartViewport(hiddenXAxis);
assert.equal(hiddenXAxisViewport.axes.x.labelBand, 0, '关闭横轴标签时不应计算完整文字带');
assert.equal(hiddenXAxisViewport.grid.bottom < combo.grid.bottom, true, '关闭横轴标签时底部 grid 必须收缩');

const comboRoundTrip = resolveChartViewport(comboFixture({ width: 560, height: 360, categories: 84 }));
assert.deepEqual(comboRoundTrip, combo, 'resize 往返后必须恢复相同输出，不能缓存旧尺寸');

const singleCategory = resolveChartViewport(comboFixture({
  width: 560,
  height: 360,
  labels: ['唯一类目'],
}));
assert.equal(singleCategory.axes.x.fontSize, 11);
assert.equal(singleCategory.axes.x.wrapMode, 'single-line');

for (const labels of [
  Array.from({ length: 30 }, (_, index) => `这是较长的中文分类名称${index + 1}`),
  Array.from({ length: 30 }, (_, index) => `Long English category name ${index + 1}`),
]) {
  const denseLongLabels = resolveChartViewport(comboFixture({ width: 420, height: 260, labels }));
  assert.equal(denseLongLabels.axes.x.wrapMode === 'single-line', false, '密集长标签必须启用换行或错层');
  assert.equal(denseLongLabels.axes.x.maxLines >= 2, true);
  assert.equal(denseLongLabels.grid.left <= 10 && denseLongLabels.grid.right <= 10, true);
}

const withoutRightAxis = comboFixture({ width: 560, height: 360, categories: 12 });
delete withoutRightAxis.axes.yRight;
const singleAxis = resolveChartViewport(withoutRightAxis);
assert.equal(singleAxis.axes.yLeft.inside, true);
assert.equal(singleAxis.axes.yRight.inside, false);
assert.equal(singleAxis.axes.yRight.labelWidth, 0);

const verticalWithLabels = resolveChartViewport({
  chartType: 'combo',
  logicalSize: { width: 720, height: 360 },
  renderScale: 1,
  title: { visible: false, height: 0 },
  legend: { visible: true, position: 'bottom', height: 24 },
  axes: {
    x: { visible: true, type: 'category', labels: ['1月', '2月'], fontSize: 10 },
    yLeft: { visible: true, type: 'value', labels: ['0', '500'], fontSize: 10 },
    yRight: { visible: true, type: 'value', labels: ['0%', '100%'], fontSize: 10 },
  },
  dataLabels: {
    visible: true,
    placement: 'above',
    labels: ['120', '150', '82%'],
    fontSize: 12,
    laneCount: 4,
  },
});
assert.equal(verticalWithLabels.grid.top <= 10, true, '数据标签由局部布局处理，不应预留整块顶部空白');
assert.equal(verticalWithLabels.plotAreaRatio >= 0.7, true);

const horizontalInside = resolveChartViewport({
  chartType: 'horizontalBar',
  logicalSize: { width: 560, height: 420 },
  renderScale: 1,
  title: { visible: false, height: 0 },
  legend: { visible: false, position: 'none', height: 0 },
  axes: {
    x: { visible: true, type: 'value', labels: ['0', '200'], fontSize: 10 },
    yLeft: { visible: true, type: 'category', labels: ['1月', '2月'], fontSize: 10 },
  },
  dataLabels: {
    visible: true,
    placement: 'inside',
    labels: ['120', '150'],
    fontSize: 12,
    laneCount: 1,
  },
});
assert.equal(horizontalInside.grid.right <= 24, true, '条内标签不应继续占用右侧外部安全区');
assert.equal(horizontalInside.grid.left <= 560 * 0.32 + 10, true, '横条图左侧类目名称带不得超过视觉宽度 32% 加边缘');
assert.equal(horizontalInside.axes.yLeft.inside, false, '横条图类目轴必须保留独立外部信息带');

const dualAxisRightLabels = resolveChartViewport({
  chartType: 'combo',
  logicalSize: { width: 720, height: 360 },
  renderScale: 1,
  title: { visible: false, height: 0 },
  legend: { visible: true, position: 'bottom', height: 24 },
  axes: {
    x: { visible: true, type: 'category', labels: ['1月', '2月'], fontSize: 10 },
    yLeft: { visible: true, type: 'value', labels: ['0', '500'], fontSize: 10 },
    yRight: { visible: true, type: 'value', labels: ['0%', '100%'], fontSize: 10 },
  },
  dataLabels: {
    visible: true,
    placement: 'right',
    labels: ['这是一个很长的右侧数据标签'],
    fontSize: 12,
    laneCount: 1,
  },
});
assert.equal(dualAxisRightLabels.grid.right <= 10, true, '纵向图右侧数据标签不能把坐标系推离容器边缘');

const tiny = resolveChartViewport({
  chartType: 'bar',
  logicalSize: { width: 180, height: 128 },
  renderScale: 1,
  title: { visible: false, height: 0 },
  legend: { visible: false, position: 'none', height: 0 },
  axes: {
    x: { visible: true, type: 'category', labels: ['分类一', '分类二', '分类三'], fontSize: 9 },
    yLeft: { visible: true, type: 'value', labels: ['0', '100'], fontSize: 9 },
  },
  dataLabels: { visible: false, placement: 'above', labels: [], fontSize: 9, laneCount: 1 },
});
assert.equal(tiny.plotAreaRatio >= 0.3, true);
assert.equal(tiny.grid.left + tiny.grid.right < 180, true);
assert.equal(tiny.grid.top + tiny.grid.bottom < 128, true);

const extremelyTiny = resolveChartViewport(comboFixture({ width: 80, height: 60, categories: 20 }));
assert.equal(Number.isFinite(extremelyTiny.plotAreaRatio), true);
assert.equal(extremelyTiny.grid.left + extremelyTiny.grid.right < 80, true);
assert.equal(extremelyTiny.grid.top + extremelyTiny.grid.bottom < 60, true);
assert.equal(extremelyTiny.axes.x.fontSize >= 6, true);

function assertSafeTinyViewport(viewport, description, logicalSize) {
  for (const inset of ['top', 'right', 'bottom', 'left']) {
    assert.equal(
      Number.isFinite(viewport.grid[inset]) && viewport.grid[inset] >= 0,
      true,
      `${description} 的 grid.${inset} 必须是非负有限值`,
    );
  }
  assert.equal(viewport.grid.left + viewport.grid.right < logicalSize.width, true, `${description} 必须保留正 plot 宽度`);
  assert.equal(viewport.grid.top + viewport.grid.bottom < logicalSize.height, true, `${description} 必须保留正 plot 高度`);
  assert.equal(viewport.plotAreaRatio > 0, true, `${description} 的 plotAreaRatio 必须为正`);
}

for (const [logicalSize, scale, description] of [
  [{ width: 80, height: 60 }, 1, '80x60 最小视觉尺寸'],
  [{ width: 80, height: 60 }, 4, '最高合法缩放'],
  [{ width: 400, height: 300 }, 0.22, '指挥屏最低缩放下的最小视觉尺寸'],
  [{ width: 80, height: 60 }, Number.NaN, 'NaN 缩放'],
  [{ width: 80, height: 60 }, 0, '零缩放'],
  [{ width: 80, height: 60 }, Number.POSITIVE_INFINITY, '无限缩放'],
]) {
  const tinyNavigationFixture = comboFixture({ ...logicalSize, categories: 163 });
  tinyNavigationFixture.renderScale = scale;
  tinyNavigationFixture.categoryNavigation = {
    categoryCount: 163,
    longestCategoryWidth: 48,
    longestValueLabelWidth: 54,
    labelHeight: 10,
  };
  const tinyViewport = resolveChartViewport(tinyNavigationFixture);
  assertSafeTinyViewport(tinyViewport, description, logicalSize);
  assert.equal(tinyViewport.navigator.enabled, true, `${description}的极小图必须保留单类目导航，不能回退全集`);
  assert.equal(tinyViewport.navigator.visibleCount, 1, `${description}的极小图一次只能展示一个完整类目`);
  assert.deepEqual(
    [tinyViewport.navigator.option.startValue, tinyViewport.navigator.option.endValue],
    [0, 0],
    `${description}的单类目导航首窗必须稳定`,
  );
}

const compressedNavigatorFixture = comboFixture({ width: 598, height: 322, categories: 163 });
compressedNavigatorFixture.renderScale = 0.485;
compressedNavigatorFixture.categoryNavigation = {
  categoryCount: 163,
  longestCategoryWidth: 48,
  longestValueLabelWidth: 54,
  labelHeight: 10,
};
const compressedNavigatorViewport = resolveChartViewport(compressedNavigatorFixture);
const compressedNavigatorBaseline = resolveChartViewport({
  ...compressedNavigatorFixture,
  categoryNavigation: undefined,
});
assert.equal(compressedNavigatorViewport.navigator.enabled, true, '163 个类目的纵向图必须启用横向类目导航');
assert.equal(compressedNavigatorViewport.navigator.orientation, 'horizontal');
assert.equal(compressedNavigatorViewport.navigator.visibleCount < 163, true);
const wideInsideAxisFixture = {
  ...compressedNavigatorFixture,
  axes: {
    ...compressedNavigatorFixture.axes,
    yLeft: { visible: true, type: 'value', labels: ['0.00万', '250.00万'], fontSize: 10 },
    yRight: { visible: true, type: 'value', labels: ['0.00%', '1,000.00%'], fontSize: 10 },
  },
};
const wideInsideAxisViewport = resolveChartViewport(wideInsideAxisFixture);
assert.ok(
  wideInsideAxisViewport.navigator.visibleCount < compressedNavigatorViewport.navigator.visibleCount,
  '双内置数值轴文字带必须从类目窗口容量中扣除，避免边界数据标签被挤进轴文字区',
);
const compressedNavigatorExpectedSlotWidth = (
  compressedNavigatorFixture.logicalSize.width
  - compressedNavigatorViewport.grid.left
  - compressedNavigatorViewport.grid.right
) / compressedNavigatorViewport.navigator.visibleCount;
assert.equal(
  Math.abs(compressedNavigatorViewport.axes.x.slotWidth - compressedNavigatorExpectedSlotWidth) < 0.01,
  true,
  '导航启用后横轴槽宽必须按最终 plot 宽度与可见类目数重算',
);
assert.equal(
  compressedNavigatorViewport.axes.x.slotWidth > 20,
  true,
  '导航启用后横轴槽宽不得继续停留在约 3.5px 的全量类目结果',
);
assert.equal(
  compressedNavigatorViewport.grid.bottom > compressedNavigatorBaseline.grid.bottom,
  true,
  '横向类目导航必须从底部 grid 预留独立交互带',
);
assert.equal(
  Math.abs(compressedNavigatorViewport.navigator.band * compressedNavigatorFixture.renderScale - 20) < 0.01,
  true,
  '横向导航带在屏幕上必须保留约 20px 的可拖动空间',
);
assert.equal(
  Math.abs(compressedNavigatorViewport.navigator.option.height * compressedNavigatorFixture.renderScale - 20) < 0.01,
  true,
  '横向导航 option 高度必须恢复为 Task1 的 20px 视觉值',
);
assert.equal(
  Math.abs(compressedNavigatorViewport.navigator.option.left - compressedNavigatorViewport.grid.left) < 0.01,
  true,
  '横向导航 option 左侧必须与最终 plot 左侧对齐',
);
assert.equal(
  Math.abs(compressedNavigatorViewport.navigator.option.right - compressedNavigatorViewport.grid.right) < 0.01,
  true,
  '横向导航 option 右侧必须与最终 plot 右侧对齐',
);
assert.equal(
  compressedNavigatorViewport.navigator.option.bottom
    >= compressedNavigatorFixture.legend.height,
  true,
  '横向导航 option 必须位于 24px 底部图例上方，不能与图例相交',
);
assert.equal(
  compressedNavigatorViewport.navigator.option.bottom
    + compressedNavigatorViewport.navigator.option.height
    <= compressedNavigatorViewport.grid.bottom + 0.01,
  true,
  '横向导航 option 必须完整落在最终底部 grid 带内',
);
assert.equal(
  compressedNavigatorViewport.grid.bottom * compressedNavigatorFixture.renderScale
    >= 3
      + compressedNavigatorViewport.axes.x.labelBand * compressedNavigatorFixture.renderScale
      + compressedNavigatorFixture.legend.height * compressedNavigatorFixture.renderScale
      + 20
      - 0.01,
  true,
  '最终底部 grid 必须容纳紧凑安全间隔、横轴标签、底部图例和固定导航带四层空间',
);
assert.equal(
  Math.abs(
    compressedNavigatorViewport.navigator.option.bottom * compressedNavigatorFixture.renderScale
      - (compressedNavigatorFixture.legend.height * compressedNavigatorFixture.renderScale + 3),
  ) < 0.01,
  true,
  '紧凑横向导航器必须与底部图例保留 3px 安全间隔，不能继续浪费 6px',
);

const compactPortalComboFixture = comboFixture({ width: 758, height: 319, categories: 25 });
compactPortalComboFixture.renderScale = 0.4574;
compactPortalComboFixture.legend.height = Math.ceil(20 / compactPortalComboFixture.renderScale);
compactPortalComboFixture.categoryNavigation = {
  categoryCount: 25,
  longestCategoryWidth: 48,
  longestValueLabelWidth: 54,
  labelHeight: 13.117,
};
const compactPortalComboViewport = resolveChartViewport(compactPortalComboFixture);
assert.equal(compactPortalComboViewport.navigator.enabled, true, '门户紧凑组合图必须保留横向滑动轴');
assert.equal(
  compactPortalComboViewport.plotAreaRatio >= 0.56,
  true,
  `门户紧凑组合图的绘图区利用率不得低于 56%：${compactPortalComboViewport.plotAreaRatio}`,
);

const narrowDensePortalComboFixture = comboFixture({ width: 598, height: 319, categories: 163 });
narrowDensePortalComboFixture.renderScale = 0.4574;
narrowDensePortalComboFixture.legend.height = Math.ceil(20 / narrowDensePortalComboFixture.renderScale);
narrowDensePortalComboFixture.categoryNavigation = {
  categoryCount: 163,
  longestCategoryWidth: 112,
  longestValueLabelWidth: 54,
  labelHeight: 13.117,
};
const narrowDensePortalComboViewport = resolveChartViewport(narrowDensePortalComboFixture);
assert.equal(narrowDensePortalComboViewport.navigator.enabled, true, '163 类目窄组合图必须保留横向滑动轴');
assert.equal(
  narrowDensePortalComboViewport.plotAreaRatio >= 0.56,
  true,
  `163 类目窄组合图的绘图区利用率不得低于 56%：${narrowDensePortalComboViewport.plotAreaRatio}`,
);

const expandedPortalComboFixture = comboFixture({ width: 758, height: 342, categories: 25 });
expandedPortalComboFixture.renderScale = 0.7537;
expandedPortalComboFixture.legend.height = Math.ceil(24 / expandedPortalComboFixture.renderScale);
expandedPortalComboFixture.axes.x.fontSize = 10;
expandedPortalComboFixture.categoryNavigation = {
  categoryCount: 25,
  longestCategoryWidth: 48,
  longestValueLabelWidth: 54,
  labelHeight: 10,
};
const expandedPortalComboViewport = resolveChartViewport(expandedPortalComboFixture);
assert.equal(expandedPortalComboViewport.navigator.enabled, true, '门户放大组合图必须保留横向滑动轴');
assert.equal(
  Math.abs(
    expandedPortalComboViewport.navigator.option.bottom * expandedPortalComboFixture.renderScale
      - (expandedPortalComboFixture.legend.height * expandedPortalComboFixture.renderScale + 4),
  ) < 0.01,
  true,
  '非紧凑横向导航器必须与底部图例保留 4px 安全间隔，不能继续浪费 8px',
);
assert.equal(
  expandedPortalComboViewport.plotAreaRatio >= 0.7,
  true,
  `门户放大组合图的绘图区利用率不得低于 70%：${expandedPortalComboViewport.plotAreaRatio}`,
);

const expandedDensePortalComboFixture = comboFixture({ width: 598, height: 342, categories: 163 });
expandedDensePortalComboFixture.renderScale = 0.7537;
expandedDensePortalComboFixture.legend.height = Math.ceil(24 / expandedDensePortalComboFixture.renderScale);
expandedDensePortalComboFixture.axes.x.fontSize = 10;
expandedDensePortalComboFixture.categoryNavigation = {
  categoryCount: 163,
  longestCategoryWidth: 112,
  longestValueLabelWidth: 54,
  labelHeight: 10,
};
const expandedDensePortalComboViewport = resolveChartViewport(expandedDensePortalComboFixture);
assert.equal(expandedDensePortalComboViewport.navigator.enabled, true, '门户放大 163 类目图必须保留横向滑动轴');
assert.equal(
  expandedDensePortalComboViewport.plotAreaRatio >= 0.7,
  true,
  `门户放大 163 类目图的绘图区利用率不得低于 70%：${expandedDensePortalComboViewport.plotAreaRatio}`,
);

const horizontalNavigatorFixture = {
  chartType: 'horizontalBar',
  logicalSize: { width: 598, height: 322 },
  renderScale: 0.485,
  title: { visible: false, height: 0 },
  legend: { visible: false, position: 'none', height: 0 },
  axes: {
    x: { visible: true, type: 'value', labels: ['0', '706万'], fontSize: 10 },
    yLeft: {
      visible: true,
      type: 'category',
      labels: Array.from({ length: 163 }, (_, index) => `主产品-${index + 1}`),
      fontSize: 10,
    },
  },
  dataLabels: { visible: true, placement: 'right', labels: [], fontSize: 10, laneCount: 1 },
  categoryNavigation: {
    categoryCount: 163,
    longestCategoryWidth: 48,
    longestValueLabelWidth: 54,
    labelHeight: 10,
  },
};
const horizontalNavigatorViewport = resolveChartViewport(horizontalNavigatorFixture);
const horizontalNavigatorBaseline = resolveChartViewport({
  ...horizontalNavigatorFixture,
  categoryNavigation: undefined,
});
assert.equal(horizontalNavigatorViewport.navigator.enabled, true, '163 个类目的横条图必须启用纵向类目导航');
assert.equal(horizontalNavigatorViewport.navigator.orientation, 'vertical');
const horizontalNavigatorExpectedSlotWidth = (
  horizontalNavigatorFixture.logicalSize.width
  - horizontalNavigatorViewport.grid.left
  - horizontalNavigatorViewport.grid.right
) / horizontalNavigatorFixture.axes.x.labels.length;
assert.equal(
  Math.abs(horizontalNavigatorViewport.axes.x.slotWidth - horizontalNavigatorExpectedSlotWidth) < 0.01,
  true,
  '横条图 value 轴指标必须基于扣除纵向导航后的最终 plot 宽度重算',
);
assert.equal(
  horizontalNavigatorViewport.grid.right > horizontalNavigatorBaseline.grid.right,
  true,
  '纵向类目导航必须从右侧 grid 预留独立交互带',
);
assert.equal(
  Math.abs(horizontalNavigatorViewport.navigator.band * horizontalNavigatorFixture.renderScale - 18) < 0.01,
  true,
  '纵向导航带在屏幕上必须保留约 18px 的可拖动空间',
);
assert.equal(
  Math.abs(horizontalNavigatorViewport.navigator.option.width * horizontalNavigatorFixture.renderScale - 18) < 0.01,
  true,
  '纵向导航 option 宽度必须恢复为 Task1 的 18px 视觉值',
);
assert.equal(
  Math.abs(
    horizontalNavigatorViewport.navigator.option.right
      + horizontalNavigatorViewport.navigator.option.width
      - horizontalNavigatorViewport.grid.right,
  ) < 0.01,
  true,
  '纵向导航 option 必须完整落在最终右侧导航带内',
);
assert.equal(
  Math.abs(horizontalNavigatorViewport.navigator.option.top - horizontalNavigatorViewport.grid.top) < 0.01,
  true,
  '纵向导航 option 顶部必须与最终 plot 顶部对齐',
);
assert.equal(
  Math.abs(horizontalNavigatorViewport.navigator.option.bottom - horizontalNavigatorViewport.grid.bottom) < 0.01,
  true,
  '纵向导航 option 底部必须与最终 plot 底部对齐',
);

const roomyBarFixture = comboFixture({ width: 720, height: 360, categories: 6 });
roomyBarFixture.chartType = 'bar';
roomyBarFixture.categoryNavigation = {
  categoryCount: 6,
  longestCategoryWidth: 32,
  longestValueLabelWidth: 38,
  labelHeight: 10,
};
const roomyBarViewport = resolveChartViewport(roomyBarFixture);
const roomyBarBaseline = resolveChartViewport({ ...roomyBarFixture, categoryNavigation: undefined });
assert.equal(roomyBarViewport.navigator.enabled, false, '宽松的少类目柱状图不得显示类目导航');
assert.deepEqual(
  roomyBarViewport,
  roomyBarBaseline,
  '禁用导航时不得改变既有 viewport 的任何输出',
);

const invalidNavigatorViewport = resolveChartViewport({
  ...roomyBarFixture,
  categoryNavigation: { ...roomyBarFixture.categoryNavigation, categoryCount: Number.NaN },
});
assert.equal(invalidNavigatorViewport.navigator.enabled, false, '无效类目数不得启用导航');
assert.equal(invalidNavigatorViewport.navigator.visibleCount, 0, '无效类目数必须归一化为空集合');

const resizedNavigatorFixture = {
  ...compressedNavigatorFixture,
  logicalSize: { width: 1100, height: 520 },
};
const resizedNavigatorViewport = resolveChartViewport(resizedNavigatorFixture);
const navigatorRoundTrip = resolveChartViewport(compressedNavigatorFixture);
assert.deepEqual(
  navigatorRoundTrip,
  compressedNavigatorViewport,
  'A→B→A resize 往返后，两个 A 的完整 viewport 必须确定',
);
assert.equal(
  resizedNavigatorViewport.navigator.visibleCount !== compressedNavigatorViewport.navigator.visibleCount
    || JSON.stringify(resizedNavigatorViewport.grid) !== JSON.stringify(compressedNavigatorViewport.grid),
  true,
  '更宽更高的 B 尺寸必须改变可见类目容量或 grid',
);

console.log('chart viewport tests passed');
} finally {
  await rm(outdir, { recursive: true, force: true });
}
