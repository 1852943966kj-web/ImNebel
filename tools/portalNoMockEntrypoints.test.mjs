import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const portalFiles = [
  'apps/portal/src/views/portal/PortalHomeView.vue',
  'apps/portal/src/views/portal/FavoritesView.vue',
  'apps/portal/src/views/portal/RecentView.vue',
];

const forbiddenPatterns = [
  /useMockData/,
  /查看示例数据/,
  /Mock data/,
  /示例看板/,
];

const violations = [];
for (const file of portalFiles) {
  const source = await readFile(file, 'utf8');
  for (const pattern of forbiddenPatterns) {
    if (pattern.test(source)) {
      violations.push(`${file}: ${pattern}`);
    }
  }
}

assert.deepEqual(
  violations,
  [],
  `门户端错误页不能保留 Mock/示例数据入口:\n${violations.join('\n')}`,
);

console.log('portalNoMockEntrypoints tests passed');
