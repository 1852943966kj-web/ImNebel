import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const source = await readFile('apps/admin/src/views/analysis/AnalysisTableEditorView.vue', 'utf8');
const sharedSource = await readFile('apps/shared/metricCard.ts', 'utf8');

assert.match(source, /v-for="\(metric, metricIndex\) in stepConfig\.chart\.metricItems"/);
assert.match(source, /addMetricCardItem/);
assert.match(source, /removeMetricCardItem/);
assert.match(source, /moveMetricCardItem/);
assert.match(source, /metricCardLayout/);
assert.match(source, /METRIC_CARD_LAYOUT_OPTIONS/);
assert.match(source, /v-for="option in METRIC_CARD_LAYOUT_OPTIONS"/);
for (const layout of ['default-flow', 'hero-support-1', 'hero-support-2', 'hero-support-3', 'equal-pair', 'equal-strip']) {
  assert.match(sharedSource, new RegExp(layout));
}
assert.match(source, /conditionalRules/);
assert.match(source, /addMetricConditionalRule/);
assert.match(source, /showGridLines/);
assert.doesNotMatch(source, /v-model:value="stepConfig\.chart\.(xAxisName|leftYAxisName|rightYAxisName)"/);
assert.match(source, /RuntimeChartRenderer/);
assert.match(source, /analysisRuntimeMetricPayload/);
assert.doesNotMatch(source, /metric-card-preview/);
assert.match(source, /resolveMetricConditionalStyle/);

console.log('analysis metric card experience tests passed');
