import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const source = await readFile('tools/dashboardFilterThreeSurfaceQa.mjs', 'utf8');
const rendererSource = await readFile('apps/shared/components/DashboardFilterRenderer.vue', 'utf8');

assert.doesNotMatch(source, /QA_FILTER_ID is required|assert\.ok\(requestedFilterId/, 'QA 必须能从看板配置自动发现筛选器');
for (const surface of ['admin-editor', 'admin-preview', 'portal']) {
  assert.match(source, new RegExp(surface), `QA 必须覆盖真实表面：${surface}`);
}
for (const scenario of [
  'dynamic-select',
  'static-select',
  'dynamic-checkbox',
  'static-checkbox',
  'input',
  'date-range',
  'single-target',
  'same-source-multi-target',
  'cross-source-targets',
  'null-and-empty-values',
  '500-plus-domain',
  'permission-restricted',
  'deleted-last-target',
  'request-failure-retry',
]) {
  assert.match(source, new RegExp(scenario), `QA 证据矩阵缺少场景：${scenario}`);
}
assert.match(source, /data-dashboard-filter-id/, 'QA 必须通过共享 renderer 的稳定筛选器标记定位');
assert.match(source, /data-filter-control/, 'QA 必须检查真实控件 hook');
assert.match(source, /data-filter-option-value/, 'QA 必须记录真实选项值');
assert.match(source, /filter-three-surface\.json/, 'QA 必须写出固定证据文件');
assert.match(source, /contractEvidence/, 'QA 必须把单元/HTTP 权限合同纳入证据');
assert.match(source, /isolatedRendererEvidence/, 'QA 必须记录不污染业务看板的 renderer fixture');
assert.match(source, /draftApiEvidence/, 'QA 必须记录未保存草稿选项请求');
assert.match(source, /QA_PERMISSION_DASHBOARD_CODE/, '权限 QA 必须定位独立发布 fixture，不能借用业务看板');
assert.match(source, /qa_filter_matrix_fixture_v2/, '常规筛选矩阵必须使用独立持久化看板');
assert.match(source, /ensureFilterMatrixFixture/, 'QA 必须在运行前真实保存并发布常规筛选矩阵');
assert.match(source, /\/config`[\s\S]{0,180}method:\s*['"]PUT['"]/, 'fixture 必须通过真实配置保存接口持久化场景');
assert.match(source, /\/publish`[\s\S]{0,180}expectedConfigRevision/, 'fixture 必须发布刚保存的配置 revision');
assert.doesNotMatch(source, /replaceFilterInPayload/, '真实三表面不得在浏览器路由层改写 Admin 或 Portal 配置');
assert.match(source, /sourceProbe[\s\S]*truncated/, '500+ 场景必须保存真实 501 distinct 探测证据');
assert.match(source, /adminOptions[\s\S]*portalOptions/, '500+ 场景必须比较保存态 Admin 与冻结 Portal 的真实选项');
assert.match(source, /value:\s*null/, '真实场景必须包含可选择的 NULL 选项');
assert.match(source, /adminOptionValues/, '权限 QA 必须记录管理员在同一发布 revision 下看到的完整选项');
assert.match(source, /restrictedOptionValues/, '权限 QA 必须记录受限用户在同一发布 revision 下看到的选项');
assert.match(source, /excludedOptionValues/, '权限 QA 必须记录至少一个被行权限排除的值');
assert.match(
  source,
  /restrictedOptionValues\.length\s*<\s*adminOptionValues\.length/,
  '受限用户选项必须是管理员选项的真子集',
);
assert.doesNotMatch(
  source,
  /json:\s*apiEnvelope\(\{\s*options:\s*scenario\.options/s,
  '常规动态选项不得由 route.fulfill 构造，失败注入后的重试必须 route.fetch 真实后端',
);
assert.match(source, /runRestrictedPortalSelection/, '权限 QA 必须在真实 Portal 选择允许值并验证目标 payload');
assert.match(source, /finally[\s\S]*context\.close\(\)[\s\S]*browser\.close\(\)/, 'QA 必须始终关闭单一浏览器上下文');
assert.doesNotMatch(
  source,
  /new Map\(scenarioNames\.map\(\(name\) => \[name, ['"]passed['"]\]\)\)/,
  'QA 不得把未执行的场景按名称直接预置为通过',
);
assert.match(source, /runRealSurfaceScenario/, 'QA 必须在真实 Admin 编辑、预览和 Portal 表面执行每个控件场景');
assert.match(source, /QA_SCENARIO/, 'QA 必须支持只运行一个真实场景以便确定性复现失败');
for (const topology of ['single-target', 'same-source-multi-target', 'cross-source-targets']) {
  assert.match(
    source,
    new RegExp(`make\\(['"]${topology}['"]`),
    `QA 必须把 ${topology} 加入真实三端场景，而不是只用草稿 API 代替`,
  );
}
assert.match(
  source,
  /scenario\.targetMappings\.(?:map|reduce)\(/,
  '真实三端期望 payload 必须逐个使用场景 targetMappings，不能固定为单一 targetId/sourceField',
);
assert.match(
  source,
  /sourceQueryKey\(component\)\s*!==\s*sourceQueryKey\(sourceTarget\)[\s\S]{0,120}availableFields\(component\)\.includes\(sourceField\)/,
  '跨来源真实候选必须具备与选项来源兼容的同名字段，否则应使用隔离克隆',
);
assert.match(
  source,
  /function sourceBaseKey[\s\S]{0,260}source\.inputNodeId/,
  '同来源多目标必须按基础分析输入识别，不能依赖隐藏或伪造组件',
);
assert.match(
  source,
  /function sourceQueryKey[\s\S]{0,260}source\.analysisStepId/,
  '分析表相同但来源步骤不同必须可识别为跨查询来源',
);
assert.match(source, /component\?\.attr\?\.isShow\s*!==\s*false/, '真实多目标候选必须排除隐藏组件');
assert.match(
  source,
  /if\s*\(\s*!executedScenarios\.has\(draft\.name\)\s*\)/,
  '草稿 API 证据不得覆盖同名的真实三端运行证据',
);
assert.match(source, /assert\.deepEqual\([^;]*optionValues/s, 'QA 必须比较真实表面的选项集合');
assert.match(source, /assert\.deepEqual\([^;]*filterPayload/s, 'QA 必须比较真实表面发出的筛选 payload');
assert.match(source, /hasActiveFilterPayload/, 'QA 必须区分初始空载与用户触发的筛选请求');
assert.match(
  source,
  /if\s*\(activeFilterRequest\s*\|\|\s*clearedFilterRequest\)[\s\S]{0,160}route\.fetch\(\)/,
  '筛选及清空后的数据请求必须到达真实后端，不能返回脚本构造的空结果',
);
assert.match(source, /resultSignature/, '每个真实表面必须保存筛选后结果签名');
assert.match(
  source,
  /assert\.deepEqual\([^;]*resultSignature/s,
  'Admin 编辑、预览和 Portal 必须比较筛选后的真实结果签名',
);
assert.match(
  source,
  /resultRequest\.body\.publishRevision[\s\S]{0,600}persistedPortalLoad\.revision\.publishRevision[\s\S]{0,600}resultEvidence\.revision\.publishRevision/,
  'Portal 必须把数据请求、详情响应和数据响应的 publishRevision 与 fixture 逐点核对',
);
assert.match(
  source,
  /scenario\.optionSourceIdentity[\s\S]{0,900}optionResponse\.sourceRevision[\s\S]{0,500}optionResponse\.sourceFingerprint/,
  '动态选项响应必须与真实保存 fixture 的来源修订和指纹一致',
);
assert.match(source, /pressSequentially/, 'QA 必须逐键验证编辑器输入框可输入空格');
assert.match(source, /press\(['"]Space['"]\)/, 'QA 必须验证编辑器复选框可用 Space 切换');
assert.equal(
  [...rendererSource.matchAll(/\sdata-filter-control(?:\s|>)/g)].length,
  4,
  '共享 renderer 每个控件分支只能暴露一个 data-filter-control，容器不得重复标记',
);

console.log('dashboard filter three-surface QA contract passed');
