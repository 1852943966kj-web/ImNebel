import assert from "node:assert/strict";
import { mkdir, readFile, rm } from "node:fs/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";

const outdir = new URL("../.tmp-ai-html-mock-renderer-test/", import.meta.url);
await rm(outdir, { recursive: true, force: true });
await mkdir(outdir, { recursive: true });

const outfile = new URL("renderer.mjs", outdir);
await build({
  entryPoints: ["apps/shared/aiHtmlMockRenderer.ts"],
  outfile: fileURLToPath(outfile),
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node20",
});
const renderer = await import(pathToFileURL(fileURLToPath(outfile)).href);

const script = renderer.buildAiHtmlMockRendererScript(
  [
    {
      blockId: "metrics",
      label: "核心指标",
      kind: "metric",
      queryIds: ["sales_summary"],
    },
    {
      blockId: "trend",
      label: "销售趋势",
      kind: "visualization",
      queryIds: ["monthly_sales"],
    },
    {
      blockId: "detail",
      label: "销售明细",
      kind: "table",
      queryIds: ["sales_detail"],
    },
  ],
  ["sales_summary", "monthly_sales", "sales_detail"],
);

assert.match(script, /ai-html-mock-renderer\.v1/);
assert.match(script, /attachShadow\(\{ mode: 'open' \}\)/);
assert.match(script, /sanqingqi:query-result/);
assert.match(script, /sanqingqi:query-error/);
assert.match(script, /result\.mode !== 'mock'/);
assert.match(script, /result\.publishable !== false/);
assert.match(script, /result\.rows\.length > 200/);
assert.match(script, /Number\.isFinite/);
assert.match(script, /renderMetrics/);
assert.match(script, /renderBars/);
assert.match(script, /renderTable/);
assert.match(script, /window\.SanqingqiBI\.query\(queryId, \{\}\)/);
assert.doesNotMatch(script, /echarts|vue-echarts|DashboardCanvasRenderer/i);
assert.doesNotMatch(script, /fetch\(|XMLHttpRequest|WebSocket|EventSource/);
assert.doesNotMatch(
  script,
  /eval\(|new Function|document\.cookie|localStorage/,
);

assert.throws(
  () =>
    renderer.buildAiHtmlMockRendererScript([
      {
        blockId: "../escape",
        label: "非法区块",
        kind: "custom",
        queryIds: [],
      },
    ]),
  /block contract/,
);

const sandboxSource = await readFile("apps/shared/aiHtmlSandbox.ts", "utf8");
const hostSource = await readFile(
  "apps/admin/src/components/ai-html/AiHtmlSandboxHost.vue",
  "utf8",
);
assert.match(sandboxSource, /platformScript\?: string/);
assert.match(
  sandboxSource,
  /escapeRawTextEndTag\([\s\S]{0,80}input\.platformScript \|\| ["']{2},[\s\S]{0,30}["']script["']/,
);
assert.ok(
  sandboxSource.indexOf("${platformScript ?") <
    sandboxSource.indexOf("${trustedScript}"),
  "平台 renderer 必须在资产 trusted runtime 发起查询前绑定事件",
);
assert.match(hostSource, /platformScript\?: string/);
assert.match(hostSource, /platformScript: props\.platformScript/);

await rm(outdir, { recursive: true, force: true });
console.log("ai html mock renderer contract tests passed");
