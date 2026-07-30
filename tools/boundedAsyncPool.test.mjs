import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';

const source = await readFile('apps/shared/boundedAsyncPool.ts', 'utf8').catch(() => '');
assert.ok(source, '有界异步任务池必须存在，避免 Portal 动态筛选选项串行阻塞或无界并发');

const compiled = stripTypeScriptTypes(source, { mode: 'strip' });
const poolModule = await import(
  `data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`
);
const { runBoundedAsyncPool, createBoundedAsyncScheduler } = poolModule;
assert.equal(
  typeof createBoundedAsyncScheduler,
  'function',
  '共享异步模块必须提供跨组件可复用的有界调度器',
);

const started = [];
const completed = [];
let active = 0;
let peakActive = 0;
const releases = [];
const tasks = Array.from({ length: 7 }, (_, index) => index);

const work = runBoundedAsyncPool(tasks, 3, async (task) => {
  started.push(task);
  active += 1;
  peakActive = Math.max(peakActive, active);
  await new Promise((resolve) => releases.push(resolve));
  active -= 1;
  completed.push(task);
});

await new Promise((resolve) => setImmediate(resolve));
assert.deepEqual(started, [0, 1, 2], '任务池应立即启动前三个任务，不能退化成串行加载');
assert.equal(peakActive, 3, '任务池并发数必须受上限约束');

while (completed.length < tasks.length) {
  const release = releases.shift();
  assert.ok(release, '每个运行中的任务都必须可被释放');
  release();
  await new Promise((resolve) => setImmediate(resolve));
  assert.ok(active <= 3, '任何时刻都不得超过并发上限');
}

await work;
assert.deepEqual(completed.toSorted((a, b) => a - b), tasks);
assert.equal(peakActive, 3);

await assert.rejects(
  () => runBoundedAsyncPool([1], 0, async () => {}),
  /concurrency/i,
  '非法并发数必须明确失败，不能静默退化',
);

const scheduler = createBoundedAsyncScheduler(3);
const scheduledStarted = [];
const scheduledReleases = [];
let scheduledActive = 0;
let scheduledPeak = 0;
const scheduledWork = tasks.map((task) => scheduler.schedule(async () => {
  scheduledStarted.push(task);
  scheduledActive += 1;
  scheduledPeak = Math.max(scheduledPeak, scheduledActive);
  await new Promise((resolve) => scheduledReleases.push(resolve));
  scheduledActive -= 1;
  return task;
}));
await new Promise((resolve) => setImmediate(resolve));
assert.deepEqual(scheduledStarted, [0, 1, 2], '跨组件调度器必须填满并发槽位');
while (scheduledReleases.length || scheduledActive > 0) {
  const release = scheduledReleases.shift();
  if (release) release();
  await new Promise((resolve) => setImmediate(resolve));
}
assert.deepEqual(await Promise.all(scheduledWork), tasks);
assert.equal(scheduledPeak, 3, '独立 schedule 调用的峰值并发不得超过共享上限');

const dashboardServiceSource = await readFile('apps/admin/src/services/dashboardCenter.ts', 'utf8');
assert.match(
  dashboardServiceSource,
  /createBoundedAsyncScheduler\(DASHBOARD_FILTER_OPTION_CONCURRENCY\)/,
  'Admin 筛选选项接口必须复用一个跨组件共享调度器',
);
assert.match(
  dashboardServiceSource,
  /dashboardFilterOptionScheduler\.schedule\(\(\)\s*=>\s*post<DashboardFilterOptionsResponse>/,
  '每个 Admin 动态筛选选项请求都必须进入共享调度器',
);

console.log('bounded async pool contract passed');
