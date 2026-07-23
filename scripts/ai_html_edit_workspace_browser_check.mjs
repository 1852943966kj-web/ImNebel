import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  computeAiHtmlEditIndexFingerprint,
  validateAiHtmlEditSessionDescriptor,
} from "@sanqingqi/schemas";
import { chromium } from "playwright";

const baseUrl =
  process.env.AI_HTML_EDIT_WORKSPACE_URL || "http://127.0.0.1:5194";
const artifactRoot = path.resolve("artifacts/ai-html-m3-01");
await mkdir(artifactRoot, { recursive: true });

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

function descriptor(version) {
  const second = version === 2;
  const childIds = second ? ["filter", "trend"] : ["trend", "filter"];
  const blocks = [
    {
      blockId: "dashboard",
      label: "销售驾驶舱",
      kind: "section",
      selector: blockSelector("dashboard"),
      parentBlockId: null,
      childBlockIds: childIds,
      depth: 0,
      order: 0,
      editableNodes: second
        ? [rootNode("dashboard", "main")]
        : [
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
    ...(second
      ? [
          {
            blockId: "filter",
            label: "区域筛选",
            kind: "filter",
            selector: blockSelector("filter"),
            parentBlockId: "dashboard",
            childBlockIds: [],
            depth: 1,
            order: 1,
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
          {
            blockId: "trend",
            label: "季度趋势",
            kind: "visualization",
            selector: blockSelector("trend"),
            parentBlockId: "dashboard",
            childBlockIds: [],
            depth: 1,
            order: 2,
            editableNodes: [rootNode("trend", "section")],
            dependencies: {
              queryIds: ["monthly_sales"],
              fieldCodes: ["order_month", "region", "sales_amount"],
              sourceActionIds: ["refresh_trend"],
              targetActionIds: ["filter_region", "refresh_trend"],
              linkedBlockIds: ["filter"],
            },
          },
        ]
      : [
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
              fieldCodes: ["order_month", "region", "sales_amount"],
              sourceActionIds: ["refresh_trend"],
              targetActionIds: ["filter_region", "refresh_trend"],
              linkedBlockIds: ["filter"],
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
        ]),
  ];
  const html = second
    ? [
        '<main data-ai-block-id="dashboard">',
        '  <aside data-ai-block-id="filter"><label data-ai-edit-key="label">区域</label></aside>',
        '  <section data-ai-block-id="trend"><h2>季度趋势</h2></section>',
        "</main>",
      ].join("\n")
    : [
        '<main data-ai-block-id="dashboard">',
        '  <h1 data-ai-edit-key="title">销售驾驶舱</h1>',
        '  <section data-ai-block-id="trend">',
        '    <h2 data-ai-edit-key="title">月度趋势</h2>',
        '    <span data-ai-edit-key="subtitle">近十二个月</span>',
        "  </section>",
        '  <aside data-ai-block-id="filter"><label data-ai-edit-key="label">区域</label></aside>',
        "</main>",
      ].join("\n");
  const result = {
    schemaVersion: 1,
    mode: "edit_index",
    publishable: false,
    asset: {
      source: "secure_asset_version",
      assetId: "42",
      assetName: "销售经营驾驶舱",
      assetStatus: "editable",
      assetVersionId: second ? "89" : "88",
      assetVersionNo: version,
      isCurrentVersion: true,
      semanticModelVersionId: "12",
      artifactVersion: `candidate-${version}`,
      bundleFingerprint: second ? sha("b") : sha("a"),
    },
    dashboard: {
      dashboardId: "sales_dashboard",
      viewport: { width: 1440, height: 900, responsive: true },
      refreshPolicy: { mode: "on_open" },
    },
    document: {
      html,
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
        children: childIds.map((blockId) => ({ blockId, children: [] })),
      },
    ],
    queryDependencies: [
      {
        queryId: "monthly_sales",
        blockIds: ["trend"],
        source: "orders",
        fieldCodes: ["order_month", "region", "sales_amount"],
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
  result.indexFingerprint = computeAiHtmlEditIndexFingerprint(result);
  const validation = validateAiHtmlEditSessionDescriptor(result);
  assert.equal(
    validation.ok,
    true,
    validation.ok ? undefined : JSON.stringify(validation.issues.slice(0, 5)),
  );
  return result;
}

const descriptors = { current: descriptor(1), next: descriptor(2) };
const requestedVersions = [];
const consoleErrors = [];
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({
  viewport: { width: 1440, height: 960 },
});
await context.addInitScript(() => {
  if (window.top === window) {
    localStorage.setItem("accessToken", "ai-html-edit-workspace-token");
  }
});
const page = await context.newPage();
page.on("console", (entry) => {
  if (entry.type() === "error") consoleErrors.push(entry.text());
});
page.on("pageerror", (error) => consoleErrors.push(error.message));

function envelope(data) {
  return { code: 0, message: "success", data, requestId: "m3-01-browser" };
}

await page.route("**/api/**", async (route) => {
  const request = route.request();
  const url = new URL(request.url());
  if (request.method() === "GET" && url.pathname === "/api/common/auth/me") {
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(
        envelope({
          userId: "1",
          userCode: "builder",
          username: "仪表盘构建者",
          deptId: null,
          deptName: null,
          adminLevel: "builder",
          roles: [],
          permissionCodes: ["dashboard:create", "dataset:view"],
        }),
      ),
    });
  }
  if (
    request.method() === "GET" &&
    url.pathname === "/api/admin/ai-html-assets/42/edit-session"
  ) {
    const versionId = url.searchParams.get("versionId") || "current";
    requestedVersions.push(versionId);
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(
        envelope(versionId === "89" ? descriptors.next : descriptors.current),
      ),
    });
  }
  return route.fulfill({
    status: 404,
    contentType: "application/json",
    body: JSON.stringify({
      code: 404,
      message: "mock route missing",
      data: { method: request.method(), path: url.pathname },
      requestId: "m3-01-browser",
    }),
  });
});

try {
  await page.goto(`${baseUrl}/ai-html/assets/42/edit`, {
    waitUntil: "networkidle",
  });
  await page.locator('[data-testid="ai-html-block-tree"]').waitFor();
  await page.locator(".runtime-dot--ready").waitFor();

  const trendTreeItem = page.locator('[data-block-id="trend"]');
  await trendTreeItem.click();
  assert.equal(await trendTreeItem.getAttribute("aria-selected"), "true");
  let frame = page.frameLocator('[data-testid="ai-html-sandbox-frame"]');
  await frame
    .locator('[data-ai-block-id="trend"].sanqingqi-ai-block-selected')
    .waitFor();

  const titleNode = page.locator('[data-node-id="edit:trend:title"]');
  await titleNode.click();
  assert.ok((await titleNode.getAttribute("class"))?.includes("--selected"));

  const versionInput = page.getByLabel("正式资产版本 ID");
  await versionInput.fill("89");
  await versionInput.press("Enter");
  await page.getByText("candidate-2", { exact: true }).waitFor();
  await page.locator(".runtime-dot--ready").waitFor();
  assert.equal(await trendTreeItem.getAttribute("aria-selected"), "true");
  assert.equal(await page.locator(".node-list__item--selected").count(), 0);
  assert.equal(
    await page.locator('[data-node-id="edit:trend:title"]').count(),
    0,
  );

  frame = page.frameLocator('[data-testid="ai-html-sandbox-frame"]');
  await frame.locator('[data-ai-block-id="filter"]').click();
  const filterTreeItem = page.locator('[data-block-id="filter"]');
  await filterTreeItem.waitFor();
  await page.waitForFunction(
    () =>
      document
        .querySelector('[data-block-id="filter"]')
        ?.getAttribute("aria-selected") === "true",
  );

  await page.screenshot({
    path: path.join(artifactRoot, "m3-01-edit-workspace-desktop.png"),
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
    path: path.join(artifactRoot, "m3-01-edit-workspace-mobile.png"),
    fullPage: true,
  });

  const evidence = {
    requestedVersions,
    treeToIframeFocus: true,
    iframeToTreeSelection: true,
    removedNodeSelectionCleared: true,
    versionFingerprintChanged:
      descriptors.current.indexFingerprint !==
      descriptors.next.indexFingerprint,
    mobileOverflow,
    consoleErrors,
  };
  await writeFile(
    path.join(artifactRoot, "browser-summary.json"),
    `${JSON.stringify(evidence, null, 2)}\n`,
    "utf8",
  );
  assert.deepEqual(requestedVersions, ["current", "89"]);
  assert.deepEqual(consoleErrors, []);
  console.log(JSON.stringify(evidence));
} finally {
  await browser.close();
}
