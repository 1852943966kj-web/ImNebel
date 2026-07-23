import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  computeAiHtmlEditIndexFingerprint,
  computeAiHtmlLocalPatchProposalFingerprint,
  validateAiHtmlEditSessionDescriptor,
  validateAiHtmlLocalPatchTaskDescriptor,
} from "@sanqingqi/schemas";
import { chromium } from "playwright";

const baseUrl = process.env.AI_HTML_LOCAL_PATCH_URL || "http://127.0.0.1:5195";
const artifactRoot = path.resolve("artifacts/ai-html-m3-02");
await mkdir(artifactRoot, { recursive: true });

const now = "2026-07-16T10:00:00.000Z";
const finishedAt = "2026-07-16T10:00:01.000Z";
const sha = (character) => `sha256:${character.repeat(64)}`;
const blockSelector = (blockId) => `[data-ai-block-id="${blockId}"]`;
const editSelector = (blockId, editKey) =>
  `${blockSelector(blockId)} [data-ai-edit-key="${editKey}"]`;

function rootNode(blockId, tagName) {
  return {
    nodeId: `block:${blockId}`,
    role: "block_root",
    blockId,
    editKey: null,
    scope: "root",
    selector: blockSelector(blockId),
    tagName,
    textPreview: null,
  };
}

function textNode(blockId, editKey, tagName, textPreview) {
  return {
    nodeId: `edit:${blockId}:${editKey}`,
    role: "text",
    blockId,
    editKey,
    scope: "descendant",
    selector: editSelector(blockId, editKey),
    tagName,
    textPreview,
  };
}

function editSession() {
  const blocks = [
    {
      blockId: "dashboard",
      label: "销售驾驶舱",
      kind: "section",
      selector: blockSelector("dashboard"),
      parentBlockId: null,
      childBlockIds: ["trend", "filter"],
      depth: 0,
      order: 0,
      editableNodes: [
        rootNode("dashboard", "main"),
        textNode("dashboard", "title", "h1", "销售驾驶舱"),
      ],
      dependencies: {
        queryIds: [],
        fieldCodes: [],
        sourceActionIds: [],
        targetActionIds: [],
        linkedBlockIds: [],
      },
    },
    {
      blockId: "trend",
      label: "月度趋势",
      kind: "visualization",
      selector: blockSelector("trend"),
      parentBlockId: "dashboard",
      childBlockIds: [],
      depth: 1,
      order: 1,
      editableNodes: [
        rootNode("trend", "section"),
        textNode("trend", "title", "h2", "月度趋势"),
        textNode("trend", "subtitle", "span", "近十二个月"),
      ],
      dependencies: {
        queryIds: ["monthly_sales"],
        fieldCodes: ["order_month", "sales_amount"],
        sourceActionIds: ["refresh_trend"],
        targetActionIds: ["refresh_trend"],
        linkedBlockIds: [],
      },
    },
    {
      blockId: "filter",
      label: "区域筛选",
      kind: "filter",
      selector: blockSelector("filter"),
      parentBlockId: "dashboard",
      childBlockIds: [],
      depth: 1,
      order: 2,
      editableNodes: [
        rootNode("filter", "aside"),
        textNode("filter", "label", "label", "区域"),
      ],
      dependencies: {
        queryIds: [],
        fieldCodes: ["region"],
        sourceActionIds: ["filter_region"],
        targetActionIds: [],
        linkedBlockIds: ["trend"],
      },
    },
  ];
  const descriptor = {
    schemaVersion: 1,
    mode: "edit_index",
    publishable: false,
    asset: {
      source: "secure_asset_version",
      assetId: "42",
      assetName: "销售经营驾驶舱",
      assetStatus: "editable",
      assetVersionId: "88",
      assetVersionNo: 1,
      isCurrentVersion: true,
      semanticModelVersionId: "12",
      artifactVersion: "candidate-1",
      bundleFingerprint: sha("a"),
    },
    dashboard: {
      dashboardId: "sales_dashboard",
      viewport: { width: 1440, height: 900, responsive: true },
      refreshPolicy: { mode: "on_open" },
    },
    document: {
      html: [
        '<main data-ai-block-id="dashboard">',
        '  <h1 data-ai-edit-key="title">销售驾驶舱</h1>',
        '  <section data-ai-block-id="trend">',
        '    <h2 data-ai-edit-key="title">月度趋势</h2>',
        '    <span data-ai-edit-key="subtitle">近十二个月</span>',
        "  </section>",
        '  <aside data-ai-block-id="filter"><label data-ai-edit-key="label">区域</label></aside>',
        "</main>",
      ].join("\n"),
      styles: [
        "body { margin: 0; padding: 24px; color: #203039; background: #eef2f0; font-family: sans-serif; }",
        "main { display: grid; gap: 14px; }",
        "section, aside { min-height: 160px; padding: 18px; border: 1px solid #cfd9d5; background: #fff; }",
      ].join("\n"),
      trustedScript: "(() => {})();",
    },
    blocks,
    blockTree: [
      {
        blockId: "dashboard",
        children: [
          { blockId: "trend", children: [] },
          { blockId: "filter", children: [] },
        ],
      },
    ],
    queryDependencies: [
      {
        queryId: "monthly_sales",
        blockIds: ["trend"],
        source: "orders",
        fieldCodes: ["order_month", "sales_amount"],
        measureAliases: ["sales"],
      },
    ],
    interactionDependencies: [
      {
        actionId: "filter_region",
        operation: "set_filter",
        sourceBlockId: "filter",
        targetBlockIds: ["trend"],
        queryId: null,
        field: "region",
      },
      {
        actionId: "refresh_trend",
        operation: "refresh_query",
        sourceBlockId: "trend",
        targetBlockIds: ["trend"],
        queryId: "monthly_sales",
        field: null,
      },
    ],
    diagnostics: {
      blockCount: 3,
      rootBlockCount: 1,
      editableNodeCount: blocks.reduce(
        (total, block) => total + block.editableNodes.length,
        0,
      ),
      queryCount: 1,
      interactionCount: 2,
      rebuiltFromAssetVersion: true,
    },
    indexFingerprint: "",
  };
  descriptor.indexFingerprint = computeAiHtmlEditIndexFingerprint(descriptor);
  const validation = validateAiHtmlEditSessionDescriptor(descriptor);
  assert.equal(
    validation.ok,
    true,
    validation.ok ? undefined : JSON.stringify(validation.issues.slice(0, 5)),
  );
  return descriptor;
}

const session = editSession();
const contextFingerprint = sha("c");
const taskKinds = new Map();
const pollCounts = new Map();
const taskRequests = [];
let taskSequence = 90;

function proposal(kind) {
  const protectedChanges =
    kind === "protected"
      ? [
          {
            kind: "query_binding",
            operation: "remove",
            queryId: "monthly_sales",
            targetQueryId: null,
          },
        ]
      : [];
  const value = {
    schemaVersion: 1,
    mode: "local_patch_proposal",
    publishable: false,
    source: {
      assetId: "42",
      assetVersionId: "88",
      bundleFingerprint: sha("a"),
      editIndexFingerprint: session.indexFingerprint,
      blockId: "trend",
      nodeId: "edit:trend:title",
      contextFingerprint,
    },
    patch: {
      schemaVersion: 1,
      blockId: "trend",
      textChanges:
        kind === "safe" ? [{ editKey: "title", text: "营收增长趋势" }] : [],
      styleDeclarations:
        kind === "safe"
          ? [
              { property: "background-color", value: "#eef7f3" },
              { property: "border-color", value: "#79ae9c" },
            ]
          : [],
      protectedChanges,
    },
    impact: {
      applicable: protectedChanges.length === 0,
      changedFiles: kind === "safe" ? ["html", "styles"] : [],
      changedBlockIds: ["trend"],
      queryBindings:
        protectedChanges.length > 0 ? "confirmation_required" : "unchanged",
      requiresExplicitConfirmation: protectedChanges.length > 0,
    },
    patchFingerprint: "",
  };
  value.patchFingerprint = computeAiHtmlLocalPatchProposalFingerprint(value);
  return value;
}

function taskView(id, status, kind, promptLength) {
  const succeededProposal = status === "succeeded" ? proposal(kind) : null;
  const value = {
    schemaVersion: 1,
    taskType: "local_patch",
    id,
    status,
    progressPercent:
      status === "queued" ? 0 : status === "succeeded" ? 100 : 35,
    totalTimeoutMs: 120000,
    source: {
      assetId: "42",
      assetVersionId: "88",
      bundleFingerprint: sha("a"),
      editIndexFingerprint: session.indexFingerprint,
      blockId: "trend",
      nodeId: "edit:trend:title",
      contextFingerprint,
      contextByteLength: 1024,
    },
    provider: {
      id: "7",
      model: "gpt-local-patch",
      configRevision: "3",
      requestId: status === "succeeded" ? `request-${id}` : null,
      finishReason: status === "succeeded" ? "stop" : null,
    },
    prompt: {
      fingerprint: sha("d"),
      length: promptLength,
      templateVersion: "ai-html-local-patch.v1",
    },
    usage: {
      promptTokens: status === "succeeded" ? 40 : 0,
      completionTokens: status === "succeeded" ? 20 : 0,
      totalTokens: status === "succeeded" ? 60 : 0,
      providerLatencyMs: status === "succeeded" ? 320 : null,
      totalLatencyMs: status === "queued" ? null : 800,
    },
    error:
      status === "failed"
        ? {
            code: "AI_HTML_LOCAL_PATCH_SOURCE_CHANGED",
            category: "conflict",
            retryable: false,
          }
        : null,
    proposal: succeededProposal,
    patchFingerprint: succeededProposal?.patchFingerprint ?? null,
    cancelRequestedAt: null,
    startedAt: status === "queued" ? null : now,
    finishedAt:
      status === "succeeded" || status === "failed" ? finishedAt : null,
    createdAt: now,
  };
  const validation = validateAiHtmlLocalPatchTaskDescriptor(value);
  assert.equal(
    validation.ok,
    true,
    validation.ok ? undefined : JSON.stringify(validation.issues.slice(0, 5)),
  );
  return value;
}

const provider = {
  id: "7",
  providerCode: "local_patch_provider",
  providerName: "局部调整模型",
  description: null,
  providerType: "openai_compatible",
  baseUrl: "https://api.example.com/v1",
  apiPath: "/chat/completions",
  defaultModel: "gpt-local-patch",
  authType: "bearer",
  authHeaderName: null,
  customHeaders: {},
  status: "active",
  healthStatus: "healthy",
  isDefault: true,
  configRevision: "3",
  requestTimeoutMs: 120000,
  maxResponseBytes: 8388608,
  requestsPerMinute: 60,
  maxConcurrency: 4,
  temperature: 0.2,
  maxOutputTokens: 4096,
  lastHealthCheckedAt: now,
  lastHealthLatencyMs: 120,
  hasSecret: true,
  secretVersionNo: 2,
  createdAt: now,
  updatedAt: now,
};

function envelope(data) {
  return { code: 0, message: "success", data, requestId: "m3-02-browser" };
}

async function fulfill(route, data, status = 200) {
  await route.fulfill({
    status,
    contentType: "application/json",
    body: JSON.stringify(status < 400 ? envelope(data) : data),
  });
}

const consoleErrors = [];
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({
  viewport: { width: 1440, height: 960 },
});
await context.addInitScript(() => {
  if (window.top === window) localStorage.setItem("accessToken", "m3-02-token");
});
const page = await context.newPage();
page.on("console", (entry) => {
  if (entry.type() === "error") consoleErrors.push(entry.text());
});
page.on("pageerror", (error) => consoleErrors.push(error.message));

await page.route("**/api/**", async (route) => {
  const request = route.request();
  const url = new URL(request.url());
  const method = request.method();
  if (method === "GET" && url.pathname === "/api/common/auth/me") {
    return fulfill(route, {
      userId: "1",
      userCode: "builder",
      username: "仪表盘构建者",
      deptId: null,
      deptName: null,
      adminLevel: "builder",
      roles: [],
      permissionCodes: ["dashboard:create", "dataset:view"],
    });
  }
  if (
    method === "GET" &&
    url.pathname === "/api/admin/ai-html-assets/42/edit-session"
  ) {
    return fulfill(route, session);
  }
  if (method === "GET" && url.pathname === "/api/admin/ai-provider-configs") {
    return fulfill(route, [provider]);
  }
  if (
    method === "POST" &&
    url.pathname === "/api/admin/ai-html-assets/42/local-patch-tasks"
  ) {
    const body = request.postDataJSON();
    assert.equal(body.assetVersionId, "88");
    assert.equal(body.bundleFingerprint, sha("a"));
    assert.equal(body.editIndexFingerprint, session.indexFingerprint);
    assert.equal(body.blockId, "trend");
    assert.equal(body.nodeId, "edit:trend:title");
    assert.equal(body.providerId, "7");
    const kind = body.prompt.includes("查询")
      ? "protected"
      : body.prompt.includes("漂移")
        ? "drift"
        : "safe";
    const id = String(++taskSequence);
    taskKinds.set(id, { kind, promptLength: body.prompt.length });
    pollCounts.set(id, 0);
    taskRequests.push({ id, kind, body });
    return fulfill(route, taskView(id, "queued", kind, body.prompt.length));
  }
  const taskMatch = url.pathname.match(
    /^\/api\/admin\/ai-html-assets\/42\/local-patch-tasks\/([1-9][0-9]*)$/,
  );
  if (method === "GET" && taskMatch) {
    const id = taskMatch[1];
    const metadata = taskKinds.get(id);
    assert.ok(metadata, `missing task metadata for ${id}`);
    const pollCount = (pollCounts.get(id) || 0) + 1;
    pollCounts.set(id, pollCount);
    const status =
      pollCount === 1
        ? "running"
        : metadata.kind === "drift"
          ? "failed"
          : "succeeded";
    return fulfill(
      route,
      taskView(id, status, metadata.kind, metadata.promptLength),
    );
  }
  return fulfill(
    route,
    {
      code: 404,
      message: "mock route missing",
      data: { method, path: url.pathname },
      requestId: "m3-02-browser",
    },
    404,
  );
});

try {
  await page.goto(`${baseUrl}/ai-html/assets/42/edit`, {
    waitUntil: "networkidle",
  });
  await page.locator('[data-testid="ai-html-local-patch-panel"]').waitFor();
  await page.locator(".runtime-dot--ready").waitFor();

  await page.locator('[data-block-id="trend"]').click();
  await page.locator('[data-node-id="edit:trend:title"]').click();
  await page
    .locator('[data-testid="ai-html-local-patch-prompt"]')
    .fill("标题改为营收增长趋势，背景改为浅绿色");
  await page.locator('[data-testid="ai-html-local-patch-create"]').click();
  await page.getByText("已生成", { exact: true }).waitFor();
  assert.equal(pollCounts.get("91"), 2);

  let frame = page.frameLocator('[data-testid="ai-html-sandbox-frame"]');
  assert.equal(
    await frame.locator('[data-ai-block-id="trend"] h2').textContent(),
    "月度趋势",
  );
  await page.locator('[data-testid="ai-html-local-patch-apply"]').click();
  await page.getByText("本地预览", { exact: true }).first().waitFor();
  frame = page.frameLocator('[data-testid="ai-html-sandbox-frame"]');
  await frame.getByText("营收增长趋势", { exact: true }).waitFor();
  assert.equal(
    await frame.locator('[data-ai-block-id="filter"] label').textContent(),
    "区域",
  );
  const trendBackground = await frame
    .locator('[data-ai-block-id="trend"]')
    .evaluate((element) => getComputedStyle(element).backgroundColor);
  assert.equal(trendBackground, "rgb(238, 247, 243)");

  await page
    .locator('[data-testid="ai-html-local-patch-prompt"]')
    .fill("删除月度销售查询绑定");
  await page.locator('[data-testid="ai-html-local-patch-create"]').click();
  await page.locator('[data-testid="ai-html-local-patch-protected"]').waitFor();
  assert.equal(
    await page
      .locator('[data-testid="ai-html-local-patch-apply"]')
      .isDisabled(),
    true,
  );
  frame = page.frameLocator('[data-testid="ai-html-sandbox-frame"]');
  assert.equal(
    await frame.locator('[data-ai-block-id="trend"] h2').textContent(),
    "月度趋势",
  );

  await page
    .locator('[data-testid="ai-html-local-patch-prompt"]')
    .fill("模拟正式版本漂移");
  await page.locator('[data-testid="ai-html-local-patch-create"]').click();
  await page.getByText("正式版本已变化，请重新生成", { exact: true }).waitFor();

  await page.screenshot({
    path: path.join(artifactRoot, "m3-02-local-patch-desktop.png"),
    fullPage: true,
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(250);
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
    path: path.join(artifactRoot, "m3-02-local-patch-mobile.png"),
    fullPage: true,
  });

  const evidence = {
    providerSelected: taskRequests.every(
      (item) => item.body.providerId === "7",
    ),
    selectedScope: taskRequests.every(
      (item) =>
        item.body.blockId === "trend" &&
        item.body.nodeId === "edit:trend:title",
    ),
    lifecyclePolled: pollCounts.get("91") === 2,
    safePreviewApplied: true,
    unaffectedBlockPreserved: true,
    protectedQueryChangeBlocked: true,
    sourceDriftDisplayed: true,
    mobileOverflow,
    consoleErrors,
  };
  await writeFile(
    path.join(artifactRoot, "browser-summary.json"),
    `${JSON.stringify(evidence, null, 2)}\n`,
    "utf8",
  );
  assert.equal(taskRequests.length, 3);
  assert.deepEqual(consoleErrors, []);
  console.log(JSON.stringify(evidence));
} finally {
  await browser.close();
}
