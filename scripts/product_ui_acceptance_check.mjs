import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import pg from 'pg';

const adminBaseUrl = process.env.PRODUCT_UI_ADMIN_URL || 'http://localhost:5173';
const portalBaseUrl = process.env.PRODUCT_UI_PORTAL_URL || 'http://localhost:5174';
const dashboardId = process.env.PRODUCT_UI_DASHBOARD_ID || '20';
const allowMutations = process.env.PRODUCT_UI_ALLOW_MUTATIONS === '1';
const artifactDir = 'artifacts/product-ui-remediation/final';
const reportPath = `${artifactDir}/visual-contract.json`;
const credentials = {
  admin: {
    username: process.env.PRODUCT_UI_ADMIN_USERNAME?.trim() || 'admin',
    password: process.env.PRODUCT_UI_ADMIN_PASSWORD?.trim() || 'admin123',
  },
  portal: await resolvePortalCredentials(),
};
const viewports = [
  { width: 1440, height: 900 },
  { width: 1366, height: 768 },
  { width: 1024, height: 640 },
];
const roleFlows = [
  { role: 'producer', application: 'admin', paths: ['/workspace', '/data-center', '/analysis/tables', '/dashboard-center/dashboards', `/dashboard-center/dashboards/${dashboardId}/editor`, '/publish-center/dashboards', '/audit/overview'] },
  { role: 'viewer', application: 'portal', paths: [`/dashboards/${dashboardId}`, '/dashboards', '/favorites', '/recent'] },
  { role: 'administrator', application: 'admin', paths: ['/permission/functions', '/permission/dashboard-access', '/permission/data-rules', '/permission/field-rules', '/permission/data-rules/preview', '/audit/overview'] },
];

function url(baseUrl, path) {
  return new URL(path, `${baseUrl.replace(/\/$/, '')}/`).toString();
}

async function resolvePortalCredentials() {
  const username = process.env.PRODUCT_UI_PORTAL_USERNAME?.trim();
  const password = process.env.PRODUCT_UI_PORTAL_PASSWORD?.trim();
  if (username && password) return { username, password };

  const databaseUrl = await readDatabaseUrl();
  if (databaseUrl) {
    const discovered = await discoverPortalCredential(databaseUrl, username);
    if (discovered) return discovered;
  }

  assert.ok(username, 'missing PRODUCT_UI_PORTAL_USERNAME and no authorized portal account could be discovered');
  assert.ok(password, 'missing PRODUCT_UI_PORTAL_PASSWORD and no initial password could be discovered for the portal account');
  return { username, password };
}

async function readDatabaseUrl() {
  if (process.env.DATABASE_URL?.trim()) return process.env.DATABASE_URL.trim();
  try {
    const envText = await readFile('.env', 'utf8');
    const match = envText.match(/^DATABASE_URL=(.+)$/m);
    return match?.[1]?.trim() || null;
  } catch {
    return null;
  }
}

async function discoverPortalCredential(databaseUrl, preferredUsername) {
  const client = new pg.Client({ connectionString: databaseUrl });
  try {
    await client.connect();
    const params = [dashboardId];
    const preferredFilter = preferredUsername ? 'and u.user_code = $2' : '';
    if (preferredUsername) params.push(preferredUsername);
    const result = await client.query(
      `
        select u.user_code, u.initial_password
        from sys_user u
        where u.status = 'active'
          and coalesce(u.initial_password, '') <> ''
          ${preferredFilter}
          and exists (
            select 1
            from auth_dashboard_access_rule ar
            where ar.dashboard_id = $1
              and ar.status = 'active'
              and (
                ar.subject_type in ('all', '*')
                or (ar.subject_type = 'user' and ar.subject_id = u.id::text)
                or (
                  ar.subject_type = 'role'
                  and exists (
                    select 1
                    from sys_user_role_rel urr
                    where urr.user_id = u.id
                      and urr.role_id::text = ar.subject_id
                  )
                )
                or (
                  ar.subject_type in ('dept', 'department')
                  and u.dept_id::text = ar.subject_id
                )
              )
          )
        order by u.id::bigint asc
        limit 1
      `,
      params,
    );
    const row = result.rows[0];
    if (!row) return null;
    return { username: row.user_code, password: row.initial_password };
  } catch {
    return null;
  } finally {
    await client.end().catch(() => undefined);
  }
}

async function login(page, baseUrl, account, label = 'account') {
  await page.goto(url(baseUrl, '/login'), { waitUntil: 'networkidle' });
  await submitLogin(page, account, label);
}

async function submitLogin(page, account, label, expectedPath) {
  await page.getByPlaceholder('请输入用户名', { exact: true }).fill(account.username);
  await page.getByPlaceholder('请输入密码', { exact: true }).fill(account.password);
  await page.locator('button[type="submit"]').click();
  try {
    await page.waitForFunction(
      (expected) => {
        const pathReady = expected
          ? window.location.pathname === expected
          : window.location.pathname !== '/login';
        const loginError = document.querySelector('.ant-message-notice-content, .ant-alert-message, .ant-form-item-explain-error');
        return pathReady || Boolean(loginError?.textContent?.trim());
      },
      expectedPath || null,
      { timeout: 30_000 },
    );
  } catch (error) {
    throw new Error(`login timeout for ${label}: ${JSON.stringify(await loginDiagnostics(page))}`);
  }

  const currentPath = new URL(page.url()).pathname;
  if ((expectedPath && currentPath !== expectedPath) || (!expectedPath && currentPath === '/login')) {
    throw new Error(`login failed for ${label}: ${JSON.stringify(await loginDiagnostics(page))}`);
  }
}

async function loginDiagnostics(page) {
  return page.evaluate(() => ({
    url: location.href,
    title: document.title,
    visibleText: document.body.innerText.replace(/\s+/g, ' ').trim().slice(0, 600),
    messages: Array.from(document.querySelectorAll('.ant-message-notice-content, .ant-alert-message, .ant-form-item-explain-error'))
      .map((element) => element.textContent?.trim())
      .filter(Boolean),
  }));
}

function observe(page) {
  const failedResponses = [];
  const consoleMessages = [];
  page.on('response', (response) => {
    if (response.status() >= 400 && ['localhost', '127.0.0.1'].includes(new URL(response.url()).hostname)) {
      failedResponses.push({ url: response.url(), status: response.status() });
    }
  });
  page.on('console', (message) => {
    if (['error', 'warning'].includes(message.type())) consoleMessages.push({ type: message.type(), text: message.text() });
  });
  return { failedResponses, consoleMessages };
}

async function inspectPage(page, path) {
  await page.goto(path, { waitUntil: 'networkidle' });
  await page.locator('#main-content').waitFor({ state: 'visible', timeout: 30_000 });
  return page.evaluate(() => {
    const root = document.documentElement;
    const visibleActions = Array.from(document.querySelectorAll('#main-content button, #main-content a, #main-content input, #main-content [role="combobox"]'))
      .filter((element) => {
        const rect = element.getBoundingClientRect();
        const style = getComputedStyle(element);
        return style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 0 && rect.height > 0;
      });
    return {
      title: document.title,
      meaningfulText: (document.querySelector('#main-content')?.textContent || '').trim().slice(0, 120),
      scrollWidth: root.scrollWidth,
      clientWidth: root.clientWidth,
      clippedActions: visibleActions.filter((element) => {
        const rect = element.getBoundingClientRect();
        return rect.left < -1 || rect.right > window.innerWidth + 1;
      }).map((element) => element.getAttribute('aria-label') || element.textContent?.trim() || element.tagName),
    };
  });
}

async function exerciseViewerDashboard(page, interactionState) {
  const evidence = {
    twoPageRead: false,
    singlePageReadable: false,
    detailOpenedByKeyboard: false,
    focusRestored: false,
    favoriteToggled: false,
    favoriteRestored: false,
  };
  const nextPage = page.getByRole('button', { name: '下一页', exact: true });
  if (await nextPage.count() > 0) {
    await nextPage.click();
    await page.getByText(/分页\s+2\/\d+/, { exact: false }).waitFor({ state: 'visible', timeout: 30_000 });
    await page.getByRole('button', { name: '上一页', exact: true }).click();
    await page.getByText(/分页\s+1\/\d+/, { exact: false }).waitFor({ state: 'visible', timeout: 30_000 });
    evidence.twoPageRead = true;
  } else {
    await page.locator('[data-component-id], .portal-widget-card').first().waitFor({ state: 'visible', timeout: 30_000 });
    evidence.singlePageReadable = true;
  }

  const trigger = page.getByRole('button', { name: /^查看.+明细$/ }).first();
  assert.equal(await trigger.count(), 1, 'viewer dashboard must expose a chart detail action');
  const triggerLabel = await trigger.getAttribute('aria-label');
  await trigger.focus();
  await page.keyboard.press('Enter');
  await page.locator('#portal-chart-focus-title').waitFor({ state: 'visible', timeout: 30_000 });
  evidence.detailOpenedByKeyboard = true;
  await page.getByRole('button', { name: '关闭图表详情', exact: true }).click();
  await page.locator('#portal-chart-focus-title').waitFor({ state: 'hidden', timeout: 30_000 });
  await page.waitForFunction(
    (label) => document.activeElement?.getAttribute('aria-label') === label,
    triggerLabel,
    { timeout: 30_000 },
  );
  assert.equal(await trigger.evaluate((element) => document.activeElement === element), true, 'chart detail must restore focus');
  evidence.focusRestored = true;

  if (!allowMutations) return evidence;

  const favorite = page.getByRole('button', { name: '收藏', exact: true });
  const activeFavorite = page.getByRole('button', { name: '已收藏', exact: true });
  const initiallyFavorite = await activeFavorite.count() === 1;
  interactionState.initiallyFavorite = initiallyFavorite;
  if (initiallyFavorite) {
    await activeFavorite.click();
    await favorite.waitFor({ state: 'visible', timeout: 30_000 });
  }
  await favorite.click();
  await activeFavorite.waitFor({ state: 'visible', timeout: 30_000 });
  evidence.favoriteToggled = true;
  return evidence;
}

async function restoreViewerFavorite(page, baseUrl, interactionState) {
  if (interactionState.initiallyFavorite === undefined) return;
  await page.goto(url(baseUrl, `/dashboards/${dashboardId}`), { waitUntil: 'networkidle' });
  const favorite = page.getByRole('button', { name: '收藏', exact: true });
  const activeFavorite = page.getByRole('button', { name: '已收藏', exact: true });
  const currentlyFavorite = await activeFavorite.count() === 1;
  assert.ok(currentlyFavorite || await favorite.count() === 1, 'viewer favorite cleanup must find the toggle');
  if (currentlyFavorite === interactionState.initiallyFavorite) return;
  if (currentlyFavorite) {
    await activeFavorite.click();
    await favorite.waitFor({ state: 'visible', timeout: 30_000 });
  } else {
    await favorite.click();
    await activeFavorite.waitFor({ state: 'visible', timeout: 30_000 });
  }
}

async function runRoleFlow(browser, flow) {
  const baseUrl = flow.application === 'admin' ? adminBaseUrl : portalBaseUrl;
  const account = flow.application === 'admin' ? credentials.admin : credentials.portal;
  const context = await browser.newContext({ viewport: viewports[0] });
  const page = await context.newPage();
  const telemetry = observe(page);
  let viewerInteractionState;
  let viewerInteractionEvidence;
  try {
    if (flow.role === 'viewer') {
      await page.goto(url(baseUrl, flow.paths[0]), { waitUntil: 'networkidle' });
      assert.equal(new URL(page.url()).pathname, '/login', 'viewer deep link must redirect to login');
      await submitLogin(page, account, `${flow.role}:${flow.application}`, `/dashboards/${dashboardId}`);
    } else {
      await login(page, baseUrl, account, `${flow.role}:${flow.application}`);
    }
    const pages = [];
    for (const path of flow.paths) {
      const pageResult = await inspectPage(page, url(baseUrl, path));
      assert.ok(pageResult.meaningfulText, `${flow.role} ${path} is blank`);
      pages.push({ path, ...pageResult });
      if (flow.role === 'viewer' && path === flow.paths[0]) {
        viewerInteractionState = { initiallyFavorite: undefined };
        viewerInteractionEvidence = await exerciseViewerDashboard(page, viewerInteractionState);
      }
      if (flow.role === 'viewer' && path === '/favorites' && allowMutations) {
        assert.match(pageResult.meaningfulText, /天猫销售看板/, 'favorite path must show the toggled dashboard');
      }
    }
    if (viewerInteractionState?.initiallyFavorite !== undefined) {
      await restoreViewerFavorite(page, baseUrl, viewerInteractionState);
      viewerInteractionEvidence.favoriteRestored = true;
      viewerInteractionState = undefined;
    }
    assert.equal(
      telemetry.failedResponses.length,
      0,
      `${flow.role} has failed responses: ${JSON.stringify(telemetry.failedResponses)}`,
    );
    assert.equal(
      telemetry.consoleMessages.length,
      0,
      `${flow.role} has console errors or warnings: ${JSON.stringify(telemetry.consoleMessages)}`,
    );
    return { ...flow, mutationsEnabled: allowMutations, interactions: viewerInteractionEvidence, pages, ...telemetry };
  } finally {
    if (viewerInteractionState?.initiallyFavorite !== undefined) {
      await restoreViewerFavorite(page, baseUrl, viewerInteractionState);
    }
    await context.close();
  }
}

async function runVisual(browser, application, viewport) {
  const baseUrl = application === 'admin' ? adminBaseUrl : portalBaseUrl;
  const account = application === 'admin' ? credentials.admin : credentials.portal;
  const path = application === 'admin' ? '/workspace' : `/dashboards/${dashboardId}`;
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  const telemetry = observe(page);
  try {
    await login(page, baseUrl, account, `${application}:${viewport.width}x${viewport.height}`);
    const metrics = await inspectPage(page, url(baseUrl, path));
    const filename = `${application}-${viewport.width}x${viewport.height}.png`;
    await page.screenshot({ path: `${artifactDir}/${filename}`, fullPage: false });
    assert.ok(metrics.meaningfulText, `${application} ${viewport.width}x${viewport.height} is blank`);
    assert.ok(metrics.scrollWidth <= metrics.clientWidth + 1, `${application} ${viewport.width}x${viewport.height} overflows`);
    assert.deepEqual(metrics.clippedActions, [], `${application} ${viewport.width}x${viewport.height} clips actions`);
    assert.deepEqual(telemetry.failedResponses, [], `${application} ${viewport.width}x${viewport.height} failed responses`);
    assert.deepEqual(telemetry.consoleMessages, [], `${application} ${viewport.width}x${viewport.height} console health`);
    return { application, viewport, path, screenshot: filename, ...metrics, ...telemetry };
  } finally {
    await context.close();
  }
}

await mkdir(artifactDir, { recursive: true });
const browser = await chromium.launch({ headless: true });
let roles;
let visuals;
try {
  roles = [];
  for (const flow of roleFlows) roles.push(await runRoleFlow(browser, flow));
  visuals = [];
  for (const viewport of viewports) {
    visuals.push(await runVisual(browser, 'admin', viewport));
    visuals.push(await runVisual(browser, 'portal', viewport));
  }
} finally {
  await browser.close();
}

await writeFile(reportPath, `${JSON.stringify({ generatedAt: new Date().toISOString(), roles, visuals }, null, 2)}\n`, 'utf8');
console.log(`product UI acceptance check passed: ${roles.length} roles, ${visuals.length} visual states`);
