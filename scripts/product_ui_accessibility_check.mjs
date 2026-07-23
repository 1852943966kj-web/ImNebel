import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { AxeBuilder } from '@axe-core/playwright';
import { chromium } from 'playwright';

const reportPath = 'artifacts/product-ui-remediation/accessibility/axe-results.json';
const evidenceDir = 'artifacts/product-ui-remediation/phase-5/task16';
const adminBaseUrl = process.env.PRODUCT_UI_ADMIN_URL || 'http://localhost:5173';
const portalBaseUrl = process.env.PRODUCT_UI_PORTAL_URL || 'http://localhost:5174';
const dashboardId = process.env.PRODUCT_UI_DASHBOARD_ID || '20';

function requiredEnv(name) {
  const value = process.env[name]?.trim();
  assert.ok(value, `缺少环境变量 ${name}`);
  return value;
}

const credentials = {
  admin: {
    username: requiredEnv('PRODUCT_UI_ADMIN_USERNAME'),
    password: requiredEnv('PRODUCT_UI_ADMIN_PASSWORD'),
  },
  portal: {
    username: requiredEnv('PRODUCT_UI_PORTAL_USERNAME'),
    password: requiredEnv('PRODUCT_UI_PORTAL_PASSWORD'),
  },
};

const adminRoutes = [
  { surface: 'admin-workspace', path: '/workspace' },
  { surface: 'admin-data-center', path: '/data-center' },
  { surface: 'admin-dashboards', path: '/dashboard-center/dashboards' },
  { surface: 'admin-editor', path: `/dashboard-center/dashboards/${dashboardId}/editor` },
  { surface: 'admin-publish', path: '/publish-center/dashboards' },
  { surface: 'admin-permission', path: '/permission/functions' },
  { surface: 'admin-audit', path: '/audit/overview' },
];
const portalRoutes = [
  { surface: 'portal-directory', path: '/dashboards' },
  { surface: 'portal-dashboard', path: `/dashboards/${dashboardId}` },
];
const requiredSurfaces = new Set([
  'admin-login',
  ...adminRoutes.map((entry) => entry.surface),
  'portal-login',
  ...portalRoutes.map((entry) => entry.surface),
]);

function absoluteUrl(baseUrl, path) {
  return new URL(path, `${baseUrl.replace(/\/$/, '')}/`).toString();
}

function projectViolation(violation) {
  return {
    id: violation.id,
    impact: violation.impact,
    help: violation.help,
    helpUrl: violation.helpUrl,
    nodes: violation.nodes.map((node) => ({
      target: node.target,
      html: node.html,
      failureSummary: node.failureSummary,
    })),
  };
}

async function scanPage(page, surface, url) {
  const failedResponses = [];
  const recordFailedResponse = (response) => {
    if (response.status() < 400) return;
    const responseUrl = new URL(response.url());
    if (!['localhost', '127.0.0.1'].includes(responseUrl.hostname)) return;
    failedResponses.push({ url: response.url(), status: response.status(), statusText: response.statusText() });
  };
  page.on('response', recordFailedResponse);
  try {
    const response = await page.goto(url, { waitUntil: 'networkidle' });
    assert.ok(response?.ok(), `${surface} 页面请求失败：${response?.status() ?? 'no response'}`);
    await page.locator('#main-content').waitFor({ state: 'visible', timeout: 30_000 });

    const result = await new AxeBuilder({ page }).analyze();
    return {
      surface,
      url: page.url(),
      title: await page.title(),
      violations: result.violations.map(projectViolation),
      incomplete: result.incomplete.map(projectViolation),
      passes: result.passes.length,
      failedResponses,
    };
  } finally {
    page.off('response', recordFailedResponse);
  }
}

async function login(page, baseUrl, account) {
  await page.getByPlaceholder('请输入用户名', { exact: true }).fill(account.username);
  await page.getByPlaceholder('请输入密码', { exact: true }).fill(account.password);
  await Promise.all([
    page.waitForURL((url) => url.pathname !== '/login', { timeout: 30_000 }),
    page.locator('button[type="submit"]').click(),
  ]);
  assert.notEqual(new URL(page.url()).pathname, '/login', `${baseUrl} 登录后仍停留在登录页`);
}

async function scanApplication(browser, input) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const routes = [];
  try {
    routes.push(await scanPage(page, input.loginSurface, absoluteUrl(input.baseUrl, '/login')));
    await login(page, input.baseUrl, input.account);
    for (const route of input.routes) {
      routes.push(await scanPage(page, route.surface, absoluteUrl(input.baseUrl, route.path)));
    }
    return routes;
  } finally {
    await context.close();
  }
}

async function createAuthenticatedPage(browser, baseUrl, account, viewport) {
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  await page.goto(absoluteUrl(baseUrl, '/login'), { waitUntil: 'networkidle' });
  await login(page, baseUrl, account);
  return { context, page };
}

async function verifyPortalDetailFocus(browser) {
  const { context, page } = await createAuthenticatedPage(
    browser,
    portalBaseUrl,
    credentials.portal,
    { width: 1440, height: 900 },
  );
  const detailLabel = '查看品类销售明细';
  try {
    await page.goto(absoluteUrl(portalBaseUrl, `/dashboards/${dashboardId}`), { waitUntil: 'networkidle' });
    const trigger = page.getByRole('button', { name: detailLabel, exact: true });
    assert.equal(await trigger.count(), 1, `${detailLabel} 必须唯一`);
    await trigger.focus();
    await page.keyboard.press('Enter');

    const title = page.locator('#portal-chart-focus-title');
    await title.waitFor({ state: 'visible', timeout: 30_000 });
    await page.waitForFunction(() => document.activeElement?.id === 'portal-chart-focus-title');

    const readingOrder = await page.evaluate(() => [
      document.querySelector('#portal-chart-focus-title'),
      document.querySelector('.portal-chart-detail-summary'),
      document.querySelector('.portal-chart-detail-filters'),
      document.querySelector('.portal-chart-focus-modal__table'),
    ].map((element) => element ? Array.prototype.indexOf.call(document.querySelectorAll('*'), element) : -1));
    const presentOrder = readingOrder.filter((position) => position >= 0);
    assert.deepEqual([...presentOrder].sort((a, b) => a - b), presentOrder, '明细读屏顺序错误');

    await page.getByRole('button', { name: '关闭图表详情', exact: true }).click();
    await title.waitFor({ state: 'detached', timeout: 30_000 });
    await page.waitForFunction(
      (label) => document.activeElement?.getAttribute('aria-label') === label,
      detailLabel,
    );
    return {
      openedTitleFocused: true,
      readingOrder: '标题 -> 结论 -> 筛选范围 -> 数据表',
      triggerFocusRestored: true,
    };
  } finally {
    await context.close();
  }
}

async function verifyPermissionBusinessNames(browser) {
  const { context, page } = await createAuthenticatedPage(
    browser,
    adminBaseUrl,
    credentials.admin,
    { width: 1440, height: 900 },
  );
  try {
    await page.goto(absoluteUrl(adminBaseUrl, '/permission/functions'), { waitUntil: 'networkidle' });
    const combobox = page.getByRole('combobox');
    assert.equal(await combobox.count(), 1, '功能权限页必须只有一个角色选择器');
    const accessibleName = await combobox.getAttribute('aria-label');
    assert.match(String(accessibleName || ''), /角色/, '角色选择器可访问名称必须表达业务对象');
    await combobox.click();
    const dropdown = page.locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden)');
    await dropdown.waitFor({ state: 'visible', timeout: 30_000 });
    const optionLabels = (await dropdown.locator('.ant-select-item-option-content').allTextContents())
      .map((label) => label.trim())
      .filter(Boolean);
    const accessibleOptionLabels = await page.locator('[role="option"]').evaluateAll((options) =>
      options.map((option) => option.getAttribute('aria-label')?.trim()).filter(Boolean),
    );
    assert.ok(optionLabels.length > 0, '角色选择器必须返回业务选项');
    for (const label of optionLabels) {
      assert.doesNotMatch(label, /^[0-9a-f]{8}-[0-9a-f-]{27,}$/i, `角色选项不得使用 UUID：${label}`);
      assert.doesNotMatch(label, /^\d+$/, `角色选项不得只显示内部 ID：${label}`);
    }
    assert.ok(accessibleOptionLabels.length > 0, '角色选择器必须暴露可访问 option');
    for (const label of accessibleOptionLabels) {
      assert.ok(optionLabels.includes(label), `角色 option 可访问名不属于可见业务名称：${label}`);
    }
    return { accessibleName, optionLabels, accessibleOptionLabels };
  } finally {
    await context.close();
  }
}

async function verifyZoomReflow(browser, input) {
  const viewport = { width: 720, height: 450 };
  const { context, page } = await createAuthenticatedPage(
    browser,
    input.baseUrl,
    input.account,
    viewport,
  );
  try {
    await page.goto(absoluteUrl(input.baseUrl, input.path), { waitUntil: 'networkidle' });
    await page.locator('#main-content').waitFor({ state: 'visible', timeout: 30_000 });
    const metrics = await page.evaluate(() => {
      const root = document.documentElement;
      const viewportActions = Array.from(document.querySelectorAll(
        '#main-content button, #main-content a, #main-content input, #main-content [role="combobox"]',
      ))
        .filter((element) => {
          const rect = element.getBoundingClientRect();
          const style = getComputedStyle(element);
          return style.visibility !== 'hidden'
            && style.display !== 'none'
            && rect.width > 0
            && rect.height > 0
            && rect.bottom > 0
            && rect.top < window.innerHeight;
        });
      return {
        clientWidth: root.clientWidth,
        scrollWidth: root.scrollWidth,
        viewportActionCount: viewportActions.length,
        horizontallyClippedActions: viewportActions.filter((element) => {
          const rect = element.getBoundingClientRect();
          return rect.left < -1 || rect.right > window.innerWidth + 1;
        }).map((element) => element.getAttribute('aria-label') || element.textContent?.trim() || element.tagName),
      };
    });
    assert.ok(metrics.scrollWidth <= metrics.clientWidth + 1, `${input.surface} 200% 等效视口出现页面级横向溢出`);
    assert.ok(metrics.viewportActionCount > 0, `${input.surface} 200% 等效视口首屏缺少可用动作`);
    assert.deepEqual(metrics.horizontallyClippedActions, [], `${input.surface} 200% 等效视口动作被横向裁切`);
    await page.screenshot({ path: `${evidenceDir}/${input.screenshot}`, fullPage: false });
    return { ...metrics, viewport, equivalentTo: '1440x900 at 200% layout zoom' };
  } finally {
    await context.close();
  }
}

assert.equal(typeof AxeBuilder, 'function', '@axe-core/playwright 必须可用');

const browser = await chromium.launch({ headless: true });
let routes;
let interactionChecks;
try {
  const adminResults = await scanApplication(browser, {
    baseUrl: adminBaseUrl,
    loginSurface: 'admin-login',
    account: credentials.admin,
    routes: adminRoutes,
  });
  const portalResults = await scanApplication(browser, {
    baseUrl: portalBaseUrl,
    loginSurface: 'portal-login',
    account: credentials.portal,
    routes: portalRoutes,
  });
  routes = [...adminResults, ...portalResults];
  await mkdir(evidenceDir, { recursive: true });
  interactionChecks = {
    portalDetailFocus: await verifyPortalDetailFocus(browser),
    permissionBusinessNames: await verifyPermissionBusinessNames(browser),
    zoom200Equivalent: {
      admin: await verifyZoomReflow(browser, {
        surface: 'admin-permission',
        baseUrl: adminBaseUrl,
        account: credentials.admin,
        path: '/permission/functions',
        screenshot: 'admin-200-percent.png',
      }),
      portal: await verifyZoomReflow(browser, {
        surface: 'portal-dashboard',
        baseUrl: portalBaseUrl,
        account: credentials.portal,
        path: `/dashboards/${dashboardId}`,
        screenshot: 'portal-200-percent.png',
      }),
    },
  };
} finally {
  await browser.close();
}

const summary = { minor: 0, moderate: 0, serious: 0, critical: 0, unknown: 0 };
for (const entry of routes) {
  for (const violation of entry.violations) {
    const impact = violation.impact || 'unknown';
    summary[impact] = (summary[impact] || 0) + 1;
  }
}

const report = {
  generatedAt: new Date().toISOString(),
  browser: 'Playwright fallback (Browser injection unavailable)',
  fallbackReason: 'in-app Browser blocks eval, Function and script injection required by axe',
  viewport: { width: 1440, height: 900 },
  routes,
  summary,
  interactionChecks,
};

await mkdir(dirname(reportPath), { recursive: true });
await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');

const surfaces = new Set(routes.map((entry) => entry.surface));
for (const surface of requiredSurfaces) {
  assert.ok(surfaces.has(surface), `axe 报告缺少必需页面：${surface}`);
}

const blockingViolations = routes.flatMap((entry) =>
  entry.violations
    .filter((violation) => violation.impact === 'serious' || violation.impact === 'critical')
    .map((violation) => ({ surface: entry.surface, ...violation })),
);

assert.deepEqual(
  blockingViolations,
  [],
  `axe serious/critical violations:\n${JSON.stringify(blockingViolations, null, 2)}`,
);
assert.equal(summary.serious, 0, 'summary.serious 必须为 0');
assert.equal(summary.critical, 0, 'summary.critical 必须为 0');

console.log(`product UI accessibility check passed: ${routes.length} routes`);
