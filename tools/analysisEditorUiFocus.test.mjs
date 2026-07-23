import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const source = await readFile('apps/admin/src/views/analysis/AnalysisTableEditorView.vue', 'utf8');

assert.doesNotMatch(source, /analysis-chart-assets-panel/, '分析表编辑器右侧不应再渲染图表资产面板');
assert.doesNotMatch(source, /analysisChartAssetPreviewMode/, '分析表编辑器不应保留无用的图表资产预览模式');
assert.doesNotMatch(source, /getAnalysisChartAssets/, '分析表编辑器不应在加载或保存时请求右侧图表资产');

console.log('analysis editor focus test passed');
