import assert from "node:assert/strict";
import { mkdir, readFile, rm } from "node:fs/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";

const outdir = new URL("../.tmp-ai-html-edit-workspace-test/", import.meta.url);
await rm(outdir, { recursive: true, force: true });
await mkdir(outdir, { recursive: true });
const outfile = new URL("selection.mjs", outdir);
await build({
  entryPoints: ["apps/admin/src/views/ai-html/aiHtmlEditSelection.ts"],
  outfile: fileURLToPath(outfile),
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node20",
});
const { reconcileAiHtmlEditSelection } = await import(
  pathToFileURL(fileURLToPath(outfile)).href
);

const descriptor = {
  blocks: [
    {
      blockId: "dashboard",
      editableNodes: [{ nodeId: "block:dashboard" }],
    },
    {
      blockId: "trend",
      editableNodes: [
        { nodeId: "block:trend" },
        { nodeId: "edit:trend:title" },
      ],
    },
  ],
};

assert.deepEqual(reconcileAiHtmlEditSelection(descriptor, null), {
  blockId: "dashboard",
  nodeId: null,
});
assert.deepEqual(
  reconcileAiHtmlEditSelection(descriptor, {
    blockId: "trend",
    nodeId: "edit:trend:title",
  }),
  { blockId: "trend", nodeId: "edit:trend:title" },
);
assert.deepEqual(
  reconcileAiHtmlEditSelection(descriptor, {
    blockId: "trend",
    nodeId: "edit:trend:removed",
  }),
  { blockId: "trend", nodeId: null },
);
assert.deepEqual(
  reconcileAiHtmlEditSelection(descriptor, {
    blockId: "removed",
    nodeId: "edit:removed:title",
  }),
  { blockId: "dashboard", nodeId: null },
);

const [routeSource, appSource, serviceSource, viewSource] = await Promise.all([
  readFile("apps/admin/src/router/index.ts", "utf8"),
  readFile("apps/admin/src/App.vue", "utf8"),
  readFile("apps/admin/src/services/aiHtmlAsset.ts", "utf8"),
  readFile("apps/admin/src/views/ai-html/AiHtmlAssetEditorView.vue", "utf8"),
]);
assert.match(routeSource, /path:\s*["']\/ai-html\/assets\/:id\/edit["']/);
assert.match(
  routeSource,
  /requiredPermissionCodes:\s*\[["']dashboard:create["'],\s*["']dataset:view["']\]/,
);
assert.match(appSource, /route\.name === ["']AiHtmlAssetEditor["']/);
assert.match(serviceSource, /validateAiHtmlEditSessionDescriptor/);
assert.match(serviceSource, /\/edit-session/);
assert.match(viewSource, /data-testid="ai-html-block-tree"/);
assert.match(viewSource, /data-testid="ai-html-editable-nodes"/);
assert.match(viewSource, /message\.type === "BI_BLOCK_SELECTED"/);
assert.match(viewSource, /sandboxHost\.value\?\.focusBlock/);
assert.doesNotMatch(viewSource, /applyPatch|局部提示词|保存补丁/);

console.log("AI HTML edit workspace tests passed");
