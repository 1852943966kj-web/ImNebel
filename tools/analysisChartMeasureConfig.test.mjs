import assert from 'node:assert/strict';
import { mkdir, rm } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const outdir = new URL('../.tmp-analysis-chart-measure-config-test/', import.meta.url);
await rm(outdir, { recursive: true, force: true });
await mkdir(outdir, { recursive: true });

const outfile = new URL('chartMeasureConfig.mjs', outdir);
await build({
  entryPoints: ['apps/admin/src/views/analysis/chartMeasureConfig.ts'],
  outfile: fileURLToPath(outfile),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
});

const {
  buildRatioFormulaPreview,
  getRatioMeasureWarning,
  getMeasureConfigSummary,
  normalizeAnalysisMetricItems,
  appendAnalysisMetricItem,
  moveAnalysisMetricItem,
  removeAnalysisMetricItem,
} = await import(pathToFileURL(fileURLToPath(outfile)).href);

const displayName = (field) => ({
  sales_actual: '店铺销售完成',
  sales_target: '店铺销售目标',
  cost_target: '店铺费用目标',
  completion_rate: '店铺销售完成率',
}[field] || field);

const validRatio = {
  field: 'completion_rate',
  displayName: '店铺销售完成率',
  metricKind: 'ratio',
  aggregation: 'RATIO',
  numeratorField: 'sales_actual',
  denominatorField: 'sales_target',
  numeratorAggregation: 'SUM',
  denominatorAggregation: 'SUM',
  ratioMultiplier: 100,
  unit: '%',
  decimalPlaces: 1,
};

assert.equal(
  buildRatioFormulaPreview(validRatio, displayName),
  'SUM(店铺销售完成) / SUM(店铺销售目标) * 100'
);
assert.equal(getRatioMeasureWarning(validRatio, displayName), '');
assert.equal(getMeasureConfigSummary(validRatio, displayName), '聚合后相除 · SUM(店铺销售完成) / SUM(店铺销售目标) * 100 · 1位小数 · %');

assert.equal(
  getRatioMeasureWarning({ ...validRatio, denominatorField: '' }, displayName),
  '比例指标需要选择分子字段和分母字段。'
);
assert.equal(
  getRatioMeasureWarning({ ...validRatio, denominatorField: 'cost_target' }, displayName),
  '当前指标像是销售比例，但分母选择了费用字段，请确认是否应选择销售目标。'
);
assert.equal(
  getMeasureConfigSummary({ field: 'sales_actual', aggregation: 'SUM', unit: '万', decimalPlaces: 2 }, displayName),
  '求和 · 2位小数 · 万'
);

const normalizedMetricItems = normalizeAnalysisMetricItems({
  metricItems: [{
    id: 'profit',
    field: 'profit',
    displayName: '利润额',
    aggregation: 'AVG',
    unit: 'wan',
    unitSuffix: '万元',
    decimalPlaces: 1,
    color: '#c0392b',
    conditionalRules: [{ id: 'positive', operator: 'gt', value: 100, textColor: '#d4380d', icon: 'arrow-up', bold: true }],
  }],
});
assert.deepEqual(normalizedMetricItems, [{
  id: 'profit',
  field: 'profit',
  displayName: '利润额',
  aggregation: 'AVG',
  unit: 'wan',
  unitSuffix: '万元',
  decimalPlaces: 1,
  color: '#c0392b',
  conditionalRules: [{ id: 'positive', operator: 'gt', value: 100, textColor: '#d4380d', icon: 'arrow-up', bold: true }],
}]);

const legacyMetricItems = normalizeAnalysisMetricItems({ roles: { currentValue: { field: 'sales', aggregation: 'SUM' } } });
assert.equal(legacyMetricItems[0].field, 'sales');
assert.equal(appendAnalysisMetricItem(Array.from({ length: 8 }, (_, index) => ({ field: `m${index}`, aggregation: 'SUM' })), 'overflow').length, 8);
assert.deepEqual(moveAnalysisMetricItem([{ field: 'a' }, { field: 'b' }, { field: 'c' }], 2, -1).map((item) => item.field), ['a', 'c', 'b']);
assert.deepEqual(removeAnalysisMetricItem([{ field: 'a' }, { field: 'b' }], 0).map((item) => item.field), ['b']);

console.log('analysis chart measure config tests passed');
