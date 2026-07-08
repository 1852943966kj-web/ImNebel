import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const source = await readFile('apps/admin/src/views/data-center/DataSourcesView.vue', 'utf8');

assert.match(
  source,
  /status\s*===\s*['"]partial['"]/,
  '管理端同步轮询必须把 partial 识别为终态',
);

assert.match(
  source,
  /部分成功/,
  '管理端同步结果必须显示部分成功提示',
);

console.log('adminSyncPartial tests passed');
