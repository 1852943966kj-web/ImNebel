import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { chromium } from "playwright";

const baseUrl = process.env.AI_PROVIDER_CONFIG_URL || "http://127.0.0.1:5192";
const artifactRoot = path.resolve("artifacts/ai-html-m2-02");
await mkdir(artifactRoot, { recursive: true });

const now = "2026-07-15T10:00:00.000Z";
const createSecret = "browser-create-secret-value";
const rotatedSecret = "browser-rotated-secret-value";
const copySecret = "browser-copy-secret-value";
let providerSequence = 1;
let providers = [];
let deniedProviderRequestCount = 0;
const apiRequests = [];
const requestChecks = {
  createSecretWritten: false,
  updateOmittedSecret: false,
  rotateSecretWritten: false,
  copyUsedNewSecret: false,
  deleteCompleted: false,
};
const healthLogs = new Map();
const auditLogs = new Map();

function envelope(data) {
  return { code: 0, message: "success", data, requestId: "m2-02-browser" };
}

function clone(value) {
  return structuredClone(value);
}

function nextProvider(input, overrides = {}) {
  const id = String(providerSequence++);
  return {
    id,
    providerCode: input.providerCode,
    providerName: input.providerName,
    description: input.description ?? null,
    providerType: "openai_compatible",
    baseUrl: input.baseUrl,
    apiPath: input.apiPath || "/chat/completions",
    defaultModel: input.defaultModel,
    authType: input.authType || "bearer",
    authHeaderName: input.authHeaderName ?? null,
    customHeaders: input.customHeaders || {},
    status: "inactive",
    healthStatus: "untested",
    isDefault: false,
    configRevision: "1",
    requestTimeoutMs: input.requestTimeoutMs ?? 30_000,
    maxResponseBytes: input.maxResponseBytes ?? 8 * 1024 * 1024,
    requestsPerMinute: input.requestsPerMinute ?? 60,
    maxConcurrency: input.maxConcurrency ?? 4,
    temperature: input.temperature ?? 0.2,
    maxOutputTokens: input.maxOutputTokens ?? 8192,
    lastHealthCheckedAt: null,
    lastHealthLatencyMs: null,
    hasSecret: true,
    secretVersionNo: 1,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function providerById(providerId) {
  const provider = providers.find((item) => item.id === providerId);
  assert.ok(provider, `missing mocked provider ${providerId}`);
  return provider;
}

function addAudit(provider, actionCode, resultStatus = "success") {
  const logs = auditLogs.get(provider.id) || [];
  logs.unshift({
    id: `audit-${provider.id}-${logs.length + 1}`,
    operatorUserId: "admin-1",
    moduleCode: "ai-provider",
    actionCode,
    objectType: "ai_provider",
    objectId: provider.id,
    objectName: provider.providerName,
    resultStatus,
    requestSnapshot: {},
    createdAt: now,
  });
  auditLogs.set(provider.id, logs);
}

async function fulfillJson(route, data, status = 200) {
  await route.fulfill({
    status,
    contentType: "application/json",
    body: JSON.stringify(
      status < 400
        ? envelope(data)
        : {
            code: status,
            message: "缺少权限：ai-provider:manage",
            data: null,
            requestId: "m2-02-browser",
          },
    ),
  });
}

async function mockApi(route) {
  const request = route.request();
  const url = new URL(request.url());
  const method = request.method();
  const pathName = url.pathname;
  const authorization = request.headers().authorization || "";
  const denied = authorization.includes("ai-provider-denied-token");
  apiRequests.push({ method, pathName, denied });

  if (method === "GET" && pathName === "/api/common/auth/me") {
    return fulfillJson(route, {
      userId: denied ? "admin-denied" : "admin-1",
      userCode: denied ? "denied" : "provider_admin",
      username: denied ? "无配置权限管理员" : "AI 配置管理员",
      deptId: null,
      deptName: null,
      adminLevel: "admin",
      roles: [],
      permissionCodes: denied ? [] : ["ai-provider:manage"],
    });
  }

  if (pathName.startsWith("/api/admin/ai-provider-configs") && denied) {
    deniedProviderRequestCount += 1;
    return fulfillJson(route, null, 403);
  }

  if (method === "GET" && pathName === "/api/admin/ai-provider-configs") {
    return fulfillJson(route, clone(providers));
  }

  if (method === "POST" && pathName === "/api/admin/ai-provider-configs") {
    const body = request.postDataJSON();
    assert.equal(body.apiKey, createSecret);
    requestChecks.createSecretWritten = true;
    const provider = nextProvider(body);
    assert.equal("apiKey" in provider, false);
    providers.push(provider);
    addAudit(provider, "create");
    return fulfillJson(route, clone(provider));
  }

  const match = pathName.match(
    /^\/api\/admin\/ai-provider-configs\/([^/]+)(?:\/(.+))?$/,
  );
  if (!match) {
    return fulfillJson(route, { method, pathName }, 404);
  }
  const providerId = decodeURIComponent(match[1]);
  const operation = match[2] || "";
  const provider = providerById(providerId);

  if (method === "GET" && !operation) {
    return fulfillJson(route, clone(provider));
  }

  if (method === "PUT" && !operation) {
    const body = request.postDataJSON();
    assert.equal("apiKey" in body, false);
    requestChecks.updateOmittedSecret = true;
    Object.assign(provider, body, { updatedAt: now });
    addAudit(provider, "update");
    return fulfillJson(route, clone(provider));
  }

  if (method === "POST" && operation === "test") {
    provider.healthStatus = "healthy";
    provider.lastHealthCheckedAt = now;
    provider.lastHealthLatencyMs = 24;
    const logs = healthLogs.get(provider.id) || [];
    logs.unshift({
      id: `health-${provider.id}-${logs.length + 1}`,
      providerId: provider.id,
      secretVersionId: `secret-${provider.id}-${provider.secretVersionNo}`,
      configRevision: provider.configRevision,
      healthStatus: "healthy",
      errorCode: null,
      httpStatus: 200,
      latencyMs: 24,
      diagnosticJson: {},
      checkedBy: "admin-1",
      createdAt: now,
    });
    healthLogs.set(provider.id, logs);
    addAudit(provider, "test_connection");
    return fulfillJson(route, {
      healthy: true,
      providerId: provider.id,
      latencyMs: 24,
      errorCode: null,
      httpStatus: 200,
      applied: true,
      provider: clone(provider),
    });
  }

  if (method === "PATCH" && operation === "status") {
    const body = request.postDataJSON();
    if (body.status === "active") {
      assert.equal(provider.healthStatus, "healthy");
      provider.status = "active";
      addAudit(provider, "enable");
    } else {
      provider.status = "inactive";
      provider.isDefault = false;
      addAudit(provider, "disable");
    }
    return fulfillJson(route, clone(provider));
  }

  if (method === "POST" && operation === "set-default") {
    assert.equal(provider.status, "active");
    assert.equal(provider.healthStatus, "healthy");
    providers.forEach((item) => {
      item.isDefault = item.id === provider.id;
    });
    addAudit(provider, "set_default");
    return fulfillJson(route, clone(provider));
  }

  if (method === "POST" && operation === "rotate-secret") {
    const body = request.postDataJSON();
    assert.equal(body.apiKey, rotatedSecret);
    requestChecks.rotateSecretWritten = true;
    provider.secretVersionNo += 1;
    provider.configRevision = String(Number(provider.configRevision) + 1);
    provider.status = "inactive";
    provider.healthStatus = "untested";
    provider.isDefault = false;
    provider.lastHealthCheckedAt = null;
    provider.lastHealthLatencyMs = null;
    addAudit(provider, "rotate_secret");
    return fulfillJson(route, clone(provider));
  }

  if (method === "POST" && operation === "copy") {
    const body = request.postDataJSON();
    assert.equal(body.apiKey, copySecret);
    assert.notEqual(body.apiKey, createSecret);
    requestChecks.copyUsedNewSecret = true;
    const copied = nextProvider({
      ...provider,
      providerCode: body.providerCode,
      providerName: body.providerName,
      description: body.description ?? provider.description,
    });
    providers.push(copied);
    addAudit(copied, "copy");
    return fulfillJson(route, clone(copied));
  }

  if (method === "GET" && operation === "health-logs") {
    return fulfillJson(route, clone(healthLogs.get(provider.id) || []));
  }

  if (method === "GET" && operation === "audit-logs") {
    return fulfillJson(route, clone(auditLogs.get(provider.id) || []));
  }

  if (method === "DELETE" && !operation) {
    assert.equal(provider.status, "inactive");
    providers = providers.filter((item) => item.id !== provider.id);
    requestChecks.deleteCompleted = true;
    return fulfillJson(route, {
      id: provider.id,
      providerCode: provider.providerCode,
      providerName: provider.providerName,
    });
  }

  return fulfillJson(route, { method, pathName }, 404);
}

function captureConsoleErrors(page, output) {
  page.on("console", (entry) => {
    if (entry.type() === "error") output.push(entry.text());
  });
  page.on("pageerror", (error) => output.push(error.message));
}

function providerRow(page, providerName) {
  return page
    .locator("tr.ant-table-row")
    .filter({ hasText: providerName })
    .first();
}

async function formInput(modal, label) {
  const item = modal
    .locator(".ant-form-item")
    .filter({ hasText: label })
    .first();
  await item.waitFor({ state: "visible" });
  return item.locator("input, textarea").first();
}

async function openRowAction(page, row, providerName, actionName) {
  await row
    .getByRole("button", { name: `${providerName} 更多操作`, exact: true })
    .click();
  const dropdown = page.locator(".ant-dropdown:visible").last();
  await dropdown.waitFor({ state: "visible" });
  await dropdown.getByText(actionName, { exact: true }).click();
}

const browser = await chromium.launch({ headless: true });
const authorizedErrors = [];
const deniedErrors = [];
let authorizedContext;
let deniedContext;
let activePage;

try {
  authorizedContext = await browser.newContext({
    viewport: { width: 1440, height: 960 },
  });
  await authorizedContext.addInitScript(() => {
    localStorage.setItem("accessToken", "ai-provider-authorized-token");
  });
  const page = await authorizedContext.newPage();
  activePage = page;
  captureConsoleErrors(page, authorizedErrors);
  await page.route("**/api/**", mockApi);

  await page.goto(`${baseUrl}/settings/ai-providers`, {
    waitUntil: "networkidle",
  });
  await page.locator('[data-page-phase="empty"]').waitFor();
  await page
    .locator(".ant-menu-item")
    .filter({ hasText: "AI API 配置" })
    .waitFor();

  await page.getByRole("button", { name: "新增配置", exact: true }).click();
  let modal = page.locator(".ant-modal:visible").last();
  await modal.getByText("新增 AI API 配置", { exact: true }).waitFor();
  await (await formInput(modal, "配置编码")).fill("company_ai");
  await (await formInput(modal, "显示名称")).fill("公司生成服务");
  await (await formInput(modal, "Base URL")).fill("https://api.example.com/v1");
  await (await formInput(modal, "默认模型")).fill("company-model");
  await (await formInput(modal, "API Key")).fill(createSecret);
  await modal.getByRole("button", { name: "保存配置", exact: true }).click();
  await page
    .getByText("配置已创建，请先测试连接", { exact: true })
    .last()
    .waitFor();

  let providerName = "公司生成服务";
  let row = providerRow(page, providerName);
  await row.waitFor();
  assert.equal(await row.getByText("已停用", { exact: true }).count(), 1);
  assert.equal(await row.getByText("未测试", { exact: true }).count(), 1);
  assert.equal(
    await page
      .locator("input")
      .evaluateAll(
        (inputs, forbidden) =>
          inputs.some((input) => input.value === forbidden),
        createSecret,
      ),
    false,
  );

  await row.getByRole("button", { name: "测试", exact: true }).click();
  await page
    .getByText("连接成功，耗时 24ms。请确认后手动启用。", { exact: true })
    .last()
    .waitFor();
  row = providerRow(page, providerName);
  await row.getByText("健康", { exact: true }).waitFor();

  await openRowAction(page, row, providerName, "启用");
  await page.getByText("Provider 已启用", { exact: true }).last().waitFor();
  row = providerRow(page, providerName);
  await row.getByText("已启用", { exact: true }).waitFor();

  await openRowAction(page, row, providerName, "设为默认");
  await page
    .getByText(`${providerName} 已设为默认 Provider`, { exact: true })
    .last()
    .waitFor();
  row = providerRow(page, providerName);
  await row.getByText("默认", { exact: true }).waitFor();

  await row.getByRole("button", { name: "编辑", exact: true }).click();
  modal = page.locator(".ant-modal:visible").last();
  await modal.getByText("编辑 AI API 配置", { exact: true }).waitFor();
  assert.equal(await modal.locator('input[type="password"]').count(), 0);
  assert.equal(
    await modal
      .locator(".ant-form-item")
      .filter({ hasText: /^API Key$/ })
      .count(),
    0,
  );
  providerName = "公司生成服务（主）";
  await (await formInput(modal, "显示名称")).fill(providerName);
  await modal.getByRole("button", { name: "保存配置", exact: true }).click();
  await page.getByText("配置已更新", { exact: true }).last().waitFor();
  row = providerRow(page, providerName);
  await row.waitFor();
  await row.getByText("已启用", { exact: true }).waitFor();

  await openRowAction(page, row, providerName, "轮换密钥");
  modal = page.locator(".ant-modal:visible").last();
  await modal.getByText("轮换 API Key", { exact: true }).waitFor();
  await (await formInput(modal, "新 API Key")).fill(rotatedSecret);
  await (await formInput(modal, "再次确认")).fill(rotatedSecret);
  await modal.getByRole("button", { name: "确认轮换", exact: true }).click();
  await page
    .getByText("密钥已轮换，请重新测试连接", { exact: true })
    .last()
    .waitFor();
  row = providerRow(page, providerName);
  await row.getByText("已停用", { exact: true }).waitFor();
  await row.getByText("未测试", { exact: true }).waitFor();
  await row.getByText("已配置 · v2", { exact: true }).waitFor();
  await page.getByText("未设置", { exact: true }).waitFor();

  await openRowAction(page, row, providerName, "复制配置");
  modal = page.locator(".ant-modal:visible").last();
  await modal.getByText("复制 AI API 配置", { exact: true }).waitFor();
  await modal.getByRole("button", { name: "创建副本", exact: true }).click();
  await modal
    .getByText("请输入副本使用的新 API Key", { exact: true })
    .waitFor();
  await (await formInput(modal, "新 API Key")).fill(copySecret);
  await modal.getByRole("button", { name: "创建副本", exact: true }).click();
  await page
    .getByText("配置副本已创建，请先测试连接", { exact: true })
    .last()
    .waitFor();
  const copiedName = `${providerName} 副本`;
  let copiedRow = providerRow(page, copiedName);
  await copiedRow.waitFor();
  await copiedRow.getByText("已停用", { exact: true }).waitFor();
  await copiedRow.getByText("未测试", { exact: true }).waitFor();

  row = providerRow(page, providerName);
  await row
    .getByRole("button", {
      name: `${providerName} 健康与审计`,
      exact: true,
    })
    .click();
  const drawer = page.locator(".ant-drawer:visible").last();
  await drawer
    .getByText(`${providerName} · 健康与审计`, { exact: true })
    .waitFor();
  await drawer.getByText("连接成功", { exact: true }).waitFor();
  await drawer.getByRole("tab", { name: "配置审计", exact: true }).click();
  await drawer.getByText("轮换密钥", { exact: true }).waitFor();
  await page.screenshot({
    path: path.join(artifactRoot, "m2-02-provider-config-desktop.png"),
    fullPage: true,
  });
  await drawer.locator(".ant-drawer-close").click();
  await page.waitForTimeout(350);
  assert.equal(await page.locator(".ant-drawer-mask:visible").count(), 0);

  copiedRow = providerRow(page, copiedName);
  await openRowAction(page, copiedRow, copiedName, "删除");
  modal = page.locator(".ant-modal:visible").last();
  await modal.getByText(`删除 ${copiedName}？`, { exact: true }).waitFor();
  await modal.getByRole("button", { name: "确认删除", exact: true }).click();
  await page.getByText("配置已删除", { exact: true }).last().waitFor();
  await providerRow(page, copiedName).waitFor({ state: "detached" });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(300);
  const mobileOverflow = await page.evaluate(() => ({
    viewport: window.innerWidth,
    documentWidth: document.documentElement.scrollWidth,
    bodyWidth: document.body.scrollWidth,
  }));
  assert.ok(
    mobileOverflow.documentWidth <= mobileOverflow.viewport + 1,
    `mobile document overflow: ${JSON.stringify(mobileOverflow)}`,
  );
  await page.screenshot({
    path: path.join(artifactRoot, "m2-02-provider-config-mobile.png"),
    fullPage: true,
  });

  deniedContext = await browser.newContext({
    viewport: { width: 1280, height: 800 },
  });
  await deniedContext.addInitScript(() => {
    localStorage.setItem("accessToken", "ai-provider-denied-token");
  });
  const deniedPage = await deniedContext.newPage();
  activePage = deniedPage;
  captureConsoleErrors(deniedPage, deniedErrors);
  await deniedPage.route("**/api/**", mockApi);
  await deniedPage.goto(`${baseUrl}/settings/ai-providers`, {
    waitUntil: "networkidle",
  });
  await deniedPage.waitForURL("**/forbidden");
  await deniedPage.getByText("无法访问此看板", { exact: true }).waitFor();
  assert.equal(
    await deniedPage
      .locator(".ant-menu-item")
      .filter({ hasText: "AI API 配置" })
      .count(),
    0,
  );
  assert.equal(deniedProviderRequestCount, 0);
  await deniedPage.screenshot({
    path: path.join(artifactRoot, "m2-02-provider-config-forbidden.png"),
    fullPage: true,
  });

  assert.deepEqual(requestChecks, {
    createSecretWritten: true,
    updateOmittedSecret: true,
    rotateSecretWritten: true,
    copyUsedNewSecret: true,
    deleteCompleted: true,
  });
  assert.deepEqual(authorizedErrors, []);
  assert.deepEqual(deniedErrors, []);

  const summary = {
    lifecycle: [
      "create",
      "test-healthy",
      "enable",
      "set-default",
      "edit-without-secret-readback",
      "rotate-and-reset",
      "copy-with-new-secret",
      "health-and-audit",
      "delete-inactive-copy",
    ],
    permissions: {
      authorizedMenuVisible: true,
      unauthorizedMenuHidden: true,
      unauthorizedDirectRoute: "403",
      unauthorizedProviderRequests: deniedProviderRequestCount,
    },
    secrets: requestChecks,
    mobileOverflow,
    consoleErrors: authorizedErrors.length + deniedErrors.length,
  };
  await writeFile(
    path.join(artifactRoot, "browser-summary.json"),
    `${JSON.stringify(summary, null, 2)}\n`,
    "utf8",
  );
  console.log(JSON.stringify(summary));
} catch (error) {
  const diagnostic = {
    url: activePage?.url() || "",
    pagePhase:
      (await activePage
        ?.locator("[data-page-phase]")
        .first()
        .getAttribute("data-page-phase")
        .catch(() => null)) || null,
    bodyText:
      (
        await activePage
          ?.locator("body")
          .innerText()
          .catch(() => "")
      )?.slice(0, 4_000) || "",
    apiRequests,
    authorizedErrors,
    deniedErrors,
  };
  await activePage
    ?.screenshot({
      path: path.join(artifactRoot, "m2-02-provider-config-failure.png"),
      fullPage: true,
    })
    .catch(() => undefined);
  await writeFile(
    path.join(artifactRoot, "browser-failure.json"),
    `${JSON.stringify(diagnostic, null, 2)}\n`,
    "utf8",
  );
  console.error(JSON.stringify(diagnostic, null, 2));
  throw error;
} finally {
  await deniedContext?.close();
  await authorizedContext?.close();
  await browser.close();
}
