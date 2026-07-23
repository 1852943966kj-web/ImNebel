import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { chromium } from "playwright";

const baseUrl = process.env.AI_HTML_MOCK_PREVIEW_URL || "http://127.0.0.1:5193";
const artifactRoot = path.resolve("artifacts/ai-html-m2-06");
await mkdir(artifactRoot, { recursive: true });

const assetReference = {
  source: "secure_asset_current_version",
  assetId: "42",
  assetName: "销售经营驾驶舱",
  assetStatus: "editable",
  assetVersionId: "88",
  assetVersionNo: 1,
  semanticModelVersionId: "12",
  artifactVersion: "candidate-1",
  bundleFingerprint: `sha256:${"a".repeat(64)}`,
};
const diagnostics = {
  dataOrigin: "synthetic_from_semantic_metadata",
  containsRealData: false,
  physicalDataReads: 0,
  stableSeed: true,
  warnings: [],
};
const summaryFields = [
  {
    key: "sales",
    sourceField: "sales_amount",
    label: "销售额",
    dataType: "number",
    role: "measure",
    aggregation: "SUM",
    displayFormat: "#,##0",
  },
];
const trendFields = [
  {
    key: "order_month",
    sourceField: "order_month",
    label: "订单月份",
    dataType: "temporal",
    role: "dimension",
    aggregation: null,
    displayFormat: "YYYY-MM",
  },
  ...summaryFields,
];
const detailFields = [
  {
    key: "region",
    sourceField: "region",
    label: "区域",
    dataType: "string",
    role: "field",
    aggregation: null,
    displayFormat: null,
  },
  ...summaryFields,
];

const trustedRuntime = `(() => {
  'use strict';
  // manual 资产不自动取数；模拟预览的首次请求由平台 renderer 负责。
})();`;

const descriptor = {
  schemaVersion: 1,
  mode: "mock",
  publishable: false,
  asset: assetReference,
  dashboard: {
    dashboardId: "mock_sales_dashboard",
    viewport: { width: 1440, height: 900, responsive: true },
    refreshPolicy: { mode: "manual" },
  },
  document: {
    html: [
      '<main class="dashboard">',
      '  <header><p class="eyebrow">SALES INTELLIGENCE</p><h1>销售经营驾驶舱</h1></header>',
      '  <section class="card summary" data-ai-block-id="summary"><h2>核心指标</h2></section>',
      '  <section class="card trend" data-ai-block-id="trend"><h2>月度趋势</h2></section>',
      '  <section class="card detail" data-ai-block-id="detail"><h2>区域明细</h2></section>',
      "</main>",
    ].join("\n"),
    styles: [
      ":root { color-scheme: light; }",
      'body { margin: 0; padding: 22px; color: #16242c; background: #edf2f0; font-family: Inter, "Microsoft YaHei", sans-serif; }',
      ".dashboard { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; max-width: 1180px; margin: 0 auto; }",
      "header { grid-column: 1 / -1; padding: 8px 2px; }",
      "h1 { margin: 3px 0 0; font-size: 28px; }",
      "h2 { margin: 0; font-size: 14px; }",
      ".eyebrow { margin: 0; color: #197154; font-size: 10px; font-weight: 700; letter-spacing: .12em; }",
      ".card { min-height: 180px; padding: 18px; border: 1px solid #d8e0dd; border-radius: 8px; background: #fff; box-shadow: 0 8px 22px rgba(21, 45, 37, .07); }",
      ".detail { grid-column: 1 / -1; }",
      "@media (max-width: 720px) { body { padding: 12px; } .dashboard { grid-template-columns: 1fr; } header, .detail { grid-column: auto; } h1 { font-size: 22px; } }",
    ].join("\n"),
    trustedScript: trustedRuntime,
  },
  blocks: [
    {
      blockId: "summary",
      label: "核心指标",
      kind: "metric",
      queryIds: ["sales_summary"],
    },
    {
      blockId: "trend",
      label: "月度趋势",
      kind: "visualization",
      queryIds: ["monthly_sales"],
    },
    {
      blockId: "detail",
      label: "区域明细",
      kind: "table",
      queryIds: ["regional_sales"],
    },
  ],
  queries: [
    {
      queryId: "sales_summary",
      blockIds: ["summary"],
      maxRows: 1,
      generatedRowLimit: 1,
      fields: summaryFields,
    },
    {
      queryId: "monthly_sales",
      blockIds: ["trend"],
      maxRows: 24,
      generatedRowLimit: 12,
      fields: trendFields,
    },
    {
      queryId: "regional_sales",
      blockIds: ["detail"],
      maxRows: 50,
      generatedRowLimit: 12,
      fields: detailFields,
    },
  ],
  diagnostics: {
    ...diagnostics,
    warnings: ["monthly_sales 仅生成 12 行稳定模拟数据"],
  },
};

function envelope(data, requestId = "m2-06-browser") {
  return { code: 0, message: "success", data, requestId };
}

function queryResult(queryId, fields, rows) {
  return {
    schemaVersion: 1,
    mode: "mock",
    publishable: false,
    asset: assetReference,
    queryId,
    seedFingerprint: `sha256:${(queryId === "sales_summary" ? "b" : "c").repeat(
      64,
    )}`,
    maxRows: queryId === "sales_summary" ? 1 : 24,
    rowCount: rows.length,
    truncated: queryId !== "sales_summary",
    fields,
    rows,
    diagnostics: { ...diagnostics, appliedFilterCount: 0 },
  };
}

const queryPayloads = [];
const queryCounts = new Map();
const consoleErrors = [];
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({
  viewport: { width: 1440, height: 960 },
});
await context.addInitScript(() => {
  if (window.top === window) {
    localStorage.setItem("accessToken", "ai-html-mock-preview-token");
  }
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
  const pathName = url.pathname;

  if (method === "GET" && pathName === "/api/common/auth/me") {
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
    method === "GET" &&
    pathName === "/api/admin/ai-html-assets/42/mock-preview"
  ) {
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(envelope(descriptor)),
    });
  }
  const queryMatch = pathName.match(
    /^\/api\/admin\/ai-html-assets\/42\/mock-preview\/queries\/([^/]+)$/,
  );
  if (method === "POST" && queryMatch) {
    const queryId = decodeURIComponent(queryMatch[1]);
    const payload = request.postDataJSON();
    queryPayloads.push({ queryId, payload });
    queryCounts.set(queryId, (queryCounts.get(queryId) || 0) + 1);
    assert.deepEqual(Object.keys(payload).sort(), []);
    assert.equal(
      JSON.stringify(payload).match(/sql|token|userId|authorization/i),
      null,
    );

    if (queryId === "sales_summary") {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(
          envelope(
            queryResult("sales_summary", summaryFields, [{ sales: 128_400 }]),
          ),
        ),
      });
    }
    if (queryId === "monthly_sales") {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(
          envelope(
            queryResult("monthly_sales", trendFields, [
              { order_month: "2025-01-01", sales: 86_200 },
              { order_month: "2025-02-01", sales: 103_800 },
              { order_month: "2025-03-01", sales: 121_600 },
            ]),
          ),
        ),
      });
    }
    if (queryId === "regional_sales") {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(
          envelope({
            ...queryResult("regional_sales", detailFields, [
              { region: "区域示例 01", sales: 66_000 },
            ]),
            publishable: true,
          }),
        ),
      });
    }
  }

  return route.fulfill({
    status: 404,
    contentType: "application/json",
    body: JSON.stringify({
      code: 404,
      message: "mock route missing",
      data: { method, pathName },
      requestId: "m2-06-browser",
    }),
  });
});

try {
  await page.goto(`${baseUrl}/ai-html/assets/42/mock-preview`, {
    waitUntil: "networkidle",
  });
  const gate = page.locator('[data-testid="mock-preview-gate"]');
  await gate.getByText("模拟数据 · 不可发布", { exact: true }).waitFor();
  await page.getByText("销售经营驾驶舱", { exact: true }).first().waitFor();

  const frame = page.frameLocator('[data-testid="ai-html-sandbox-frame"]');
  await frame.locator('[data-sanqingqi-mock-query="sales_summary"]').waitFor();
  await frame.getByText("128,400", { exact: true }).waitFor();
  await frame.locator(".bar-row").first().waitFor();
  assert.equal(await frame.locator(".bar-row").count(), 3);
  await frame.getByText("该区块的模拟查询暂时失败", { exact: true }).waitFor();

  await page.locator(".query-state--ready").first().waitFor();
  await page.locator(".query-state--error").waitFor();
  assert.equal(await page.locator(".query-state--ready").count(), 2);
  assert.equal(await page.locator(".query-state--error").count(), 1);
  assert.equal(await gate.isVisible(), true);
  assert.equal(
    await frame.getByText("模拟数据 · 不可发布", { exact: true }).count(),
    0,
    "不可发布标识必须位于 iframe 外，不能由资产 CSS 隐藏",
  );
  assert.deepEqual([...queryCounts.entries()].sort(), [
    ["monthly_sales", 1],
    ["regional_sales", 1],
    ["sales_summary", 1],
  ]);
  assert.equal(queryPayloads.length, 3);

  await page.screenshot({
    path: path.join(artifactRoot, "m2-06-mock-preview-desktop.png"),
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
  assert.equal(await gate.isVisible(), true);
  await page.screenshot({
    path: path.join(artifactRoot, "m2-06-mock-preview-mobile.png"),
    fullPage: true,
  });

  const evidence = {
    mockGateOutsideIframe: true,
    manualInitialPreview: true,
    renderedQueries: ["sales_summary", "monthly_sales"],
    isolatedFailedQuery: "regional_sales",
    queryPayloads,
    queryCounts: Object.fromEntries(queryCounts),
    mobileOverflow,
    consoleErrors,
  };
  await writeFile(
    path.join(artifactRoot, "browser-summary.json"),
    `${JSON.stringify(evidence, null, 2)}\n`,
    "utf8",
  );
  assert.deepEqual(consoleErrors, []);
  console.log(JSON.stringify(evidence));
} finally {
  await browser.close();
}
