import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

async function readRequired(path) {
  try {
    return await readFile(path, 'utf8');
  } catch (error) {
    throw new Error(`${path} 必须存在：${error.message}`);
  }
}

function cssBody(source, selector) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return source.match(new RegExp(`${escaped}\\s*\\{([\\s\\S]*?)\\n\\}`))?.[1] || '';
}

const [
  tokens,
  sharedSurfaces,
  adminMain,
  portalMain,
  adminStyle,
  portalStyle,
  adminChart,
  adminFilter,
  portalDashboard,
] = await Promise.all([
  readRequired('apps/shared/productUiTokens.css'),
  readRequired('apps/shared/productGlassSurfaces.css'),
  readRequired('apps/admin/src/main.ts'),
  readRequired('apps/portal/src/main.ts'),
  readRequired('apps/admin/src/style.css'),
  readRequired('apps/portal/src/style.css'),
  readRequired('apps/admin/src/editor-components/chart/Component.vue'),
  readRequired('apps/admin/src/editor-components/filter/Component.vue'),
  readRequired('apps/portal/src/views/portal/PortalDashboardView.vue'),
]);

for (const token of [
  '--product-glass-table-header-background',
  '--product-glass-table-row-background',
  '--product-glass-table-row-hover-background',
  '--product-glass-overlay-background',
  '--product-glass-input-background',
  '--product-glass-list-item-background',
]) {
  assert.ok(tokens.includes(token), `共享 token 必须提供业务组件玻璃扩展：${token}`);
}

for (const [path, source] of [
  ['apps/admin/src/main.ts', adminMain],
  ['apps/portal/src/main.ts', portalMain],
]) {
  assert.ok(
    source.includes("@shared/productGlassSurfaces.css"),
    `${path} 必须导入共享业务玻璃表面样式`,
  );
  assert.ok(
    source.indexOf("@shared/productUiTokens.css") < source.indexOf("@shared/productGlassSurfaces.css"),
    `${path} 必须先导入 token，再导入共享玻璃表面样式`,
  );
}

for (const selector of [
  ':where(.product-glass-content, .portal-content, .app-login-view) .ant-card',
  '.product-table',
  '.product-table .ant-table',
  '.product-table .ant-table-container',
  '.product-table .ant-table-thead > tr > th',
  '.product-table .ant-table-tbody > tr > td',
  '.ant-modal-content',
  '.ant-drawer-content',
  '.product-filter-bar .ant-input',
  '.product-filter-bar .ant-input-affix-wrapper',
  '.product-filter-bar .ant-select:not(.ant-select-customize-input) .ant-select-selector',
  '.product-filter-bar .ant-picker',
  '.product-filter-bar .ant-input-number',
  '.product-table .ant-pagination-item',
  ':where(.product-glass-content, .portal-content) .ant-list',
  ':where(.product-glass-content, .portal-content) .ant-list-item',
  ':where(.product-glass-content, .portal-content) .ant-empty',
  ':where(.product-glass-content, .portal-content, .app-login-view) .ant-form-item-label > label',
  '.ant-dropdown .ant-dropdown-menu',
]) {
  assert.ok(sharedSurfaces.includes(selector), `共享玻璃表面样式必须覆盖 ${selector}`);
}

for (const token of [
  '--product-glass-panel-background',
  '--product-glass-control-background',
  '--product-glass-table-header-background',
  '--product-glass-table-row-background',
  '--product-glass-table-row-hover-background',
  '--product-glass-overlay-background',
  '--product-glass-input-background',
  '--product-glass-list-item-background',
  '--product-glass-border',
  '--product-glass-shadow-panel',
]) {
  assert.ok(sharedSurfaces.includes(`var(${token}`), `共享玻璃表面样式必须消费 ${token}`);
}

assert.ok(
  sharedSurfaces.includes('backdrop-filter: blur(18px) saturate(140%)'),
  '业务面板类组件必须启用统一玻璃磨砂效果',
);

const cardBody = cssBody(sharedSurfaces, ':where(.product-glass-content, .portal-content, .app-login-view) .ant-card');
assert.ok(cardBody.includes('--product-glass-panel-background'), 'Ant Card 必须使用玻璃面板背景');
assert.ok(cardBody.includes('backdrop-filter'), 'Ant Card 必须保留磨砂效果');

const modalBody = cssBody(sharedSurfaces, '.ant-modal-content');
const drawerBody = cssBody(sharedSurfaces, '.ant-drawer-content');
assert.ok(
  modalBody.includes('--product-glass-overlay-background') && drawerBody.includes('--product-glass-overlay-background'),
  '弹窗和抽屉必须统一使用玻璃浮层背景',
);

const inputSelectors = [
  '.product-filter-bar .ant-input',
  '.product-filter-bar .ant-input-affix-wrapper',
  '.product-filter-bar .ant-select:not(.ant-select-customize-input) .ant-select-selector',
  '.product-filter-bar .ant-picker',
  '.product-filter-bar .ant-input-number',
];
for (const selector of inputSelectors) {
  const body = cssBody(sharedSurfaces, selector);
  assert.ok(body.includes('--product-glass-input-background'), `${selector} 必须使用玻璃输入背景`);
  assert.ok(body.includes('--product-glass-border'), `${selector} 必须使用玻璃边框`);
}

for (const forbiddenSelector of [
  '.ant-table',
  '.ant-table-thead > tr > th',
  '.ant-table-tbody > tr > td',
  '.ant-input',
  '.ant-input-affix-wrapper',
  '.ant-select:not(.ant-select-customize-input) .ant-select-selector',
  '.ant-picker',
  '.ant-input-number',
]) {
  assert.ok(
    !sharedSurfaces.includes(`\n${forbiddenSelector} {`),
    `共享玻璃表面样式不得裸全局覆盖 ${forbiddenSelector}，避免压过看板/图表主题`,
  );
}

assert.doesNotMatch(
  sharedSurfaces,
  /!\s*important/,
  '共享玻璃表面样式不得使用 !important 压过图表、门户看板或过滤器局部主题',
);

for (const [path, source, requiredTokens] of [
  [
    'apps/admin/src/editor-components/chart/Component.vue',
    adminChart,
    ['--chart-table-header-surface', '--chart-table-row-surface', '--chart-table-pagination-surface'],
  ],
  [
    'apps/admin/src/editor-components/filter/Component.vue',
    adminFilter,
    ['--filter-control-surface', '--filter-control-border', '--filter-focus-ring'],
  ],
  [
    'apps/portal/src/views/portal/PortalDashboardView.vue',
    portalDashboard,
    ['--portal-table-header-surface', '--portal-table-row-surface', '--portal-filter-control-surface'],
  ],
]) {
  for (const token of requiredTokens) {
    assert.ok(source.includes(token), `${path} 必须保留特殊渲染区域自己的主题 token：${token}`);
  }
}

for (const scopedClass of ['.chart-body', '.filter-component', '.portal-chart']) {
  assert.ok(
    !sharedSurfaces.includes(scopedClass),
    `共享玻璃表面样式不得直接接管特殊区域 ${scopedClass}`,
  );
}

for (const [path, source] of [
  ['apps/admin/src/style.css', adminStyle],
  ['apps/portal/src/style.css', portalStyle],
]) {
  assert.doesNotMatch(
    source,
    /\.ant-card\s*\{[\s\S]*?backdrop-filter|\.ant-modal-content\s*\{[\s\S]*?border-radius|\.ant-input,\s*\n\.ant-select-selector,\s*\n\.ant-picker/s,
    `${path} 不应复制共享 Ant 组件玻璃覆盖；应由 apps/shared/productGlassSurfaces.css 承载`,
  );
}

console.log('product glass surface contract passed');
