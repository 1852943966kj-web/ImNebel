import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const source = await readFile('apps/portal/src/views/portal/PortalDashboardView.vue', 'utf8');
const invalidationStart = source.indexOf('function invalidateDashboardViewRequests()');
const invalidationEnd = source.indexOf('\n}', invalidationStart);
const unmountStart = source.indexOf('onUnmounted(() => {');
const unmountEnd = source.indexOf('\n});', unmountStart);

assert.ok(invalidationStart >= 0 && invalidationEnd > invalidationStart, '门户看板必须集中处理视图请求失效');
assert.ok(unmountStart >= 0 && unmountEnd > unmountStart, '门户看板必须注册卸载清理');

const invalidationSection = source.slice(invalidationStart, invalidationEnd);
const unmountSection = source.slice(unmountStart, unmountEnd);
const activeInvalidation = invalidationSection.indexOf('dashboardViewActive = false');
const generationInvalidation = invalidationSection.indexOf('dashboardRouteGeneration += 1');
const requestInvalidation = invalidationSection.indexOf('requestCoordinator.nextVersion()');
const revisionStop = unmountSection.indexOf('portalRevisionSync.stop()');

assert.ok(activeInvalidation >= 0, '视图失效时必须先标记看板不再活跃');
assert.ok(generationInvalidation >= 0, '卸载时必须先使当前看板 route generation 失效');
assert.ok(requestInvalidation >= 0, '卸载时必须使当前看板请求版本失效');
assert.ok(
  activeInvalidation < generationInvalidation && generationInvalidation < requestInvalidation,
  '视图失效时必须依次关闭 active 状态、route generation 和请求版本',
);
assert.match(source, /onMounted\(\(\)\s*=>\s*\{[\s\S]{0,260}window\.addEventListener\(['"]beforeunload['"],\s*invalidateDashboardViewRequests\)[\s\S]{0,180}loadAll\(\)/, '整页导航前必须同步使请求失效');
assert.match(unmountSection, /invalidateDashboardViewRequests\(\)[\s\S]{0,180}window\.removeEventListener\(['"]beforeunload['"],\s*invalidateDashboardViewRequests\)[\s\S]{0,180}portalRevisionSync\.stop\(\)/, '卸载时必须复用失效函数并移除浏览器监听器');
assert.ok(revisionStop >= 0, '卸载时必须停止 revision sync');

for (const marker of ['[PortalDashboard] Load failed:', '[PortalDashboard] Data fetch failed:']) {
  const catchPosition = source.indexOf(`console.error("${marker}"`);
  const catchPrefix = source.slice(Math.max(0, catchPosition - 380), catchPosition);
  assert.match(catchPrefix, /if\s*\(!dashboardViewActive\s*\|\|\s*!isCurrentResourceRequest\(requestContext\)\)\s*return/, `${marker} 前必须静默丢弃失活视图的迟到异常`);
}

console.log('portal dashboard unmount guard contract passed');
