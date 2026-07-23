import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

async function readRequired(path) {
  try {
    return await readFile(path, 'utf8');
  } catch (error) {
    throw new Error(`${path} 必须存在：${error.message}`);
  }
}

function styleBlock(source) {
  return source.match(/<style[^>]*>([\s\S]*?)<\/style>/i)?.[1] || '';
}

const sectionFiles = [
  'apps/admin/src/views/WorkspaceView.vue',
  'apps/admin/src/views/data-center/DataCenterHubView.vue',
  'apps/portal/src/views/portal/RecentView.vue',
];

const sources = new Map(await Promise.all(
  sectionFiles.map(async (path) => [path, await readRequired(path)]),
));

const workspaceStyle = styleBlock(sources.get('apps/admin/src/views/WorkspaceView.vue'));
for (const token of [
  '--product-glass-control-background',
  '--product-glass-border',
  '--product-glass-accent',
  '--product-glass-panel-background',
]) {
  assert.ok(workspaceStyle.includes(token), `工作台快捷入口必须使用玻璃 token：${token}`);
}
assert.doesNotMatch(
  workspaceStyle,
  /--product-surface-(subtle|selected|content)/,
  '工作台快捷入口不得回退旧 surface token',
);

const dataHubStyle = styleBlock(sources.get('apps/admin/src/views/data-center/DataCenterHubView.vue'));
for (const token of [
  '--product-glass-panel-background',
  '--product-glass-control-background',
  '--product-glass-border',
  '--product-glass-accent',
  '--product-color-warning-soft',
  '--product-color-positive-soft',
]) {
  assert.ok(dataHubStyle.includes(token), `数据生产中心总览必须使用玻璃/语义 token：${token}`);
}
assert.doesNotMatch(
  dataHubStyle,
  /#[0-9a-f]{3,8}\b|rgba?\([^)]*\)|var\(--color-bg-card|var\(--color-bg-page|var\(--color-border/i,
  '数据生产中心总览不得使用裸色或旧兼容表面别名',
);

const recentStyle = styleBlock(sources.get('apps/portal/src/views/portal/RecentView.vue'));
const recentHoverSelector = /\.recent-list\s+:deep\(\.ant-list-item\.recent-item:hover\)\s*\{/;
const recentHoverBody = recentStyle.match(
  /\.recent-list\s+:deep\(\.ant-list-item\.recent-item:hover\)\s*\{([\s\S]*?)\n\}/,
)?.[1] || '';
assert.match(
  recentStyle,
  recentHoverSelector,
  '最近查看 hover 必须命中 Ant List 真实列表项根节点，避免 scoped 规则被共享列表样式覆盖',
);
assert.ok(
  recentHoverBody.includes('--product-glass-table-row-hover-background'),
  '最近查看 hover 必须使用玻璃态 hover token',
);
assert.doesNotMatch(
  recentStyle,
  /\n\.recent-item:hover\s*\{/,
  '最近查看 hover 不得只使用低优先级 .recent-item:hover 选择器',
);
assert.doesNotMatch(
  recentStyle,
  /--product-surface-subtle/,
  '最近查看 hover 不得回退旧浅色 surface',
);

console.log('product glass section contract passed');
