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

assertIncludes('class="pipeline-insert-control"', 'pipeline insert control must replace tall round add buttons');
assertIncludes('pipeline-insert-line', 'pipeline insert control should expose a thin line affordance');
assertNotIncludes('class="pipeline-add-node"', 'old round add-node button must not be used in pipeline template');
assertNotIncludes('width: 20px; height: 20px; margin: 4px auto;', 'old tall round add-node style must not come back');

assertIncludes('@media (max-height: 760px)', 'analysis editor needs compact rules for short screens');
assertIncludes('.editor-body { display: flex; align-items: stretch;', 'editor body must stretch the right processing panel');
assertIncludes('.editor-body { overflow-x: auto;', 'narrow screens need horizontal overflow inside the editor body');
assertNotIncludes('min-height:clamp(210px, 32vh, 300px);', 'chart preview must shrink with the viewport instead of forcing the editor below the fold');
assertIncludes('class="canvas-chart-area chart-canvas-host"', 'chart preview should use a dedicated shrinkable chart host');
assertIncludes('.chart-canvas-host { flex: 1; min-height: 0;', 'chart host must preserve the min-height zero flex chain');
assertIncludes('.pipeline-step { display: grid;', 'pipeline steps should use stable compact grid layout');
assertIncludes('.pipeline-step-input { grid-column: 2 / -1;', 'step input should occupy a predictable second row');
assertIncludes('class="pipeline-step-chart-type"', 'chart processing steps should show their concrete chart type');
assertIncludes('chartStepTypeLabel(step)', 'chart type badge should resolve from the step chart configuration');
assertIncludes('.pipeline-step-chart-type {', 'chart type badge should have a compact visual treatment');
assertIncludes('.config-tabs-inline { flex: 1; min-height: 0;', 'chart config tabs must fill the panel and allow vertical shrink');
assertIncludes('.config-tabs-inline :deep(.ant-tabs-content-holder)', 'Ant tabs content holder must participate in the scroll height chain');
assertIncludes('.config-tabs-inline :deep(.ant-tabs-content)', 'Ant tabs content must be constrained for nested scrolling');
assertIncludes('.config-tabs-inline :deep(.ant-tabs-tabpane)', 'Ant tab panes must pass height to the config scroller');
assertIncludes('.config-tabs-inline :deep(.ant-tabs-tabpane-active) { display: flex; flex-direction: column; }', 'only the active config tab pane should become a flex scroller host');
assertIncludes('.config-scroll-inline { padding: 8px 8px 18px; overflow-y: auto; flex: 1; min-height: 0; box-sizing: border-box;', 'config scroller must be able to scroll to the bottom on short screens');
assertIncludes('.editor-right-panel { position: relative;', 'processing steps panel must remain a visible right-side surface');
assertIncludes('z-index: 6;', 'processing steps panel needs a stacking layer above the center canvas');
assertIncludes('min-width: 216px;', 'processing steps panel must keep a usable minimum width');
assertIncludes('.pipeline-section { flex: 1 1 auto;', 'processing steps section must take the panel height');
assertIncludes('.pipeline-steps { flex: 1 1 auto;', 'processing steps list must be the scrollable flex child');

console.log('analysis editor responsive layout regression passed');
