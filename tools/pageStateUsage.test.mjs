import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const pages = [
  {
    path: 'apps/admin/src/views/data-center/DataCenterHubView.vue',
    collections: ['stats'],
  },
  {
    path: 'apps/admin/src/views/data-center/DataSourcesView.vue',
    collections: ['dataSourceList'],
  },
  {
    path: 'apps/admin/src/views/data-center/DatasetsView.vue',
    collections: ['datasetList'],
  },
  {
    path: 'apps/admin/src/views/dashboard-center/DashboardsView.vue',
    collections: ['dashboardList'],
  },
  {
    path: 'apps/admin/src/views/publish-center/PublishDashboardsView.vue',
    collections: ['publishList'],
  },
  {
    path: 'apps/admin/src/views/audit/AuditOverviewView.vue',
    collections: ['operationLogs', 'permissionLogs', 'publishLogs', 'syncLogs'],
  },
  {
    path: 'apps/portal/src/views/portal/PortalHomeView.vue',
    collections: ['dashboards'],
  },
  {
    path: 'apps/portal/src/views/portal/FavoritesView.vue',
    collections: ['favorites'],
  },
  {
    path: 'apps/portal/src/views/portal/RecentView.vue',
    collections: ['recents'],
  },
];

for (const page of pages) {
  const source = await readFile(page.path, 'utf8');

  assert.match(
    source,
    /import\s+PageStatePanel\s+from\s+['"]@shared\/components\/PageStatePanel\.vue['"]/,
    `${page.path} 必须使用统一 PageStatePanel`,
  );
  assert.match(
    source,
    /import\s+\{\s*resolvePageState\s*\}\s+from\s+['"]@shared\/pageState['"]/,
    `${page.path} 必须通过纯函数决定页面主状态`,
  );
  assert.match(source, /<PageStatePanel\b/, `${page.path} 必须实际渲染共享状态容器`);
  assert.match(
    source,
    /(?:return\s+)?resolvePageState\(\{/,
    `${page.path} 必须实际调用 resolvePageState`,
  );
  assert.match(
    source,
    /const\s+\w*Error\s*=\s*ref<unknown>/,
    `${page.path} 必须保存原始错误供页面持续显示`,
  );
  assert.match(
    source,
    /catch\s*\((?:error|e)(?::[^)]*)?\)\s*\{[\s\S]{0,400}\w*Error\.value\s*=\s*(?:error|e)/,
    `${page.path} 的列表加载 catch 必须写入持久错误状态`,
  );
  assert.match(source, /@retry="retryPage"/, `${page.path} 必须把持久错误态连接到 retry handler`);
  assert.match(
    source,
    /function\s+retryPage\s*\(/,
    `${page.path} 必须提供明确的 retryPage handler`,
  );
  assert.match(
    source,
    /function\s+retryPage\s*\([^)]*\)\s*\{[\s\S]{0,500}(?:fetch|load)\w*\s*\(/,
    `${page.path} 的 retryPage 必须实际重新发起列表请求`,
  );
  assert.match(
    source,
    /@login="handleLogin"/,
    `${page.path} 必须为 unauthorized 状态提供重新登录动作`,
  );
  assert.match(
    source,
    /function\s+handleLogin\s*\(/,
    `${page.path} 必须实现重新登录 handler`,
  );
  if (!page.path.endsWith('DataCenterHubView.vue')) {
    assert.match(source, /@action="[^"]+"/, `${page.path} 必须把空态 CTA 连接到页面动作`);
  }

  for (const collection of page.collections) {
    const destructiveCatch = new RegExp(
      `catch\\s*(?:\\([^)]*\\))?\\s*\\{[\\s\\S]{0,500}${collection}\\.value\\s*=\\s*\\[\\][\\s\\S]{0,300}message\\.error`,
    );
    assert.doesNotMatch(
      source,
      destructiveCatch,
      `${page.path} 不得在 catch 中清空 ${collection} 后只用 toast 冒充页面错误态`,
    );
  }
}

const hubSource = await readFile('apps/admin/src/views/data-center/DataCenterHubView.vue', 'utf8');
assert.doesNotMatch(
  hubSource,
  /list(?:DataSources|Datasets|Dashboards)\([^\n]+\.catch\(/,
  '数据中心统计请求失败不得折算为 0 后继续计算流程完成状态',
);
assert.doesNotMatch(
  hubSource,
  /<span class="dc-step-status/,
  '数据中心每个流程状态标签都必须受互斥条件控制',
);

for (const path of [
  'apps/portal/src/views/portal/PortalHomeView.vue',
  'apps/portal/src/views/portal/FavoritesView.vue',
]) {
  const source = await readFile(path, 'utf8');
  assert.match(
    source,
    /const q = searchText\.value\.trim\(\)\.toLowerCase\(\)/,
    `${path} 的过滤结果和 search empty 状态必须共用去除首尾空白的查询值`,
  );
}

const adminListPaths = [
  'apps/admin/src/views/data-center/DataSourcesView.vue',
  'apps/admin/src/views/data-center/DatasetsView.vue',
  'apps/admin/src/views/dashboard-center/DashboardsView.vue',
  'apps/admin/src/views/publish-center/PublishDashboardsView.vue',
];

for (const path of adminListPaths) {
  const source = await readFile(path, 'utf8');
  assert.match(
    source,
    /const appliedSearchKeyword = ref\(''\)/,
    `${path} 必须分离输入框文本与最后已应用的查询词`,
  );
  assert.match(
    source,
    /const hasActiveQuery = appliedSearchKeyword\.value\.length > 0/,
    `${path} 的 pageState 只能由最后已应用的查询词决定`,
  );
  assert.match(
    source,
    /itemCount:\s*pagination\.total/,
    `${path} 必须使用权威 total 决定 collection/search empty`,
  );
  assert.match(source, /const loading = ref\(true\)/, `${path} 首次请求前不得闪现空态`);
  assert.match(
    source,
    /list(?:DataSources|Datasets|Dashboards|PublishDashboards)\(appliedSearchKeyword\.value\s*\|\|\s*undefined/,
    `${path} 服务端请求与 retry 必须使用最后已应用的查询词`,
  );
  assert.match(
    source,
    /function handleSearch\(\)[\s\S]{0,180}appliedSearchKeyword\.value = searchKeyword\.value\.trim\(\)/,
    `${path} 只有提交搜索时才能更新 applied 查询词`,
  );
  assert.match(
    source,
    /searchKeyword\.value = ''[\s\S]{0,120}appliedSearchKeyword\.value = ''[\s\S]{0,180}fetchData\(\)/,
    `${path} 清除搜索必须同时清除输入与 applied 查询并重新请求`,
  );
  assert.match(source, /let latestRequestId = 0/, `${path} 必须维护列表请求序号`);
  assert.match(source, /const requestId = \+\+latestRequestId/, `${path} 每次列表请求必须取得新序号`);
  assert.ok(
    (source.match(/requestId !== latestRequestId/g) || []).length >= 2,
    `${path} 只有最新请求可以提交成功或错误结果`,
  );
  assert.match(
    source,
    /if \(requestId === latestRequestId\) loading\.value = false/,
    `${path} 旧请求不得关闭最新请求的 loading`,
  );
}

assert.match(hubSource, /let latestStatsRequestId = 0/, '数据中心概览必须维护独立请求序号');
assert.match(hubSource, /const requestId = \+\+latestStatsRequestId/, '数据中心概览每次请求必须取得新序号');
assert.ok(
  (hubSource.match(/requestId !== latestStatsRequestId/g) || []).length >= 2,
  '数据中心概览只有最新请求可以提交统计或错误',
);
assert.match(
  hubSource,
  /if \(requestId === latestStatsRequestId\) statsLoading\.value = false/,
  '数据中心旧请求不得关闭最新请求的 loading',
);

const auditSource = await readFile('apps/admin/src/views/audit/AuditOverviewView.vue', 'utf8');
for (const kind of ['Operation', 'Permission', 'Publish', 'Sync']) {
  assert.match(
    auditSource,
    new RegExp(`let latest${kind}RequestId = 0`),
    `审计 ${kind} 页签必须维护独立请求序号`,
  );
  assert.match(
    auditSource,
    new RegExp(`const requestId = \\+\\+latest${kind}RequestId`),
    `审计 ${kind} 请求必须取得新序号`,
  );
  assert.ok(
    (auditSource.match(new RegExp(`requestId !== latest${kind}RequestId`, 'g')) || []).length >= 2,
    `审计 ${kind} 只有最新请求可以提交数据或错误`,
  );
  assert.match(
    auditSource,
    new RegExp(`if \\(requestId === latest${kind}RequestId\\) \\w+Loading\\.value = false`),
    `审计 ${kind} 旧请求不得关闭最新请求的 loading`,
  );
}

const panelSource = await readFile('apps/shared/components/PageStatePanel.vue', 'utf8');
for (const phase of ['loading', 'ready', 'empty', 'error', 'unauthorized']) {
  assert.match(panelSource, new RegExp(`state\\.phase === '${phase}'`), `共享面板必须渲染 ${phase} 分支`);
}
assert.doesNotMatch(
  panelSource,
  /<a-empty\s+:description="null"/,
  'empty 状态不得用 null description 覆盖标题与说明插槽',
);
assert.match(
  panelSource,
  /<template #description>[\s\S]*?state\.title[\s\S]*?state\.description[\s\S]*?<\/template>/,
  'empty 状态必须持续显示标题和下一步说明',
);
assert.match(panelSource, /aria-live="polite"/, 'loading 分支必须向辅助技术播报状态变化');
assert.match(panelSource, /role="status"/, 'loading/empty 分支必须提供状态语义');
assert.match(panelSource, /role="alert"/, 'error/unauthorized 分支必须提供告警语义');
assert.match(panelSource, /v-if="state\.actionLabel"/, 'empty CTA 只能在有 actionLabel 时显示');
assert.match(panelSource, /\$emit\('action'\)/, '共享面板必须发出 empty CTA action');
assert.match(panelSource, /\$emit\('retry'\)/, '共享面板必须发出 retry action');
assert.match(panelSource, /\$emit\('login'\)/, '共享面板必须发出 login action');
assert.match(
  panelSource,
  /\.ant-spin-text\)[^{]*\{\s*color:\s*var\(--product-text-secondary\)/,
  'loading 提示文字必须使用通过对比度校验的产品文本 token',
);
assert.equal(
  (panelSource.match(/aria-hidden="true"/g) || []).length,
  3,
  '返回、重试和重新登录按钮的装饰图标必须从可访问名称中隐藏',
);

console.log(`pageState usage tests passed (${pages.length} pages)`);
