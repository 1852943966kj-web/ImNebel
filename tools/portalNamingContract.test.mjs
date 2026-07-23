import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

async function readRequired(path) {
  try {
    return await readFile(path, 'utf8');
  } catch (error) {
    throw new Error(`${path} 必须存在：${error.message}`);
  }
}

const router = await readRequired('apps/portal/src/router/index.ts');
assert.match(
  router,
  /name: ['"]PortalHome['"][\s\S]{0,180}title: ['"]看板目录['"][\s\S]{0,100}productArea: ['"]portal['"]|name: ['"]PortalHome['"][\s\S]{0,180}productArea: ['"]portal['"][\s\S]{0,100}title: ['"]看板目录['"]/,
  '门户目录 route meta 必须统一为“看板目录”并声明 portal 场景',
);
assert.match(
  router,
  /name: ['"]PortalDashboard['"][\s\S]{0,220}navKey: ['"]PortalHome['"]/,
  '看板详情必须保持“看板目录”导航选中',
);
for (const routeName of ['PortalDashboard', 'Favorites', 'Recent']) {
  assert.match(
    router,
    new RegExp(`name: ['"]${routeName}['"][\\s\\S]{0,220}productArea: ['"]portal['"]`),
    `${routeName} 必须声明 portal 场景`,
  );
}

const app = await readRequired('apps/portal/src/App.vue');
for (const snippet of ['route.meta.navKey', '看板目录', '我的收藏', '最近查看', 'handlePortalSearch']) {
  assert.ok(app.includes(snippet), `Portal 顶栏必须包含 ${snippet}`);
}

const home = await readRequired('apps/portal/src/views/portal/PortalHomeView.vue');
assert.ok(home.includes('<h1>看板目录</h1>'), '门户目录 H1 必须统一为“看板目录”');
assert.ok(home.includes('查看看板'), '看板卡动作必须使用明确的“查看看板”');
assert.ok(!home.includes('我的看板'), '门户目录不得残留“我的看板”命名');
assert.ok(home.includes('route.query.search'), '顶栏搜索必须同步到目录筛选状态');
assert.ok(home.includes('class="directory-search"'), '目录搜索框必须使用可响应式收缩的稳定样式类');
assert.match(
  home,
  /@media\s*\(max-width:\s*767px\)[\s\S]*\.page-header\s*\{[\s\S]*flex-direction:\s*column;/,
  '移动端目录标题与搜索必须纵向排列，避免标题被固定宽度搜索框挤压',
);

const detail = await readRequired('apps/portal/src/views/portal/PortalDashboardView.vue');
assert.match(
  detail,
  /document\.title\s*=\s*[^;]*dashboardName/,
  '详情加载后必须用真实看板名称更新 document.title',
);

console.log('portal naming contract passed');
