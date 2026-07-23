import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const source = await readFile(
  new URL('../apps/admin/src/views/analysis/AnalysisTableEditorView.vue', import.meta.url),
  'utf8',
);
const fetchChartDataSource = source.match(
  /async function fetchChartData\(\)[\s\S]*?\/\/ ===== 复制 SQL =====/,
)?.[0] || '';
assert.ok(fetchChartDataSource, '必须能定位分析表图表查询实现');

assert.doesNotMatch(
  source,
  /v-else-if=["']chartDataLoading["'][\s\S]{0,260}<RuntimeChartRenderer\s+v-else/,
  '分析表图表刷新时不能卸载正式渲染器，否则标题、坐标轴和数据标签会消失',
);
assert.match(
  source,
  /const previewRequestController = ref<AbortController\s*\|\s*null>\(null\)/,
  '分析表数据预览必须持有可取消请求',
);
assert.match(
  source,
  /previewRequestController\.value\?\.abort\(\)[\s\S]*new AbortController\(\)[\s\S]*\/preview[\s\S]*signal:/,
  '新数据预览必须取消旧请求并传递 AbortSignal',
);
assert.match(
  source,
  /if \(requestId !== previewRequestSeq\) return/,
  '旧数据预览响应不得覆盖较新的编辑状态',
);
assert.doesNotMatch(
  fetchChartDataSource,
  /if \(result\.error\) \{[\s\S]{0,180}chartDataRows\.value = \[\]/,
  '图表刷新返回临时错误时必须保留上次成功数据',
);
assert.doesNotMatch(
  fetchChartDataSource,
  /catch \(e: any\) \{[\s\S]{0,260}chartDataRows\.value = \[\]/,
  '图表刷新请求失败时必须保留上次成功数据',
);

console.log('analysis editor data refresh tests passed');
