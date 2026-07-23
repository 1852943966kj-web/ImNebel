import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const [
  routeSource,
  appSource,
  navigationSource,
  listSource,
  workbenchSource,
  serviceSource,
  controllerSource,
] = await Promise.all([
  readFile("apps/admin/src/router/index.ts", "utf8"),
  readFile("apps/admin/src/App.vue", "utf8"),
  readFile("apps/shared/productNavigation.ts", "utf8"),
  readFile(
    "apps/admin/src/views/semantic-model/SemanticModelsView.vue",
    "utf8",
  ),
  readFile(
    "apps/admin/src/views/semantic-model/SemanticModelWorkbenchView.vue",
    "utf8",
  ),
  readFile("apps/admin/src/services/semanticModel.ts", "utf8"),
  readFile(
    "apps/backend/src/modules/semantic-model/semantic-model.controller.ts",
    "utf8",
  ),
]);

assert.match(routeSource, /path:\s*["']\/semantic-models["']/);
assert.match(routeSource, /name:\s*["']SemanticModelWorkbench["']/);
assert.match(navigationSource, /key:\s*["']SemanticModels["']/);
assert.match(navigationSource, /path:\s*["']\/semantic-models["']/);
assert.match(appSource, /adminNavigationGroups/);
assert.match(appSource, /routeName === ["']SemanticModelWorkbench["']/);
assert.match(listSource, /createSemanticModel/);
assert.match(listSource, /进入工作台/);

for (const required of [
  "discoverDataSourceSchema",
  "saveSemanticModelDefinition",
  "validateSemanticModelDefinition",
  "publishSemanticModelVersion",
  "createSemanticModelDraft",
]) {
  assert.ok(workbenchSource.includes(required), `工作台必须调用 ${required}`);
  assert.ok(serviceSource.includes(required), `API 客户端必须导出 ${required}`);
}

assert.match(workbenchSource, /SemanticRelationshipCanvas/);
assert.match(workbenchSource, /mergeDiscoveredSourceDefinition/);
assert.match(serviceSource, /expectedRevision/);
assert.match(workbenchSource, /基于此版本新建草稿/);
assert.match(workbenchSource, /模型校验未通过，不能发布/);
for (const accessibleName of [
  "导入 Schema",
  "校验",
  "保存草稿",
  "发布版本",
  "新建关系",
  "新建指标",
  "编辑关系",
  "编辑指标",
]) {
  assert.ok(
    workbenchSource.includes(`aria-label="${accessibleName}"`),
    `工作台关键动作必须提供稳定中文可访问名称：${accessibleName}`,
  );
}
assert.match(workbenchSource, /["']aria-label["']:\s*["']取消["']/);
assert.match(workbenchSource, /["']aria-label["']:\s*["']应用["']/);
assert.match(controllerSource, /semantic-model-versions\/:versionId\/validate/);
assert.match(controllerSource, /@RequirePermission\('dataset:edit'\)/);

console.log("semantic model workbench contract tests passed");
