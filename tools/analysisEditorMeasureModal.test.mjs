import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const filePath = new URL('../apps/admin/src/views/analysis/AnalysisTableEditorView.vue', import.meta.url);
const source = await readFile(filePath, 'utf8');

function assertIncludes(fragment, message) {
  assert.ok(source.includes(fragment), message);
}

function assertNotIncludes(fragment, message) {
  assert.equal(source.includes(fragment), false, message);
}

assertIncludes("from './chartMeasureConfig'", 'analysis editor must import chart measure config helpers');
assertIncludes('buildRatioFormulaPreview(', 'ratio formula preview helper must be wired into the editor');
assertIncludes('getRatioMeasureWarning(', 'ratio warning helper must be wired into the editor');
assertIncludes('ratioFormulaPreview(measure)', 'ratio formula preview should be rendered for the active measure');
assertIncludes('ratioMeasureWarning(measure)', 'ratio warnings should be rendered near ratio controls');
assertIncludes('公式预览', 'ratio UI should label the formula preview');

assertIncludes('measureConfigModalVisible', 'measure config modal state must exist');
assertIncludes('openMeasureConfigModal(', 'metric cards must open the measure config modal');
assertIncludes('measureConfigSummary(measure)', 'metric cards should show compact configuration summaries');
assertIncludes('class="measure-config-modal"', 'measure config modal should have a dedicated class');
assertIncludes('measure-config-section-title">基础', 'modal should contain the basic section');
assertIncludes('measure-config-section-title">数值格式', 'modal should contain the number format section');
assertIncludes('measure-config-section-title">样式', 'modal should contain the style section');
assertIncludes('measure-config-section-title">计算', 'modal should contain the calculation section');

assertIncludes("openMeasureConfigModal('measure', mi, measure)", 'normal axis measure cards should open modal with measure scope');
assertIncludes("openMeasureConfigModal('bar', mi, measure)", 'combo bar measure cards should open modal with bar scope');
assertIncludes("openMeasureConfigModal('line', mi, measure)", 'combo line measure cards should open modal with line scope');
assertIncludes("openMeasureConfigModal('value', 0, chartRoles.value)", 'pie value measure should open modal with value scope');
assertIncludes("openMeasureConfigModal('currentValue', 0, chartRoles.currentValue)", 'metric card and gauge current value should open modal with current value scope');
assertIncludes("openMeasureConfigModal('targetValue', 0, chartRoles.targetValue)", 'gauge target value should open modal with target value scope');
assertNotIncludes('field-mapping-extras-ratio', 'ratio controls should no longer be expanded inline inside metric cards');

console.log('analysis editor measure modal regression passed');
