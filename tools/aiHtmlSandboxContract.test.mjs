import assert from "node:assert/strict";
import { mkdir, readFile, rm } from "node:fs/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";

const outdir = new URL(
  "../.tmp-ai-html-sandbox-contract-test/",
  import.meta.url,
);
await rm(outdir, { recursive: true, force: true });
await mkdir(outdir, { recursive: true });

const outfile = new URL("sandbox.mjs", outdir);
await build({
  entryPoints: ["apps/shared/aiHtmlSandbox.ts"],
  outfile: fileURLToPath(outfile),
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node20",
});

const sandbox = await import(pathToFileURL(fileURLToPath(outfile)).href);
const srcdoc = sandbox.buildAiHtmlSandboxSrcdoc({
  dashboardId: "sandbox_poc",
  artifactVersion: "poc-1",
  parentOrigin: "http://127.0.0.1:5173",
  html: '<main data-ai-block-id="overview">自由 HTML</main>',
  styles: 'body { color: #111; } </style><img id="style-breakout">',
  platformScript:
    'window.platformReady = true; </script><img id="platform-breakout">',
  trustedScript: 'window.rendered = true; </script><img id="script-breakout">',
});

assert.equal(sandbox.AI_HTML_SANDBOX_PERMISSIONS, "allow-scripts");
assert.equal(sandbox.AI_HTML_SANDBOX_EXPECTED_ORIGIN, "null");
assert.match(srcdoc, /default-src 'none'/);
assert.match(srcdoc, /script-src 'nonce-[a-f0-9]{32}'/);
assert.match(srcdoc, /script-src-attr 'none'/);
assert.doesNotMatch(srcdoc, /script-src 'unsafe-inline'/);
assert.match(srcdoc, /connect-src 'none'/);
assert.match(srcdoc, /form-action 'none'/);
assert.match(srcdoc, /frame-src 'none'/);
assert.match(srcdoc, /worker-src 'none'/);
assert.ok(
  srcdoc.indexOf("Content-Security-Policy") <
    srcdoc.indexOf('data-ai-block-id="overview"'),
  "CSP 必须在不可信 HTML 之前生效",
);
assert.match(
  srcdoc,
  /<\\\/style><img id="style-breakout">/i,
  "CSS 不能闭合平台 style 标签",
);
assert.match(
  srcdoc,
  /<\\\/script><img id="script-breakout">/i,
  "JS 不能闭合平台 script 标签",
);
assert.match(
  srcdoc,
  /<\\\/script><img id="platform-breakout">/i,
  "平台预览脚本不能闭合平台 script 标签",
);
assert.ok(
  srcdoc.indexOf("window.platformReady") < srcdoc.indexOf("window.rendered"),
  "平台预览脚本必须在资产 trusted runtime 前执行",
);
assert.match(srcdoc, /sanqingqi-ai-html-runtime/);
assert.match(srcdoc, /BI_RUNTIME_ERROR/);
assert.match(srcdoc, /BI_QUERY_REQUEST/);
assert.match(srcdoc, /BI_QUERY_CANCEL/);
assert.match(srcdoc, /BI_BLOCK_SELECTED/);
assert.match(srcdoc, /BI_BLOCK_FOCUS/);
assert.match(srcdoc, /event\.source !== window\.parent/);
assert.match(srcdoc, /event\.origin !== context\.parentOrigin/);
assert.match(
  srcdoc,
  /window\.parent\.postMessage\(message, context\.parentOrigin\)/,
);

assert.throws(
  () =>
    sandbox.buildAiHtmlSandboxSrcdoc({
      dashboardId: "sandbox_poc",
      artifactVersion: "poc-1",
      parentOrigin: "https://trusted.example/path",
      html: "",
      styles: "",
      trustedScript: "",
    }),
  /parentOrigin/,
);
assert.throws(
  () =>
    sandbox.buildAiHtmlSandboxSrcdoc({
      dashboardId: "../escape",
      artifactVersion: "poc-1",
      parentOrigin: "https://trusted.example",
      html: "",
      styles: "",
      trustedScript: "",
    }),
  /dashboardId/,
);

const hostSource = await readFile(
  "apps/admin/src/components/ai-html/AiHtmlSandboxHost.vue",
  "utf8",
);
const pocSource = await readFile(
  "apps/admin/src/views/ai-html/AiHtmlSandboxPocView.vue",
  "utf8",
);
const routerSource = await readFile("apps/admin/src/router/index.ts", "utf8");
const appSource = await readFile("apps/admin/src/App.vue", "utf8");

assert.match(hostSource, /sandbox="allow-scripts"/, "iframe 只能授予脚本权限");
assert.doesNotMatch(
  hostSource,
  /allow-same-origin/,
  "sandbox 严禁恢复同源能力",
);
assert.match(
  hostSource,
  /event\.source !== contentWindow/,
  "宿主必须校验消息窗口",
);
assert.match(
  hostSource,
  /event\.origin !== AI_HTML_SANDBOX_EXPECTED_ORIGIN/,
  "宿主必须校验不透明源",
);
assert.match(
  hostSource,
  /parseAiHtmlRuntimeMessage\(event\.data\)/,
  "宿主必须复用共享消息契约",
);
assert.match(
  hostSource,
  /sanitizeAiHtmlMarkup\(props\.html\)/,
  "宿主必须清洗 AI HTML 后再构建 srcdoc",
);
assert.match(
  hostSource,
  /message\.dashboardId !== props\.dashboardId/,
  "宿主必须校验 dashboardId",
);
assert.match(
  hostSource,
  /message\.artifactVersion !== props\.artifactVersion/,
  "宿主必须校验 artifactVersion",
);
assert.match(hostSource, /CHILD_TO_HOST_TYPES/, "宿主必须限制消息方向");
assert.match(
  hostSource,
  /AiHtmlQueryBridge/,
  "宿主必须通过受控数据桥处理 queryId",
);
assert.match(
  hostSource,
  /defineExpose\(\{ focusBlock \}\)/,
  "宿主应允许管理端按稳定 blockId 聚焦区块",
);
assert.match(
  hostSource,
  /contentWindow\.postMessage\(message, ["']\*["']\)/,
  "不透明源回包必须发送到当前 iframe 窗口",
);
assert.match(
  hostSource,
  /referrerpolicy="no-referrer"/,
  "iframe 不应发送父页面来源",
);

assert.match(
  routerSource,
  /path: "\/ai-html\/sandbox-poc"/,
  "应提供隐藏的 POC 路由",
);
assert.doesNotMatch(
  appSource,
  /AiHtmlSandboxPoc/,
  "POC 不应出现在生产导航菜单",
);
assert.doesNotMatch(
  pocSource,
  /echarts|vue-echarts|DashboardCanvasRenderer/i,
  "自由 HTML POC 不得复用现有图表或画布",
);
assert.match(pocSource, /data-ai-block-id="metrics"/, "POC 应验证稳定区块标识");

await rm(outdir, { recursive: true, force: true });
console.log("ai html sandbox contract tests passed");
