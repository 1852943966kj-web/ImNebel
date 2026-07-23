import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

async function readRequired(path) {
  try {
    return await readFile(path, 'utf8');
  } catch (error) {
    throw new Error(`${path} 必须存在：${error.message}`);
  }
}

const [
  tokens,
  adminApp,
  portalApp,
  adminStyle,
  portalStyle,
  productBrand,
  productPageHeader,
  portalHome,
  portalRecent,
  adminLogin,
  portalLogin,
] = await Promise.all([
  readRequired('apps/shared/productUiTokens.css'),
  readRequired('apps/admin/src/App.vue'),
  readRequired('apps/portal/src/App.vue'),
  readRequired('apps/admin/src/style.css'),
  readRequired('apps/portal/src/style.css'),
  readRequired('apps/shared/components/ProductBrand.vue'),
  readRequired('apps/shared/components/ProductPageHeader.vue'),
  readRequired('apps/portal/src/views/portal/PortalHomeView.vue'),
  readRequired('apps/portal/src/views/portal/RecentView.vue'),
  readRequired('apps/admin/src/views/LoginView.vue'),
  readRequired('apps/portal/src/views/LoginView.vue'),
]);

function cssBody(source, selector) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return source.match(new RegExp(`${escaped}\\s*\\{([\\s\\S]*?)\\n\\}`))?.[1] || '';
}

for (const token of [
  '--product-glass-page-background',
  '--product-glass-shell-background',
  '--product-glass-sidebar-background',
  '--product-glass-panel-background',
  '--product-glass-control-background',
  '--product-glass-border',
  '--product-glass-shadow-shell',
  '--product-glass-shadow-panel',
  '--product-glass-radius-shell',
  '--product-glass-radius-panel',
  '--product-glass-accent',
  '--product-glass-accent-strong',
]) {
  assert.ok(tokens.includes(token), `共享产品 token 必须提供玻璃拟态扩展：${token}`);
}

for (const [path, source] of [
  ['apps/admin/src/App.vue', adminApp],
  ['apps/portal/src/App.vue', portalApp],
]) {
  assert.ok(source.includes('product-glass-shell'), `${path} 必须挂载统一玻璃产品壳层类`);
  assert.ok(source.includes('product-glass-header'), `${path} 必须挂载统一玻璃顶栏类`);
  assert.ok(source.includes('ProductBrand'), `${path} 必须继续使用共享品牌组件`);
}

assert.ok(adminApp.includes('product-glass-sidebar'), 'Admin 侧栏必须挂载统一玻璃侧栏类');
assert.ok(adminApp.includes('product-glass-content'), 'Admin 内容区必须挂载统一玻璃内容类');
assert.ok(portalApp.includes('product-glass-content'), 'Portal 内容区必须挂载统一玻璃内容类');

for (const [path, source] of [
  ['apps/admin/src/style.css', adminStyle],
  ['apps/portal/src/style.css', portalStyle],
]) {
  for (const selector of [
    '.product-glass-shell',
    '.product-glass-header',
    '.product-glass-content',
    '.product-glass-panel',
  ]) {
    assert.ok(source.includes(selector), `${path} 必须提供 ${selector} 统一样式`);
  }
  for (const token of [
    '--product-glass-page-background',
    '--product-glass-shell-background',
    '--product-glass-panel-background',
    '--product-glass-border',
    '--product-glass-shadow-panel',
  ]) {
    assert.ok(source.includes(`var(${token}`), `${path} 必须消费共享玻璃 token：${token}`);
  }
}

assert.ok(
  adminStyle.includes('.product-glass-sidebar') && adminStyle.includes('--product-glass-sidebar-background'),
  'Admin 必须为侧栏提供同源玻璃样式',
);
assert.ok(
  adminStyle.includes('backdrop-filter') && portalStyle.includes('backdrop-filter'),
  'Admin 与 Portal 必须都启用玻璃磨砂效果',
);

for (const [path, source, selector] of [
  ['apps/admin/src/App.vue', adminApp, '.app-content'],
  ['apps/portal/src/App.vue', portalApp, '.portal-content'],
]) {
  const body = cssBody(source, selector);
  assert.doesNotMatch(body, /background:\s*transparent|border:\s*0|box-shadow:\s*none|backdrop-filter:\s*none/i, `${path} 的 ${selector} 不得清空 product-glass-content 的玻璃效果`);
}

for (const [path, source] of [
  ['apps/shared/components/ProductBrand.vue', productBrand],
  ['apps/shared/components/ProductPageHeader.vue', productPageHeader],
]) {
  assert.ok(source.includes('--product-glass-accent'), `${path} 必须使用玻璃风格强调色`);
}

assert.ok(
  productPageHeader.includes(':slotted(h1)'),
  '共享 ProductPageHeader 必须支持 title slot 的 H1 继承统一标题样式',
);
assert.ok(
  portalHome.includes('<template #title>') && portalHome.includes('<h1>看板目录</h1>'),
  'Portal 目录必须保留明确 H1，同时由共享 PageHeader 接管样式',
);
assert.ok(
  portalRecent.includes('--product-glass-panel-background') && !portalRecent.includes('--product-surface-content'),
  'Portal 最近查看列表必须延用玻璃列表样式，不能覆盖回旧白底',
);

for (const [path, source] of [
  ['apps/admin/src/views/LoginView.vue', adminLogin],
  ['apps/portal/src/views/LoginView.vue', portalLogin],
]) {
  for (const token of [
    '--product-glass-page-background',
    '--product-glass-panel-background',
    '--product-glass-border',
    '--product-glass-shadow-panel',
  ]) {
    assert.ok(source.includes(token), `${path} 登录页必须消费玻璃 token：${token}`);
  }
}

console.log('product glass UI contract passed');
