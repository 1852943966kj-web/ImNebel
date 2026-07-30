import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validateChartSurfaceMatrix } from './chartGeometrySurfaceMatrix.mjs';

const roles = ['dashboard-editor', 'analysis-editor', 'portal-dashboard'];
const counts = [21, 25, 84, 163];

function record(surfaceRole, categoryCount, overrides = {}) {
  return {
    surface: `density-${surfaceRole}-${categoryCount}`,
    surfaceRole,
    densityCategoryCount: categoryCount,
    chartType: 'bar',
    signature: `signature-${categoryCount}`,
    logicalWidth: 720,
    logicalHeight: 360,
    sourceRowCount: categoryCount,
    sourceCategoryCount: categoryCount,
    axisCategoryCount: categoryCount,
    categories: Array.from({ length: categoryCount }, (_, index) => `类目${index + 1}`),
    seriesNames: ['收入', '成本'],
    seriesTypes: ['bar', 'bar'],
    seriesLengths: [categoryCount, categoryCount],
    categoryWindow: categoryCount > 25
      ? { present: true, startValue: 0, endValue: 24, orient: 'horizontal', handleSize: 12 }
      : null,
    labelLayoutSignature: `label-layout-${categoryCount}`,
    labelLayoutApplicable: true,
    labelLayoutComplete: true,
    labelCount: Math.min(categoryCount, 25) * 2,
    overlapCount: 0,
    guideCount: 0,
    guideByLabelId: {},
    maximumVisibleCount: Math.min(categoryCount, 25),
    windowMaximal: true,
    nextLargerWindowComplete: categoryCount > 25 ? false : null,
    axisLabelRotation: categoryCount > 21 ? 45 : 0,
    barGap: '10%',
    barCategoryGap: '18%',
    ...overrides,
  };
}

const identical = roles.flatMap((role) => counts.map((count) => record(role, count)));
assert.deepEqual(validateChartSurfaceMatrix(identical), []);

const changed = identical.map((item) => (
  item.surfaceRole === 'portal-dashboard' && item.densityCategoryCount === 84
    ? record(item.surfaceRole, item.densityCategoryCount, {
        categoryWindow: { ...item.categoryWindow, endValue: 12 },
      })
    : item
));
assert.ok(validateChartSurfaceMatrix(changed).some((message) => message.includes('categoryWindow')));

const changedLabelLayout = identical.map((item) => (
  item.surfaceRole === 'portal-dashboard' && item.densityCategoryCount === 84
    ? record(item.surfaceRole, item.densityCategoryCount, {
        labelLayoutSignature: 'portal-private-label-layout',
        guideByLabelId: { 's0:d0': true },
      })
    : item
));
const changedLabelLayoutErrors = validateChartSurfaceMatrix(changedLabelLayout);
assert.ok(changedLabelLayoutErrors.some((message) => message.includes('labelLayoutSignature')));
assert.ok(changedLabelLayoutErrors.some((message) => message.includes('guideByLabelId')));

const validDifferentLogicalSize = identical.map((item) => (
  item.surfaceRole === 'analysis-editor'
    ? record(item.surfaceRole, item.densityCategoryCount, {
        signature: `analysis-geometry-${item.densityCategoryCount}`,
        logicalWidth: 960,
        logicalHeight: 420,
        categoryWindow: item.densityCategoryCount > 25
          ? { present: true, startValue: 0, endValue: 31, orient: 'horizontal', handleSize: 12 }
          : null,
        labelLayoutSignature: `analysis-layout-${item.densityCategoryCount}`,
        labelCount: Math.min(item.densityCategoryCount, 32) * 2,
        maximumVisibleCount: Math.min(item.densityCategoryCount, 32),
        nextLargerWindowComplete: item.densityCategoryCount > 32 ? false : null,
        axisLabelRotation: 0,
      })
    : item
));
assert.deepEqual(
  validateChartSurfaceMatrix(validDifferentLogicalSize),
  [],
  '不同逻辑容器允许产生不同窗口和布局签名，只要各自完整、无重叠且窗口最大',
);

const incompleteLayout = identical.map((item) => (
  item.surfaceRole === 'portal-dashboard' && item.densityCategoryCount === 84
    ? record(item.surfaceRole, item.densityCategoryCount, { labelLayoutComplete: false })
    : item
));
assert.ok(
  validateChartSurfaceMatrix(incompleteLayout).some((message) => message.includes('labelLayoutComplete')),
  '任一端共享标签求解不完整时必须失败',
);

const overlappingLayout = identical.map((item) => (
  item.surfaceRole === 'portal-dashboard' && item.densityCategoryCount === 84
    ? record(item.surfaceRole, item.densityCategoryCount, { overlapCount: 1 })
    : item
));
assert.ok(
  validateChartSurfaceMatrix(overlappingLayout).some((message) => message.includes('overlapCount')),
  '任一端仍有标签重叠时必须失败',
);

const nonMaximalWindow = identical.map((item) => (
  item.surfaceRole === 'portal-dashboard' && item.densityCategoryCount === 84
    ? record(item.surfaceRole, item.densityCategoryCount, { windowMaximal: false })
    : item
));
assert.ok(
  validateChartSurfaceMatrix(nonMaximalWindow).some((message) => message.includes('windowMaximal')),
  '共享规划器未确认当前窗口最大时必须失败',
);

const collisionCanGrowButViewportIsMaximal = identical.map((item) => (
  item.densityCategoryCount === 163
    ? record(item.surfaceRole, item.densityCategoryCount, {
        nextLargerWindowComplete: true,
        windowMaximal: true,
      })
    : item
));
assert.deepEqual(
  validateChartSurfaceMatrix(collisionCanGrowButViewportIsMaximal),
  [],
  '碰撞求解器还能多放一个，不代表已受类目轴容量约束的当前窗口不最大',
);

const horizontalBarWithoutVerticalLayout = identical.map((item) => (
  item.densityCategoryCount === 84
    ? record(item.surfaceRole, item.densityCategoryCount, {
        chartType: 'horizontalBar',
        labelLayoutApplicable: false,
        labelLayoutSignature: undefined,
        labelLayoutComplete: undefined,
        labelCount: undefined,
        overlapCount: undefined,
        guideCount: undefined,
        guideByLabelId: undefined,
        maximumVisibleCount: undefined,
        windowMaximal: undefined,
        nextLargerWindowComplete: undefined,
      })
    : item
));
assert.deepEqual(
  validateChartSurfaceMatrix(horizontalBarWithoutVerticalLayout),
  [],
  '水平条形图使用独立的共享 DOM 标签层，不得强制伪造纵向碰撞求解证据',
);

const missing = identical.filter((item) => !(
  item.surfaceRole === 'analysis-editor' && item.densityCategoryCount === 25
));
assert.ok(validateChartSurfaceMatrix(missing).some((message) => (
  message.includes('analysis-editor') && message.includes('25')
)));

const jointlyTruncated = identical.map((item) => ({
  ...item,
  sourceRowCount: 1,
  sourceCategoryCount: 1,
  axisCategoryCount: 1,
  categories: item.categories.slice(0, 1),
  seriesLengths: [1, 1],
}));
const truncationErrors = validateChartSurfaceMatrix(jointlyTruncated);
assert.ok(truncationErrors.some((message) => message.includes('sourceRowCount')));
assert.ok(truncationErrors.some((message) => message.includes('categories.length')));
assert.ok(truncationErrors.some((message) => message.includes('seriesLengths')));

const missingFields = identical.map((item) => ({
  surface: item.surface,
  surfaceRole: item.surfaceRole,
  densityCategoryCount: item.densityCategoryCount,
}));
const missingFieldErrors = validateChartSurfaceMatrix(missingFields);
assert.ok(missingFieldErrors.some((message) => message.includes('signature')));
assert.ok(missingFieldErrors.some((message) => message.includes('categories')));
assert.ok(missingFieldErrors.some((message) => message.includes('categoryWindow')));

const qaSource = readFileSync('tools/chartGeometryRealPageQa.mjs', 'utf8');
assert.match(qaSource, /validateChartSurfaceMatrix/);
assert.match(qaSource, /densityCategoryCounts/);
assert.match(qaSource, /densitySurfaceRoles/);
assert.match(qaSource, /densityCategoryCount/);
assert.match(qaSource, /surfaceRole/);

console.log('chartGeometrySurfaceMatrix tests passed');
