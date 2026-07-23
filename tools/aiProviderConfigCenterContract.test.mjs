import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const [
  routeSource,
  appSource,
  authStoreSource,
  viewSource,
  serviceSource,
  typeSource,
  controllerSource,
  providerServiceSource,
  seedSource,
] = await Promise.all([
  readFile("apps/admin/src/router/index.ts", "utf8"),
  readFile("apps/admin/src/App.vue", "utf8"),
  readFile("apps/admin/src/stores/auth.ts", "utf8"),
  readFile("apps/admin/src/views/settings/AiProviderConfigsView.vue", "utf8"),
  readFile("apps/admin/src/services/aiProvider.ts", "utf8"),
  readFile("apps/admin/src/types/ai-provider.ts", "utf8"),
  readFile(
    "apps/backend/src/modules/ai-provider/ai-provider.controller.ts",
    "utf8",
  ),
  readFile(
    "apps/backend/src/modules/ai-provider/ai-provider.service.ts",
    "utf8",
  ),
  readFile("apps/backend/src/database/seed.ts", "utf8"),
]);

assert.match(routeSource, /path:\s*["']\/settings\/ai-providers["']/);
assert.match(
  routeSource,
  /requiredPermissionCodes:\s*\[["']ai-provider:manage["']\]/,
);
assert.match(routeSource, /await authStore\.fetchUserInfo\(\)/);
assert.match(routeSource, /return \{ path: ["']\/forbidden["'] \}/);
assert.match(appSource, /v-if="canManageAiProviders"/);
assert.match(appSource, /hasPermission\(["']ai-provider:manage["']\)/);
assert.match(authStoreSource, /permissionCodes\?: string\[\]/);
assert.match(authStoreSource, /\/api\/common\/auth\/me/);
assert.match(authStoreSource, /function hasPermission/);
assert.match(seedSource, /permissionCode:\s*['"]ai-provider:manage['"]/);
assert.match(controllerSource, /@RequirePermission\('ai-provider:manage'\)/);

const lifecycleFunctions = [
  "listAiProviders",
  "createAiProvider",
  "updateAiProvider",
  "copyAiProvider",
  "deleteAiProvider",
  "testAiProvider",
  "rotateAiProviderSecret",
  "setAiProviderStatus",
  "setDefaultAiProvider",
  "listAiProviderHealthLogs",
  "listAiProviderAuditLogs",
];
for (const functionName of lifecycleFunctions) {
  assert.ok(
    serviceSource.includes(`function ${functionName}`),
    `AI Provider API 客户端必须导出 ${functionName}`,
  );
  assert.ok(
    viewSource.includes(functionName),
    `配置中心必须调用 ${functionName}`,
  );
}

for (const routeFragment of [
  "@Get('ai-provider-configs')",
  "@Post('ai-provider-configs')",
  "@Put('ai-provider-configs/:id')",
  "@Post('ai-provider-configs/:id/copy')",
  "@Delete('ai-provider-configs/:id')",
  "@Post('ai-provider-configs/:id/test')",
  "@Post('ai-provider-configs/:id/rotate-secret')",
  "@Patch('ai-provider-configs/:id/status')",
  "@Post('ai-provider-configs/:id/set-default')",
  "@Get('ai-provider-configs/:id/health-logs')",
  "@Get('ai-provider-configs/:id/audit-logs')",
]) {
  assert.ok(
    controllerSource.includes(routeFragment),
    `后端必须提供受权生命周期接口 ${routeFragment}`,
  );
}

const providerRecord = typeSource.match(
  /export interface AiProviderRecord\s*\{[\s\S]*?\n\}/,
)?.[0];
assert.ok(providerRecord, "必须定义 AiProviderRecord");
assert.doesNotMatch(providerRecord, /\bapiKey\b|secretPayload/);
assert.doesNotMatch(viewSource, /record\.apiKey|editingProvider\.apiKey/);
assert.match(viewSource, /v-(?:else-)?if="!editingProvider"/);
assert.match(viewSource, /编辑不会回显或覆盖密钥/);
assert.match(viewSource, /为副本输入新的 API Key/);
assert.match(viewSource, /平台不会复制或读取源配置的密钥/);
assert.match(viewSource, /轮换会立即退役旧密钥/);
const callableFunction = viewSource.match(
  /function isCallable\(provider: AiProviderRecord\)\s*\{[\s\S]*?\n\}/,
)?.[0];
assert.ok(callableFunction, "配置中心必须定义可调用状态判断");
assert.match(callableFunction, /provider\.status === ["']active["']/);
assert.match(callableFunction, /provider\.healthStatus === ["']healthy["']/);
assert.match(callableFunction, /provider\.hasSecret/);
assert.match(
  providerServiceSource,
  /status:\s*AiProviderStatus\.ACTIVE[\s\S]*healthStatus:\s*AiProviderHealthStatus\.HEALTHY/,
);

for (const accessibleName of [
  "AI Provider 状态概览",
  "删除请求头",
  "健康与审计",
  "更多操作",
]) {
  assert.ok(
    viewSource.includes(accessibleName),
    `配置中心关键区域必须提供稳定可访问名称：${accessibleName}`,
  );
}

console.log("AI Provider config center contract tests passed");
