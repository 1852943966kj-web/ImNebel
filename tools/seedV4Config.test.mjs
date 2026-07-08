import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const seedSource = await readFile('apps/backend/src/database/seed.ts', 'utf8');

assert.equal(
  seedSource.includes('chartDefs:'),
  false,
  'seed 分析表不能再使用 legacy chartDefs，图表必须进入 flowConfig chart step',
);

assert.match(
  seedSource,
  /stepType:\s*'chart'|stepType:\s*"chart"/,
  'seed 分析表 flowConfig 必须包含 chart step',
);

assert.match(
  seedSource,
  /viewConfig:\s*{[\s\S]*analysisTableId:/,
  'seed 看板组件必须使用 viewConfig.analysisTableId 绑定分析表',
);

assert.equal(
  /components:\s*\[[\s\S]*?datasetId:\s*datasetMap\.get/.test(seedSource),
  false,
  'seed 看板组件不能继续使用旧 datasetId + fields 配置',
);

assert.equal(
  seedSource.includes('postgresql://postgres:123456@localhost:5432/sanqingqi_bi'),
  false,
  'seed 不能内置 PostgreSQL 默认连接串和明文密码',
);

assert.equal(
  /password:\s*['"]123456['"]/.test(seedSource),
  false,
  'seed 数据源配置不能落库默认明文密码 123456',
);

console.log('seed V4 config tests passed');
