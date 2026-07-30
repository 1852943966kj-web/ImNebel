import assert from 'node:assert/strict';
import { mkdir, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const outdir = new URL('../.tmp-session-recovery-test/', import.meta.url);
const workspaceRoot = fileURLToPath(new URL('../', import.meta.url));

const adminRuntimePlugin = {
  name: 'admin-session-runtime',
  setup(builder) {
    builder.onResolve({ filter: /^axios$/ }, () => ({ path: 'axios', external: true }));
    builder.onResolve({ filter: /^@shared\// }, (args) => {
      const relativePath = args.path.slice('@shared/'.length);
      const target = /\.[a-z]+$/i.test(relativePath) ? relativePath : `${relativePath}.ts`;
      return { path: resolve(workspaceRoot, 'apps/shared', target) };
    });
    builder.onResolve({ filter: /^ant-design-vue$/ }, () => ({
      path: 'ant-design-vue',
      namespace: 'session-stub',
    }));
    builder.onLoad({ filter: /.*/, namespace: 'session-stub' }, () => ({
      contents: 'export const message = { error() { return () => {}; } };',
      loader: 'js',
    }));
  },
};

await rm(outdir, { recursive: true, force: true });
await mkdir(outdir, { recursive: true });

async function bundle(entryPoint, outputName, options = {}) {
  const outfile = new URL(outputName, outdir);
  await build({
    entryPoints: [entryPoint],
    outfile: fileURLToPath(outfile),
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node20',
    ...options,
  });
  return import(pathToFileURL(fileURLToPath(outfile)).href);
}

async function bundleSource(source, outputName, options = {}) {
  const outfile = new URL(outputName, outdir);
  await build({
    stdin: {
      contents: source,
      resolveDir: fileURLToPath(new URL('../', import.meta.url)),
      loader: 'ts',
    },
    outfile: fileURLToPath(outfile),
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node20',
    ...options,
  });
  return import(pathToFileURL(fileURLToPath(outfile)).href);
}

function createDeferred() {
  let resolvePromise;
  let rejectPromise;
  const promise = new Promise((resolve, reject) => {
    resolvePromise = resolve;
    rejectPromise = reject;
  });
  return { promise, resolve: resolvePromise, reject: rejectPromise };
}

async function assertPromisePending(promise, label, observationWindowMs = 10) {
  const settlement = { state: 'pending' };
  promise.then(
    () => { settlement.state = 'fulfilled'; },
    () => { settlement.state = 'rejected'; },
  );
  await new Promise((resolveWindow) => setTimeout(resolveWindow, observationWindowMs));
  assert.equal(settlement.state, 'pending', `${label}（观察窗口 ${observationWindowMs}ms）`);
  return settlement;
}

async function exerciseCoordinator(createSessionRecoveryCoordinator, label) {
  let activeToken = 'token-old';
  let storeToken = 'pinia-stale-token';
  let releaseNavigation;
  const navigationGate = new Promise((resolve) => {
    releaseNavigation = resolve;
  });
  const events = [];
  const coordinator = createSessionRecoveryCoordinator({
    getActiveToken: () => activeToken,
    clearSession: () => {
      events.push('clear');
      activeToken = '';
      storeToken = '';
    },
    showSessionExpired: () => events.push('show'),
    dismissSessionExpired: () => events.push('dismiss'),
    getCurrentPath: () => '/dashboards/20?from=recent#page2',
    navigateToLogin: async (returnPath) => {
      events.push(`navigate:${returnPath}`);
      await navigationGate;
    },
  });

  assert.equal(await coordinator.recover('token-old', { skip: true }), 'skipped');
  assert.deepEqual(events, [], `${label}: 登录请求等显式 skip 的 401 不得触发全局恢复`);

  const first = coordinator.recover('token-old');
  const second = coordinator.recover('token-old');
  await Promise.resolve();

  assert.equal(events.filter((event) => event === 'clear').length, 1, `${label}: 并发 401 只能清理一次会话`);
  assert.equal(events.filter((event) => event === 'show').length, 1, `${label}: 并发 401 只能显示一次持续说明`);
  assert.deepEqual(
    events.filter((event) => event.startsWith('navigate:')),
    ['navigate:/dashboards/20?from=recent#page2'],
    `${label}: 并发 401 只能导航一次且必须保留 fullPath`,
  );

  releaseNavigation();
  assert.deepEqual(await Promise.all([first, second]), ['handled', 'handled']);
  assert.equal(storeToken, '', `${label}: 清理必须同步响应式 store，而不只清 storage token`);
  assert.equal(await coordinator.recover('token-old'), 'handled');
  assert.equal(events.filter((event) => event === 'clear').length, 1, `${label}: 同一过期 token 的迟到响应不得重复清理`);

  activeToken = 'token-new';
  storeToken = 'token-new';
  coordinator.reset();
  assert.equal(await coordinator.recover('token-old'), 'stale');
  assert.equal(events.filter((event) => event === 'clear').length, 1, `${label}: 旧 token 的迟到 401 不得清掉新会话`);
  assert.equal(storeToken, 'token-new', `${label}: storage/store 不一致时旧 401 也不得清新会话`);

  const beforeNewWave = events.length;
  assert.equal(await coordinator.recover('token-new'), 'handled');
  assert.deepEqual(
    events.slice(beforeNewWave),
    ['clear', 'show', 'navigate:/dashboards/20?from=recent#page2'],
    `${label}: 重置后新 token 的 401 必须开启新一波恢复`,
  );
}

async function exerciseHandledFailure(recoveryModule, label) {
  let activeToken = `${label}-token`;
  const events = [];
  const navigationGate = createDeferred();
  recoveryModule.configureSessionRecovery({
    getActiveToken: () => activeToken,
    clearSession: () => {
      events.push('clear');
      activeToken = '';
    },
    showSessionExpired: () => events.push('show'),
    getCurrentPath: () => '/protected?mode=focus#target',
    navigateToLogin: async (returnPath) => {
      events.push(`navigate:${returnPath}`);
      await navigationGate.promise;
    },
  });

  const handled = recoveryModule.handleUnauthorizedFailure(`${label}-token`, new Error('protected 401'));
  await assertPromisePending(handled, `${label}: 已处理 401 不得进入旧页面 catch`);
  assert.deepEqual(events, ['clear', 'show', 'navigate:/protected?mode=focus#target']);
  navigationGate.resolve();
  await Promise.resolve();

  activeToken = `${label}-login-token`;
  recoveryModule.resetSessionRecovery();
  const loginError = new Error('login 401');
  await assert.rejects(
    () => recoveryModule.handleUnauthorizedFailure(activeToken, loginError, { skip: true }),
    (error) => error === loginError,
    `${label}: 登录 skip 401 必须正常 reject 给登录页分类`,
  );
}

async function exerciseNavigationFailure(recoveryModule, label) {
  let activeToken = `${label}-navigation-token`;
  let navigationAttempts = 0;
  const originalError = new Error(`${label} original 401`);
  recoveryModule.configureSessionRecovery({
    getActiveToken: () => activeToken,
    clearSession: () => { activeToken = ''; },
    showSessionExpired: () => {},
    getCurrentPath: () => '/protected?navigation=retry',
    navigateToLogin: () => {
      navigationAttempts += 1;
      if (navigationAttempts === 1) throw new Error('router rejected navigation');
    },
  });

  await assert.rejects(
    () => recoveryModule.handleUnauthorizedFailure(`${label}-navigation-token`, originalError),
    (error) => error === originalError,
    `${label}: 导航拒绝必须向调用方抛原 ApiError`,
  );
  assert.equal(navigationAttempts, 1);

  const retry = recoveryModule.handleUnauthorizedFailure(`${label}-navigation-token`, originalError);
  const retrySettlement = await assertPromisePending(retry, `${label}: 重试成功后进入 handled 静默状态`);
  assert.equal(navigationAttempts, 2, `${label}: 导航失败后必须允许同 token 重试`);
  assert.equal(retrySettlement.state, 'pending');
}

async function exerciseResolvedNavigationFailure(recoveryModule, label) {
  let activeToken = `${label}-resolved-navigation-token`;
  let navigationAttempts = 0;
  const coordinator = recoveryModule.createSessionRecoveryCoordinator({
    getActiveToken: () => activeToken,
    clearSession: () => { activeToken = ''; },
    showSessionExpired: () => {},
    getCurrentPath: () => '/protected?navigation=resolved-retry',
    navigateToLogin: () => {
      navigationAttempts += 1;
      return navigationAttempts === 1 ? new Error('router resolved NavigationFailure') : undefined;
    },
  });

  assert.equal(
    await coordinator.recover(`${label}-resolved-navigation-token`),
    'failed',
    `${label}: resolve NavigationFailure 必须按 failed 处理`,
  );
  assert.equal(
    await coordinator.recover(`${label}-resolved-navigation-token`),
    'handled',
    `${label}: resolved failure 后同 token 必须允许重试`,
  );
  assert.equal(navigationAttempts, 2, `${label}: resolved failure 必须实际导航两次`);

  activeToken = `${label}-resolved-handler-token`;
  navigationAttempts = 0;
  const originalError = new Error(`${label} resolved original 401`);
  recoveryModule.configureSessionRecovery({
    getActiveToken: () => activeToken,
    clearSession: () => { activeToken = ''; },
    showSessionExpired: () => {},
    getCurrentPath: () => '/protected?navigation=resolved-handler',
    navigateToLogin: () => {
      navigationAttempts += 1;
      return navigationAttempts === 1 ? new Error('router resolved NavigationFailure') : undefined;
    },
  });
  await assert.rejects(
    () => recoveryModule.handleUnauthorizedFailure(`${label}-resolved-handler-token`, originalError),
    (error) => error === originalError,
    `${label}: resolved NavigationFailure 必须向调用方抛原 ApiError`,
  );
  const retry = recoveryModule.handleUnauthorizedFailure(`${label}-resolved-handler-token`, originalError);
  await assertPromisePending(retry, `${label}: resolved failure 重试成功后进入 handled 静默状态`);
  assert.equal(navigationAttempts, 2, `${label}: handler resolved failure 后必须允许第二次导航`);
}

async function exerciseRecoveryEpoch(createSessionRecoveryCoordinator, label) {
  const token = `${label}-epoch-token`;
  let activeToken = token;
  let navigationAttempts = 0;
  const firstNavigation = createDeferred();
  const coordinator = createSessionRecoveryCoordinator({
    getActiveToken: () => activeToken,
    clearSession: () => { activeToken = ''; },
    showSessionExpired: () => {},
    dismissSessionExpired: () => {},
    getCurrentPath: () => '/protected?recovery=epoch',
    navigateToLogin: () => {
      navigationAttempts += 1;
      if (navigationAttempts === 1) return firstNavigation.promise;
      if (navigationAttempts === 2) return new Error('new wave resolved NavigationFailure');
      return undefined;
    },
  });

  const oldWave = coordinator.recover(token);
  while (navigationAttempts < 1) await Promise.resolve();
  coordinator.reset();
  activeToken = token;

  assert.equal(
    await coordinator.recover(token),
    'failed',
    `${label}: reset 后的新恢复波次必须独立记录导航失败`,
  );
  firstNavigation.resolve(undefined);
  assert.equal(
    await oldWave,
    'stale',
    `${label}: reset 前的迟到导航成功必须按 stale 丢弃`,
  );
  assert.equal(
    await coordinator.recover(token),
    'handled',
    `${label}: 迟到旧 wave 不得清除新 wave 的同 token 导航重试`,
  );
  assert.equal(navigationAttempts, 3, `${label}: 新 wave 导航失败后必须真实重试第三次导航`);
}

try {
  const returnPathModule = await bundle('apps/shared/authReturnPath.ts', 'authReturnPath.mjs');
  const apiErrorModule = await bundle('apps/shared/apiError.ts', 'apiError.mjs');
  const apiEnvelopeModule = await bundle('apps/shared/apiEnvelope.ts', 'apiEnvelope.mjs');
  const authStorageModule = await bundle('apps/shared/authStorageSync.ts', 'authStorageSync.mjs');
  const resourceGuardModule = await bundle('apps/shared/resourceRequestGuard.ts', 'resourceRequestGuard.mjs');
  const adminRecoveryModule = await bundle(
    'apps/admin/src/composables/useSessionRecovery.ts',
    'adminSessionRecovery.mjs',
  );
  const portalRecoveryModule = await bundle(
    'apps/portal/src/composables/useSessionRecovery.ts',
    'portalSessionRecovery.mjs',
  );
  const portalLoginSubmissionModule = await bundle(
    'apps/portal/src/composables/useLoginSubmission.ts',
    'portalLoginSubmission.mjs',
    { plugins: [adminRuntimePlugin] },
  );
  const adminLoginSubmissionModule = await bundle(
    'apps/admin/src/composables/useLoginSubmission.ts',
    'adminLoginSubmission.mjs',
    { plugins: [adminRuntimePlugin] },
  );
  const portalApiModule = await bundleSource(
    `export * from './apps/portal/src/services/api.ts';
     export { configureSessionRecovery } from './apps/portal/src/composables/useSessionRecovery.ts';`,
    'portalApi.mjs',
    { define: { 'import.meta.env.VITE_API_BASE': "''" } },
  );
  const adminClientModule = await bundleSource(
    `export { get as axiosGet, requestRaw } from './apps/admin/src/utils/request.ts';
     export { apiGet as fetchGet } from './apps/admin/src/services/api.ts';
     export { configureSessionRecovery, resetSessionRecovery } from './apps/admin/src/composables/useSessionRecovery.ts';
     export { ApiError } from './apps/shared/apiError.ts';`,
    'adminClients.mjs',
    {
      define: { 'import.meta.env.VITE_API_BASE': "''" },
      plugins: [adminRuntimePlugin],
    },
  );

  const { prepareLoginSubmission, sanitizeReturnPath } = returnPathModule;
  const {
    attemptSessionExpiredLoginNavigation,
    shouldBlockProtectedContent,
  } = authStorageModule;
  assert.equal(
    typeof shouldBlockProtectedContent,
    'function',
    '顶层受保护内容隔离必须由共享纯函数统一决定',
  );
  assert.equal(
    shouldBlockProtectedContent({ isLoggedIn: false, routeName: 'DashboardEditor', requiresAuth: true }),
    true,
    '未登录的受保护路由必须卸载当前业务内容',
  );
  assert.equal(
    shouldBlockProtectedContent({ isLoggedIn: false, routeName: 'Login', requiresAuth: true }),
    false,
    'Login 路由自身不得被会话 gate 遮挡',
  );
  assert.equal(
    shouldBlockProtectedContent({ isLoggedIn: false, routeName: 'PublicStatus', requiresAuth: false }),
    false,
    '显式公开路由不得被会话 gate 遮挡',
  );
  assert.equal(
    shouldBlockProtectedContent({ isLoggedIn: true, routeName: 'DashboardEditor', requiresAuth: true }),
    false,
    '有效登录会话必须继续显示受保护内容',
  );
  assert.equal(
    typeof attemptSessionExpiredLoginNavigation,
    'function',
    '会话失效恢复导航必须统一解释 Vue Router 的完成结果',
  );
  const sessionLoginTargets = [];
  assert.equal(
    await attemptSessionExpiredLoginNavigation({
      currentPath: '/dashboard-center/dashboards/20/editor?mode=focus#selected',
      fallbackPath: '/workspace',
      replace: async (target) => {
        sessionLoginTargets.push(target);
        return undefined;
      },
    }),
    true,
    '登录页 replace 真正成功时恢复导航才算完成',
  );
  assert.equal(
    await attemptSessionExpiredLoginNavigation({
      currentPath: 'https://evil.example/steal',
      fallbackPath: '/dashboards',
      replace: async (target) => {
        sessionLoginTargets.push(target);
        return new Error('router resolved NavigationFailure');
      },
    }),
    false,
    '登录页 replace resolve NavigationFailure 时必须继续停留在 gate',
  );
  assert.equal(
    await attemptSessionExpiredLoginNavigation({
      currentPath: '/dashboards/20',
      fallbackPath: '/dashboards',
      replace: async () => {
        throw new Error('router rejected navigation');
      },
    }),
    false,
    '登录页 replace reject 时必须继续停留在 gate 且不得抛出',
  );
  assert.deepEqual(
    sessionLoginTargets,
    [
      {
        path: '/login',
        query: { returnTo: '/dashboard-center/dashboards/20/editor?mode=focus#selected' },
      },
      { path: '/login', query: { returnTo: '/dashboards' } },
    ],
    '恢复导航必须使用安全 returnTo，拒绝外部 URL',
  );
  assert.equal(
    sanitizeReturnPath('/dashboard-center/dashboards/20/editor?mode=focus#selected-component', '/workspace'),
    '/dashboard-center/dashboards/20/editor?mode=focus#selected-component',
    'Admin 编辑器 deep link 必须完整保留 query/hash',
  );
  assert.equal(
    sanitizeReturnPath('/dashboards/20?from=recent#page2', '/dashboards'),
    '/dashboards/20?from=recent#page2',
    'Portal 看板 deep link 必须完整保留 query/hash',
  );
  assert.equal(sanitizeReturnPath('/analysis/tables?status=draft#row-2', '/workspace'), '/analysis/tables?status=draft#row-2');
  for (const unsafe of ['https://evil.example', '//evil.example', '/safe\\evil', '', null, undefined]) {
    assert.equal(sanitizeReturnPath(unsafe, '/workspace'), '/workspace', `不安全回跳必须降级: ${String(unsafe)}`);
  }
  assert.equal(
    sanitizeReturnPath('/%2e//evil.example', '/workspace'),
    '/workspace',
    'URL 规范化后重新形成双斜杠的路径必须降级',
  );
  for (const loginLoop of ['/login', '/login?returnTo=%2Fworkspace', '/login#expired', '/LOGIN', '/Login/?returnTo=%2Fworkspace']) {
    assert.equal(sanitizeReturnPath(loginLoop, '/workspace'), '/workspace', `登录回环必须降级: ${loginLoop}`);
  }
  for (const controlled of ['/dashboards/20\rnext', '/dashboards/20\nnext', '/dashboards/20\0next']) {
    assert.equal(sanitizeReturnPath(controlled, '/dashboards'), '/dashboards', '含控制字符的回跳必须降级');
  }
  assert.equal(
    prepareLoginSubmission(false, '/dashboards/20?from=recent#page2', '/dashboards'),
    '/dashboards/20?from=recent#page2',
    '登录提交必须在请求前捕获安全 returnPath',
  );
  assert.equal(prepareLoginSubmission(true, '/dashboards/20', '/dashboards'), null, 'loading 时登录提交必须同步拒绝重入');

  const storageEvents = [];
  let storeToken = 'old-token';
  const storageSync = authStorageModule.createAuthStorageSynchronizer({
    getCurrentToken: () => storeToken,
    setExternalToken: (token) => {
      storageEvents.push(`set:${token}`);
      storeToken = token;
    },
    clearSession: () => {
      storageEvents.push('clear');
      storeToken = '';
    },
    fetchUserInfo: async () => storageEvents.push('fetch-user'),
    completeExternalSession: async () => storageEvents.push('complete'),
    getCurrentPath: () => '/dashboard-center/dashboards/20/editor?mode=focus#selected-component',
    navigateToLogin: async (returnPath) => storageEvents.push(`login:${returnPath}`),
  });
  await storageSync.handleStorageChange({ key: 'accessToken', newValue: null });
  assert.deepEqual(storageEvents, [
    'clear',
    'login:/dashboard-center/dashboards/20/editor?mode=focus#selected-component',
  ], '跨标签 token 删除必须清响应式会话并保留 returnTo');

  storageEvents.length = 0;
  await storageSync.handleStorageChange({ key: 'accessToken', newValue: 'new-token' });
  assert.deepEqual(
    storageEvents,
    ['set:new-token', 'fetch-user', 'complete'],
    '跨标签 token 换号必须同步 token、拉取用户并显式完成新会话',
  );
  assert.equal(storeToken, 'new-token');
  storageEvents.length = 0;
  await storageSync.handleStorageChange({ key: 'accessToken', newValue: 'new-token' });
  assert.deepEqual(storageEvents, [], '与 store 当前会话相同的 token storage 事件必须无动作');

  storeToken = 'startup-stale-token';
  await storageSync.reconcileStoredToken(null);
  assert.deepEqual(storageEvents, [
    'clear',
    'login:/dashboard-center/dashboards/20/editor?mode=focus#selected-component',
  ], 'ready 前错过 token 删除事件时，启动对账必须清理旧 store 会话');

  storageEvents.length = 0;
  storeToken = 'startup-old-account-token';
  await storageSync.reconcileStoredToken('startup-new-account-token');
  assert.deepEqual(storageEvents, [
    'set:startup-new-account-token',
    'fetch-user',
    'complete',
  ], 'ready 前错过 token 换号事件时，启动对账必须完成新账号会话');

  assert.equal(
    typeof authStorageModule.createExternalSessionCompletion,
    'function',
    '外部会话完成策略必须由可执行共享 helper 统一承载',
  );
  const completionEvents = [];
  let completionRoute = {
    name: 'DashboardEditor',
    meta: { requiresAuth: true },
    query: {},
  };
  const completeExternalSession = authStorageModule.createExternalSessionCompletion({
    fallbackPath: '/workspace',
    getCurrentRoute: () => completionRoute,
    resetSessionRecovery: () => completionEvents.push('reset'),
    replace: async (target) => completionEvents.push(`replace:${target}`),
    reload: () => completionEvents.push('reload'),
  });
  await completeExternalSession();
  assert.deepEqual(completionEvents, ['reset', 'reload'], '受保护页直接换号必须先 reset notice，再硬 reload 一次');

  completionEvents.length = 0;
  completionRoute = {
    name: 'Login',
    meta: { requiresAuth: false },
    query: { returnTo: '/dashboard-center/dashboards/20/editor?mode=focus#selected-component' },
  };
  await completeExternalSession();
  assert.deepEqual(completionEvents, [
    'reset',
    'replace:/dashboard-center/dashboards/20/editor?mode=focus#selected-component',
  ], '登录页接收外部新 token 后必须清 notice 并恢复原深链');

  completionEvents.length = 0;
  completionRoute = { name: 'NotFound', meta: { requiresAuth: false }, query: {} };
  await completeExternalSession();
  assert.deepEqual(completionEvents, ['reset'], '公开非登录页完成外部会话时不得强制导航或 reload');

  const deepReturnPath = '/dashboard-center/dashboards/20/editor?mode=focus#selected-component';
  const flowEvents = [];
  let flowStoreToken = 'flow-old-token';
  let flowRoute = { name: 'DashboardEditor', meta: { requiresAuth: true }, query: {} };
  const flowCompletion = authStorageModule.createExternalSessionCompletion({
    fallbackPath: '/workspace',
    getCurrentRoute: () => flowRoute,
    resetSessionRecovery: () => flowEvents.push('reset'),
    replace: async (target) => flowEvents.push(`replace:${target}`),
    reload: () => flowEvents.push('reload'),
  });
  const flowSync = authStorageModule.createAuthStorageSynchronizer({
    getCurrentToken: () => flowStoreToken,
    setExternalToken: (token) => {
      flowStoreToken = token;
      flowEvents.push(`set:${token}`);
    },
    clearSession: () => {
      flowStoreToken = '';
      flowEvents.push('clear');
    },
    fetchUserInfo: async () => flowEvents.push('fetch-user'),
    completeExternalSession: flowCompletion,
    getCurrentPath: () => deepReturnPath,
    navigateToLogin: async (returnPath) => {
      flowEvents.push(`login:${returnPath}`);
      flowRoute = { name: 'Login', meta: { requiresAuth: false }, query: { returnTo: returnPath } };
    },
  });
  await flowSync.handleStorageChange({ key: 'accessToken', newValue: null });
  await flowSync.handleStorageChange({ key: 'accessToken', newValue: 'flow-new-token' });
  assert.deepEqual(flowEvents, [
    'clear',
    `login:${deepReturnPath}`,
    'set:flow-new-token',
    'fetch-user',
    'reset',
    `replace:${deepReturnPath}`,
  ], 'delete -> Login -> add token -> /me 成功必须清 notice 并恢复原深链');

  const staleMe = createDeferred();
  const raceEvents = [];
  let raceStoreToken = 'race-old-token';
  const raceSync = authStorageModule.createAuthStorageSynchronizer({
    getCurrentToken: () => raceStoreToken,
    setExternalToken: (token) => {
      raceStoreToken = token;
      raceEvents.push(`set:${token}`);
    },
    clearSession: () => {
      raceStoreToken = '';
      raceEvents.push('clear');
    },
    fetchUserInfo: async () => {
      const requestedToken = raceStoreToken;
      raceEvents.push(`fetch:${requestedToken}`);
      if (requestedToken === 'race-stale-token') await staleMe.promise;
    },
    completeExternalSession: async () => raceEvents.push(`complete:${raceStoreToken}`),
    getCurrentPath: () => '/dashboards/20',
    navigateToLogin: async (returnPath) => raceEvents.push(`login:${returnPath}`),
  });
  const staleFetch = raceSync.handleStorageChange({ key: 'accessToken', newValue: 'race-stale-token' });
  await Promise.resolve();
  await raceSync.handleStorageChange({ key: 'accessToken', newValue: 'race-current-token' });
  staleMe.reject(new Error('late stale /me failed'));
  await staleFetch;
  assert.equal(raceStoreToken, 'race-current-token', '迟到旧 /me 不得清理当前 store 会话');
  assert.equal(raceEvents.filter((event) => event === 'clear').length, 0, '迟到旧 /me 失败不得清新会话');
  assert.deepEqual(
    raceEvents.filter((event) => event.startsWith('complete:')),
    ['complete:race-current-token'],
    '迟到旧 /me 不得完成旧会话',
  );

  const staleCompletion = createDeferred();
  const completionRaceEvents = [];
  let completionRaceToken = 'completion-old-token';
  const completionRaceSync = authStorageModule.createAuthStorageSynchronizer({
    getCurrentToken: () => completionRaceToken,
    setExternalToken: (token) => {
      completionRaceToken = token;
      completionRaceEvents.push(`set:${token}`);
    },
    clearSession: () => {
      completionRaceToken = '';
      completionRaceEvents.push('clear');
    },
    fetchUserInfo: async () => completionRaceEvents.push(`fetch:${completionRaceToken}`),
    completeExternalSession: async () => {
      const completingToken = completionRaceToken;
      completionRaceEvents.push(`complete:${completingToken}`);
      if (completingToken === 'completion-stale-token') return staleCompletion.promise;
      return undefined;
    },
    markExternalSessionRetryableError: () => completionRaceEvents.push('error'),
    markExternalSessionReady: () => completionRaceEvents.push(`ready:${completionRaceToken}`),
    getCurrentPath: () => '/dashboards/20',
    navigateToLogin: async (returnPath) => completionRaceEvents.push(`login:${returnPath}`),
    isInvalidSessionError: () => false,
  });
  const staleCompletionRun = completionRaceSync.handleStorageChange({
    key: 'accessToken',
    newValue: 'completion-stale-token',
  });
  await Promise.resolve();
  await completionRaceSync.handleStorageChange({ key: 'accessToken', newValue: 'completion-current-token' });
  staleCompletion.resolve(new Error('late stale completion navigation failure'));
  await staleCompletionRun;
  assert.deepEqual(
    completionRaceEvents,
    [
      'set:completion-stale-token',
      'fetch:completion-stale-token',
      'complete:completion-stale-token',
      'set:completion-current-token',
      'fetch:completion-current-token',
      'complete:completion-current-token',
      'ready:completion-current-token',
    ],
    '迟到旧 completion 的 resolved NavigationFailure 不得把当前外部会话改写为 error',
  );

  const transientFailureEvents = [];
  let transientStoreToken = 'transient-old-token';
  let transientShouldFail = true;
  const transientSync = authStorageModule.createAuthStorageSynchronizer({
    getCurrentToken: () => transientStoreToken,
    setExternalToken: (token) => {
      transientStoreToken = token;
      transientFailureEvents.push(`set:${token}`);
    },
    clearSession: () => {
      transientStoreToken = '';
      transientFailureEvents.push('clear');
    },
    fetchUserInfo: async () => {
      transientFailureEvents.push('fetch-user');
      if (transientShouldFail) throw new Error('temporary /me network failure');
    },
    completeExternalSession: async () => transientFailureEvents.push('complete'),
    markExternalSessionRetryableError: () => transientFailureEvents.push('error'),
    markExternalSessionReady: () => transientFailureEvents.push('ready'),
    getCurrentPath: () => '/dashboards/20',
    navigateToLogin: async (returnPath) => transientFailureEvents.push(`login:${returnPath}`),
    isInvalidSessionError: () => false,
  });
  await transientSync.handleStorageChange({ key: 'accessToken', newValue: 'transient-current-token' });
  assert.equal(transientStoreToken, 'transient-current-token', '当前 token 的瞬时 /me 失败不得清有效会话');
  assert.deepEqual(
    transientFailureEvents,
    ['set:transient-current-token', 'fetch-user', 'error'],
    '瞬时 /me 失败必须进入可重试错误态，且不得级联导航或完成路由',
  );

  transientShouldFail = false;
  await transientSync.reconcileStoredToken('transient-current-token', { force: true });
  assert.equal(transientStoreToken, 'transient-current-token', '同 token 强制重试必须保留当前 storage 会话');
  assert.deepEqual(
    transientFailureEvents,
    [
      'set:transient-current-token',
      'fetch-user',
      'error',
      'set:transient-current-token',
      'fetch-user',
      'complete',
      'ready',
    ],
    '强制重试成功后必须从 error 重新验证、完成原路由并进入 ready',
  );

  const resolvedNavigationEvents = [];
  let resolvedNavigationToken = 'navigation-old-token';
  let resolveNavigationFailure = true;
  const resolvedNavigationCompletion = authStorageModule.createExternalSessionCompletion({
    fallbackPath: '/dashboards',
    getCurrentRoute: () => ({
      name: 'Login',
      meta: { requiresAuth: false },
      query: { returnTo: '/dashboards/20?from=external#target' },
    }),
    resetSessionRecovery: () => resolvedNavigationEvents.push('reset'),
    replace: async (target) => {
      resolvedNavigationEvents.push(`replace:${target}`);
      return resolveNavigationFailure ? new Error('resolved navigation failure') : undefined;
    },
    reload: () => resolvedNavigationEvents.push('reload'),
  });
  const resolvedNavigationSync = authStorageModule.createAuthStorageSynchronizer({
    getCurrentToken: () => resolvedNavigationToken,
    setExternalToken: (token) => {
      resolvedNavigationToken = token;
      resolvedNavigationEvents.push('verifying');
    },
    clearSession: () => { resolvedNavigationToken = ''; },
    fetchUserInfo: async () => resolvedNavigationEvents.push('fetch-user'),
    completeExternalSession: resolvedNavigationCompletion,
    markExternalSessionRetryableError: () => resolvedNavigationEvents.push('error'),
    markExternalSessionReady: () => resolvedNavigationEvents.push('ready'),
    getCurrentPath: () => '/login?returnTo=%2Fdashboards',
    navigateToLogin: async () => undefined,
    isInvalidSessionError: () => false,
  });
  await resolvedNavigationSync.handleStorageChange({ key: 'accessToken', newValue: 'navigation-current-token' });
  assert.deepEqual(
    resolvedNavigationEvents,
    ['verifying', 'fetch-user', 'reset', 'replace:/dashboards/20?from=external#target', 'error'],
    '真实 completion 链路中 Vue Router resolve NavigationFailure 时不得误标 ready',
  );
  resolveNavigationFailure = false;
  await resolvedNavigationSync.reconcileStoredToken('navigation-current-token', { force: true });
  assert.deepEqual(
    resolvedNavigationEvents.slice(-5),
    ['verifying', 'fetch-user', 'reset', 'replace:/dashboards/20?from=external#target', 'ready'],
    '导航真正成功后外部会话才能从 error 进入 ready',
  );

  transientFailureEvents.length = 0;
  const invalidSessionSync = authStorageModule.createAuthStorageSynchronizer({
    getCurrentToken: () => transientStoreToken,
    setExternalToken: (token) => { transientStoreToken = token; },
    clearSession: () => {
      transientStoreToken = '';
      transientFailureEvents.push('clear');
    },
    fetchUserInfo: async () => { throw new Error('definitive unauthorized'); },
    completeExternalSession: async () => transientFailureEvents.push('complete'),
    getCurrentPath: () => '/dashboards/20',
    navigateToLogin: async (returnPath) => transientFailureEvents.push(`login:${returnPath}`),
    isInvalidSessionError: () => true,
  });
  await invalidSessionSync.handleStorageChange({ key: 'accessToken', newValue: 'invalid-current-token' });
  assert.deepEqual(transientFailureEvents, ['clear', 'login:/dashboards/20'], '明确无效会话才允许清 token 并导航登录');

  const { canApplyResourceRequest } = resourceGuardModule;
  assert.equal(canApplyResourceRequest({
    requestedResourceId: '20', currentResourceId: '20', requestedGeneration: 2, currentGeneration: 2, requestVersionCurrent: true,
  }), true);
  assert.equal(canApplyResourceRequest({
    requestedResourceId: '20', currentResourceId: '21', requestedGeneration: 2, currentGeneration: 3, requestVersionCurrent: false,
  }), false, '迟到旧资源错误不得作用于新看板');
  assert.equal(canApplyResourceRequest({
    requestedResourceId: '20', currentResourceId: '20', requestedGeneration: 2, currentGeneration: 3, requestVersionCurrent: true,
  }), false, '同看板旧 generation 请求不得回写当前状态');
  assert.equal(canApplyResourceRequest({
    requestedResourceId: '20', currentResourceId: '21', requestedGeneration: 3, currentGeneration: 3, requestVersionCurrent: true,
  }), false, '旧看板请求即使 generation 相同也不得回写新路由');

  const {
    ApiError,
    attemptResourceStatusNavigation,
    createApiError,
    isRequestCanceled,
    loginErrorMessage,
    resourceStatusPath,
  } = apiErrorModule;
  assert.equal(
    typeof attemptResourceStatusNavigation,
    'function',
    '资源状态导航必须由可执行 helper 统一解释 Vue Router 的完成结果',
  );
  const { parseApiEnvelope } = apiEnvelopeModule;
  assert.deepEqual(parseApiEnvelope({ code: 0, data: { ok: true } }), {
    kind: 'success',
    code: 0,
    data: { ok: true },
    payload: { code: 0, data: { ok: true } },
  });
  assert.equal(parseApiEnvelope({ code: '401' }).kind, 'failure', '受控数字字符串 401 必须是业务失败，即使缺 data');
  assert.equal(parseApiEnvelope({ code: 401 }).kind, 'failure', '数值 401 必须是业务失败，即使缺 data');
  for (const invalidCode of [null, false, '', Number.NaN, Number.POSITIVE_INFINITY, '401x']) {
    assert.equal(parseApiEnvelope({ code: invalidCode, data: null }).kind, 'invalid', `非法 code 必须拒绝: ${String(invalidCode)}`);
  }
  assert.equal(parseApiEnvelope({ code: 0 }).kind, 'invalid', '成功 code0 缺 data 必须拒绝');

  const parsingCause = new SyntaxError('Unexpected token < in JSON');
  const causedError = createApiError({ status: 200, payload: null, cause: parsingCause });
  assert.equal(causedError.cause, parsingCause, 'ApiError 必须保留底层 cause');
  assert.equal(causedError.message, '请求失败，请稍后重试', 'cause 不得泄露到用户消息');
  const canceledCause = { name: 'CanceledError', code: 'ERR_CANCELED', message: 'canceled' };
  assert.equal(isRequestCanceled(canceledCause), true, '原始 Axios 取消错误必须可识别');
  assert.equal(
    isRequestCanceled(createApiError({ status: 0, payload: null, cause: canceledCause })),
    true,
    '统一 ApiError 包装后仍必须沿 cause 识别正常取消',
  );
  assert.equal(isRequestCanceled(causedError), false, '普通解析或网络错误不得被误判为取消');
  const businessUnauthorized = createApiError({
    status: 200,
    payload: {
      code: 401,
      message: 'token expired at auth.service.ts:42',
      requestId: 'req-401',
      data: { reason: 'expired' },
    },
  });
  assert.ok(businessUnauthorized instanceof ApiError, '业务失败必须抛统一 ApiError');
  assert.deepEqual(
    {
      status: businessUnauthorized.status,
      code: businessUnauthorized.code,
      message: businessUnauthorized.message,
      requestId: businessUnauthorized.requestId,
      data: businessUnauthorized.data,
    },
    {
      status: 200,
      code: 401,
      message: '登录状态已失效，请重新登录',
      requestId: 'req-401',
      data: { reason: 'expired' },
    },
    'HTTP 200 + 业务 code 401 不能当成功，且不得泄露技术消息',
  );
  assert.equal(apiErrorModule.apiErrorStatus(businessUnauthorized), 401, 'HTTP 200 时必须使用业务 code 401');
  const enumerationSafeForbidden = createApiError({
    status: 403,
    payload: { code: 404, message: '看板不存在', requestId: 'req-hidden', data: null },
  });
  assert.equal(apiErrorModule.apiErrorStatus(enumerationSafeForbidden), 403, 'HTTP 403 必须优先于冲突的业务 code 404');
  assert.equal(resourceStatusPath(enumerationSafeForbidden), '/forbidden', '防枚举 HTTP 403 不得被猜成 404');
  assert.equal(enumerationSafeForbidden.message, '没有权限访问该内容', '防枚举响应不得泄露“不存在”语义');
  const resourceNavigationTargets = [];
  assert.equal(
    await attemptResourceStatusNavigation(enumerationSafeForbidden, async (path) => {
      resourceNavigationTargets.push(path);
      return undefined;
    }),
    true,
    'router.replace 真正成功时资源状态导航才算成功',
  );
  assert.equal(
    await attemptResourceStatusNavigation(
      createApiError({ status: 404, payload: { code: 404 } }),
      async (path) => {
        resourceNavigationTargets.push(path);
        return new Error('router resolved NavigationFailure');
      },
    ),
    false,
    'router.replace resolve NavigationFailure 时资源状态导航必须失败',
  );
  assert.equal(
    await attemptResourceStatusNavigation(enumerationSafeForbidden, async () => {
      throw new Error('router rejected navigation');
    }),
    false,
    'router.replace reject 时资源状态导航必须失败且不得向加载 catch 外逃逸',
  );
  assert.equal(
    await attemptResourceStatusNavigation(createApiError({ status: 500, payload: { code: 500 } }), async () => {
      throw new Error('非资源错误不应尝试导航');
    }),
    false,
    '非 403/404 错误不得触发资源状态导航',
  );
  assert.deepEqual(resourceNavigationTargets, ['/forbidden', '/not-found']);
  assert.equal(loginErrorMessage(businessUnauthorized), '用户名或密码不正确');
  assert.equal(
    loginErrorMessage(createApiError({ status: 0, payload: null })),
    '无法连接服务器，请检查网络后重试',
  );
  assert.equal(
    loginErrorMessage(createApiError({ status: 503, payload: { code: 503, message: '<html>upstream failed</html>' } })),
    '服务暂时不可用，请稍后重试',
  );

  const portalLoginLoading = { value: false };
  const portalLoginError = { value: '' };
  const portalLoginCalls = [];
  const portalLoginReplacements = [];
  let resolvePortalLogin;
  const portalLoginPromise = new Promise((resolveLogin) => {
    resolvePortalLogin = resolveLogin;
  });
  const submitPortalLogin = portalLoginSubmissionModule.createPortalLoginSubmission({
    loading: portalLoginLoading,
    errorMessage: portalLoginError,
    getReturnTarget: () => '/dashboards/20?qa=task3#return-check',
    login: async (username, password) => {
      portalLoginCalls.push({ username, password });
      await portalLoginPromise;
    },
    router: {
      replace: async (target) => { portalLoginReplacements.push(target); },
    },
  });
  const firstPortalSubmit = submitPortalLogin({ username: 'portal-user', password: 'portal-pass' });
  const duplicatePortalSubmit = submitPortalLogin({ username: 'portal-user', password: 'portal-pass' });
  assert.equal(portalLoginCalls.length, 1, 'Portal click/Enter 重复提交必须只发送一个登录请求');
  assert.equal(portalLoginLoading.value, true, 'Portal 登录请求期间必须立即进入 loading');
  await duplicatePortalSubmit;
  resolvePortalLogin();
  await firstPortalSubmit;
  assert.deepEqual(portalLoginReplacements, ['/dashboards/20?qa=task3#return-check'], 'Portal 成功登录必须精确 replace 完整深链');
  assert.equal(portalLoginLoading.value, false, 'Portal 登录完成后必须退出 loading');
  const acceptedCredentials = portalLoginCalls[0];

  const portalCredentialError = { value: '' };
  const submitPortalInvalidLogin = portalLoginSubmissionModule.createPortalLoginSubmission({
    loading: { value: false },
    errorMessage: portalCredentialError,
    getReturnTarget: () => '/dashboards/20?qa=task3#return-check',
    login: async () => {
      throw createApiError({ status: 401, payload: { code: 401, message: 'invalid credentials' } });
    },
    router: { replace: async () => { throw new Error('凭据错误不得导航'); } },
  });
  await submitPortalInvalidLogin({ username: 'portal-user', password: 'wrong' });
  assert.equal(portalCredentialError.value, '用户名或密码不正确', 'Portal 错误凭据必须进入稳定中文 alert');

  const portalNavigationError = { value: '' };
  const portalNavigationPending = { value: false };
  const portalNavigationCalls = [];
  let portalNavigationLoginCalls = 0;
  let portalReturnTarget = '/dashboards/20?qa=navigation-retry#original';
  const submitPortalNavigationRetry = portalLoginSubmissionModule.createPortalLoginSubmission({
    loading: { value: false },
    errorMessage: portalNavigationError,
    navigationPending: portalNavigationPending,
    isAuthenticated: () => true,
    getReturnTarget: () => portalReturnTarget,
    login: async () => { portalNavigationLoginCalls += 1; },
    router: {
      replace: async (target) => {
        portalNavigationCalls.push(target);
        if (portalNavigationCalls.length === 1) throw new Error('router rejected navigation');
      },
    },
  });
  await submitPortalNavigationRetry(acceptedCredentials);
  assert.equal(portalNavigationLoginCalls, 1, 'Portal 第一次导航失败前必须且只能认证一次');
  assert.equal(portalNavigationPending.value, true, 'Portal 认证成功但导航失败后必须进入继续进入状态');
  assert.equal(portalNavigationError.value, '登录成功，但页面跳转失败，请重试进入', 'Portal 导航错误不得误报为登录失败');
  portalReturnTarget = '/dashboards/changed-after-login';
  await submitPortalNavigationRetry(acceptedCredentials);
  assert.equal(portalNavigationLoginCalls, 1, 'Portal 重试进入不得再次发送登录请求');
  assert.deepEqual(
    portalNavigationCalls,
    ['/dashboards/20?qa=navigation-retry#original', '/dashboards/20?qa=navigation-retry#original'],
    'Portal 重试必须复用认证前捕获的原安全 return path',
  );
  assert.equal(portalNavigationPending.value, false, 'Portal 导航重试成功后必须退出继续进入状态');
  assert.equal(portalNavigationError.value, '', 'Portal 导航重试成功后必须清除导航错误');

  const adminNavigationLoading = { value: false };
  const adminNavigationError = { value: '' };
  const adminNavigationPending = { value: false };
  const adminNavigationCalls = [];
  let adminNavigationLoginCalls = 0;
  let adminReturnTarget = '/dashboard-center/dashboards/20/editor?qa=navigation-retry#original';
  const submitAdminNavigationRetry = adminLoginSubmissionModule.createAdminLoginSubmission({
    loading: adminNavigationLoading,
    errorMessage: adminNavigationError,
    navigationPending: adminNavigationPending,
    isAuthenticated: () => true,
    getReturnTarget: () => adminReturnTarget,
    login: async () => { adminNavigationLoginCalls += 1; },
    router: {
      replace: async (target) => {
        adminNavigationCalls.push(target);
        if (adminNavigationCalls.length === 1) throw new Error('router rejected navigation');
      },
    },
  });
  await submitAdminNavigationRetry(acceptedCredentials);
  assert.equal(adminNavigationLoginCalls, 1, 'Admin 第一次导航失败前必须且只能认证一次');
  assert.equal(adminNavigationPending.value, true, 'Admin 认证成功但导航失败后必须进入继续进入状态');
  assert.equal(adminNavigationError.value, '登录成功，但页面跳转失败，请重试进入', 'Admin 导航错误不得误报为登录失败');
  adminReturnTarget = '/workspace?changed=after-login';
  await submitAdminNavigationRetry(acceptedCredentials);
  assert.equal(adminNavigationLoginCalls, 1, 'Admin 重试进入不得再次发送登录请求');
  assert.deepEqual(
    adminNavigationCalls,
    [
      '/dashboard-center/dashboards/20/editor?qa=navigation-retry#original',
      '/dashboard-center/dashboards/20/editor?qa=navigation-retry#original',
    ],
    'Admin 重试必须复用认证前捕获的原安全 return path',
  );
  assert.equal(adminNavigationPending.value, false, 'Admin 导航重试成功后必须退出继续进入状态');
  assert.equal(adminNavigationError.value, '', 'Admin 导航重试成功后必须清除导航错误');

  async function exerciseClearedNavigationSession(createSubmission, label, initialTarget, nextTarget) {
    const navigationPending = { value: false };
    const errorMessage = { value: '' };
    const navigationTargets = [];
    let authenticated = false;
    let loginCalls = 0;
    let returnTarget = initialTarget;
    const submit = createSubmission({
      loading: { value: false },
      errorMessage,
      navigationPending,
      isAuthenticated: () => authenticated,
      getReturnTarget: () => returnTarget,
      login: async () => {
        loginCalls += 1;
        if (loginCalls === 2) {
          assert.equal(navigationPending.value, false, `${label}: 重新认证前必须退出失效的继续进入状态`);
        }
        authenticated = true;
      },
      router: {
        replace: async (target) => {
          navigationTargets.push(target);
          return navigationTargets.length === 1
            ? new Error('router resolved NavigationFailure')
            : undefined;
        },
      },
    });

    await submit(acceptedCredentials);
    assert.equal(loginCalls, 1, `${label}: 首次导航失败前必须完成认证`);
    assert.equal(navigationPending.value, true, `${label}: 首次导航失败必须允许继续进入`);

    authenticated = false;
    returnTarget = nextTarget;
    await submit(acceptedCredentials);
    assert.equal(loginCalls, 2, `${label}: pending 期间会话被清除后必须重新登录`);
    assert.deepEqual(
      navigationTargets,
      [initialTarget, nextTarget],
      `${label}: 重新认证必须丢弃旧 pending return path 并捕获当前目标`,
    );
    assert.equal(navigationPending.value, false, `${label}: 重新认证并导航成功后必须退出继续进入状态`);
    assert.equal(errorMessage.value, '', `${label}: 重新认证并导航成功后必须清除旧导航错误`);
  }

  await exerciseClearedNavigationSession(
    portalLoginSubmissionModule.createPortalLoginSubmission,
    'Portal',
    '/dashboards/20?qa=stale-navigation#old',
    '/dashboards/21?qa=fresh-navigation#new',
  );
  await exerciseClearedNavigationSession(
    adminLoginSubmissionModule.createAdminLoginSubmission,
    'Admin',
    '/dashboard-center/dashboards/20/editor?qa=stale-navigation#old',
    '/dashboard-center/dashboards/21/editor?qa=fresh-navigation#new',
  );
  assert.equal(resourceStatusPath(createApiError({ status: 403, payload: { code: 403, message: '无权访问' } })), '/forbidden');
  assert.equal(resourceStatusPath(createApiError({ status: 404, payload: { code: 404, message: '不存在' } })), '/not-found');
  assert.equal(resourceStatusPath(createApiError({ status: 500, payload: { code: 500 } })), null);
  assert.equal(
    createApiError({ status: 403, payload: { code: 403, requestId: '', data: null }, requestId: 'header-request-id' }).requestId,
    'header-request-id',
    '空 body requestId 必须回退到有效响应头 requestId',
  );

  const originalFetch = globalThis.fetch;
  const originalWindow = globalThis.window;
  const originalLocalStorage = globalThis.localStorage;
  let clientToken = 'portal-client-token';
  let clientEvents = [];
  try {
    globalThis.window = {};
    globalThis.localStorage = {
      getItem: (key) => key === 'accessToken' ? clientToken : null,
      setItem: () => {},
      removeItem: () => {},
    };
    const portalNavigationGate = createDeferred();
    portalApiModule.configureSessionRecovery({
      getActiveToken: () => clientToken,
      clearSession: () => {
        clientEvents.push('clear');
        clientToken = '';
      },
      showSessionExpired: () => clientEvents.push('show'),
      getCurrentPath: () => '/dashboards/20?from=recent#page2',
      navigateToLogin: async (returnPath) => {
        clientEvents.push(`navigate:${returnPath}`);
        await portalNavigationGate.promise;
      },
    });

    globalThis.fetch = async () => new Response(null, {
      status: 304,
      headers: { etag: 'W/"portal-revision"', 'x-request-id': 'req-portal-304' },
    });
    assert.deepEqual(
      await portalApiModule.apiGetRaw('/api/portal/dashboards/20/revisions'),
      {
        status: 304,
        etag: 'W/"portal-revision"',
        code: 0,
        message: 'not modified',
        data: null,
        requestId: 'req-portal-304',
      },
      'Portal raw304 必须保留 ETag 与 header requestId',
    );

    globalThis.fetch = async () => new Response(JSON.stringify({
      code: 404,
      message: '看板不存在',
      requestId: 'req-hidden-dashboard',
      data: null,
    }), {
      status: 403,
      headers: { 'Content-Type': 'application/json' },
    });
    await assert.rejects(
      () => portalApiModule.apiGetRaw('/api/portal/dashboards/20/revisions'),
      (error) => error instanceof portalApiModule.ApiError
        && error.status === 403
        && error.code === 404
        && error.message === '没有权限访问该内容',
      'Portal revision client 必须忠实保留 HTTP 403，不得按 body code404 猜测资源不存在',
    );
    assert.equal(clientToken, 'portal-client-token', 'Portal revision 403 必须保留 token');
    assert.deepEqual(clientEvents, [], 'Portal revision 403 不得触发 session recovery');

    globalThis.fetch = async () => new Response(JSON.stringify({ code: 401, message: '会话过期' }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
    await assert.rejects(
      () => portalApiModule.apiGet('/api/portal/strict-envelope', { skipSessionRecovery: true }),
      (error) => error instanceof portalApiModule.ApiError && error.code === 401,
      'HTTP200 非零合法 code 即使缺 data 也必须失败',
    );
    for (const payload of [
      { code: null, data: {} },
      { code: false, data: {} },
      { code: '', data: {} },
      { code: 0 },
    ]) {
      globalThis.fetch = async () => new Response(JSON.stringify(payload), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
      await assert.rejects(
        () => portalApiModule.apiGet('/api/portal/strict-envelope'),
        (error) => error instanceof portalApiModule.ApiError && error.status === 200,
        `Portal 非法 envelope 必须抛 ApiError: ${JSON.stringify(payload)}`,
      );
    }
    globalThis.fetch = async () => new Response(null, { status: 204 });
    await assert.rejects(
      () => portalApiModule.apiGet('/api/portal/unexpected-204'),
      (error) => error instanceof portalApiModule.ApiError && error.status === 204,
      'Portal 意外 204 必须抛 ApiError',
    );

    const portalFetchCause = new Error('socket closed');
    globalThis.fetch = async () => { throw portalFetchCause; };
    await assert.rejects(
      () => portalApiModule.apiGet('/api/portal/network-failure'),
      (error) => error instanceof portalApiModule.ApiError && error.cause === portalFetchCause,
      'Portal fetch 拒绝必须归一 ApiError 并保留 cause',
    );
    const bodyReadCause = new Error('body stream aborted');
    globalThis.fetch = async () => ({
      status: 200,
      ok: true,
      headers: new Headers(),
      text: async () => { throw bodyReadCause; },
    });
    await assert.rejects(
      () => portalApiModule.apiGet('/api/portal/body-read-failure'),
      (error) => error instanceof portalApiModule.ApiError && error.cause === bodyReadCause,
      'Portal response.text 拒绝必须归一 ApiError 并保留 cause',
    );
    const bodyReadAbort = new DOMException('superseded by newer linkage request', 'AbortError');
    globalThis.fetch = async () => ({
      status: 200,
      ok: true,
      headers: new Headers(),
      text: async () => { throw bodyReadAbort; },
    });
    await assert.rejects(
      () => portalApiModule.apiGet('/api/portal/body-read-abort'),
      (error) => error === bodyReadAbort && error.name === 'AbortError',
      'Portal response.text AbortError 必须原样抛出，供主动取消路径静默处理',
    );

    globalThis.fetch = async () => new Response('not-json', {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
    await assert.rejects(
      () => portalApiModule.apiGetRaw('/api/portal/dashboards/20/revisions'),
      (error) => error instanceof portalApiModule.ApiError && error.status === 200 && error.cause instanceof SyntaxError,
      'Portal raw client 的无效 JSON 必须抛 ApiError，不能伪装为成功空数据',
    );
    assert.deepEqual(clientEvents, [], '非 401 解析失败不得触发会话恢复');

    globalThis.fetch = async () => new Response(JSON.stringify({
      code: 401,
      message: '凭据错误',
      requestId: 'req-login-401',
      data: null,
    }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    });
    await assert.rejects(
      () => portalApiModule.apiPost('/api/common/auth/login', {}, { skipSessionRecovery: true }),
      (error) => error instanceof portalApiModule.ApiError && error.code === 401,
      '登录接口 401 仍必须抛 ApiError',
    );
    assert.deepEqual(clientEvents, [], '登录接口 401 不得清 session、显示过期说明或导航');

    globalThis.fetch = async () => new Response(null, { status: 401 });
    const protected401 = portalApiModule.apiGet('/api/portal/dashboards');
    await assertPromisePending(protected401, '已处理的受保护 401 必须在 client 层静默，不得进入旧页面 catch');
    assert.deepEqual(
      clientEvents,
      ['clear', 'show', 'navigate:/dashboards/20?from=recent#page2'],
      '空响应体的 HTTP 401 也必须进入唯一 coordinator',
    );
    portalNavigationGate.resolve();
    await Promise.resolve();

    clientToken = 'portal-business-token';
    clientEvents = [];
    const portalBusinessNavigationGate = createDeferred();
    portalApiModule.configureSessionRecovery({
      getActiveToken: () => clientToken,
      clearSession: () => {
        clientEvents.push('clear');
        clientToken = '';
      },
      showSessionExpired: () => clientEvents.push('show'),
      getCurrentPath: () => '/dashboards/20?from=recent#page2',
      navigateToLogin: async (returnPath) => {
        clientEvents.push(`navigate:${returnPath}`);
        await portalBusinessNavigationGate.promise;
      },
    });
    globalThis.fetch = async () => new Response(JSON.stringify({
      code: 401,
      message: 'expired token at auth.ts:1',
      requestId: 'req-business-401',
      data: { reason: 'expired' },
    }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
    await assert.rejects(
      () => portalApiModule.apiGet('/api/portal/dashboards', { skipSessionRecovery: true }),
      (error) => error instanceof portalApiModule.ApiError
        && error.status === 200
        && error.code === 401
        && error.requestId === 'req-business-401'
        && error.data?.reason === 'expired',
      'Portal client 不得把 HTTP 200 + 业务 401 当成功，且必须保留 ApiError 字段',
    );
    assert.deepEqual(clientEvents, [], '显式 skip 的业务 401 必须正常 reject 且不触发 coordinator');

    const protectedBusiness401 = portalApiModule.apiGet('/api/portal/dashboards');
    await assertPromisePending(protectedBusiness401, '已处理的 HTTP 200 + 业务 401 也必须在 client 层静默');
    assert.deepEqual(
      clientEvents,
      ['clear', 'show', 'navigate:/dashboards/20?from=recent#page2'],
      'HTTP 200 + 业务 401 也必须进入唯一 coordinator',
    );
    portalBusinessNavigationGate.resolve();
    await Promise.resolve();
  } finally {
    globalThis.fetch = originalFetch;
    if (originalWindow === undefined) delete globalThis.window;
    else globalThis.window = originalWindow;
    if (originalLocalStorage === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = originalLocalStorage;
  }

  const axiosAdapter = (status, data, headers = {}) => async (config) => ({
    data,
    status,
    statusText: String(status),
    headers,
    config,
    request: {},
  });
  const axiosErrorAdapter = (status, data, headers = {}) => async (config) => {
    const error = new Error(`Request failed with status ${status}`);
    error.config = config;
    error.response = {
      data,
      status,
      statusText: String(status),
      headers,
      config,
      request: {},
    };
    throw error;
  };

  const originalRawLocalStorage = globalThis.localStorage;
  try {
    globalThis.localStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
    await assert.rejects(
      () => adminClientModule.requestRaw({
        url: '/api/admin/raw-invalid-json',
        method: 'GET',
        suppressErrorMessage: true,
        adapter: axiosAdapter(200, 'not-json', { etag: 'W/"invalid"' }),
      }),
      (error) => error instanceof adminClientModule.ApiError && error.status === 200 && error.cause instanceof TypeError,
      'Admin requestRaw 的 HTTP 200 非 JSON 必须抛 ApiError',
    );
    await assert.rejects(
      () => adminClientModule.requestRaw({
        url: '/api/admin/raw-empty',
        method: 'GET',
        suppressErrorMessage: true,
        adapter: axiosAdapter(200, ''),
      }),
      (error) => error instanceof adminClientModule.ApiError && error.status === 200 && error.cause instanceof TypeError,
      'Admin requestRaw 的 HTTP 200 空响应必须抛 ApiError',
    );
    const notModified = await adminClientModule.requestRaw({
      url: '/api/admin/raw-not-modified',
      method: 'GET',
      suppressErrorMessage: true,
      adapter: axiosAdapter(304, '', { etag: 'W/"revision-7"' }),
    });
    assert.deepEqual(
      notModified,
      { status: 304, etag: 'W/"revision-7"', data: null },
      'Admin requestRaw 必须保留 304/ETag 语义',
    );
    await assert.rejects(
      () => adminClientModule.requestRaw({
        url: '/api/admin/raw-unexpected-204',
        method: 'GET',
        suppressErrorMessage: true,
        adapter: axiosAdapter(204, ''),
      }),
      (error) => error instanceof adminClientModule.ApiError && error.status === 204,
      'Admin requestRaw 意外 204 必须抛 ApiError',
    );
    const axiosNetworkCause = new Error('admin axios socket closed');
    await assert.rejects(
      () => adminClientModule.requestRaw({
        url: '/api/admin/raw-network-failure',
        method: 'GET',
        suppressErrorMessage: true,
        adapter: async () => { throw axiosNetworkCause; },
      }),
      (error) => error instanceof adminClientModule.ApiError && error.cause === axiosNetworkCause,
      'Admin Axios 网络失败必须归一 ApiError 并保留 cause',
    );
  } finally {
    if (originalRawLocalStorage === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = originalRawLocalStorage;
  }

  const originalAdminFetch = globalThis.fetch;
  const originalAdminWindow = globalThis.window;
  const originalAdminLocalStorage = globalThis.localStorage;
  let adminToken = 'admin-wave-token';
  let adminStoreToken = 'pinia-stale-token';
  let adminEvents = [];
  try {
    globalThis.window = {};
    globalThis.localStorage = {
      getItem: (key) => key === 'accessToken' ? adminToken : null,
      setItem: () => {},
      removeItem: () => {},
    };
    const adminNavigationGate = createDeferred();
    adminClientModule.configureSessionRecovery({
      getActiveToken: () => adminToken,
      clearSession: () => {
        adminEvents.push('clear');
        adminToken = '';
        adminStoreToken = '';
      },
      showSessionExpired: () => adminEvents.push('show'),
      getCurrentPath: () => '/dashboard-center/dashboards/20/editor?mode=focus#selected-component',
      navigateToLogin: async (returnPath) => {
        adminEvents.push(`navigate:${returnPath}`);
        await adminNavigationGate.promise;
      },
    });

    globalThis.fetch = async () => new Response(JSON.stringify({ code: 401, message: '会话过期' }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
    await assert.rejects(
      () => adminClientModule.fetchGet('/api/admin/strict-envelope', { skipSessionRecovery: true }),
      (error) => error instanceof adminClientModule.ApiError && error.code === 401,
      'Admin fetch HTTP200 非零 code 缺 data 必须失败',
    );
    for (const payload of [{ code: null, data: {} }, { code: false, data: {} }, { code: '' }, { code: 0 }]) {
      globalThis.fetch = async () => new Response(JSON.stringify(payload), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
      await assert.rejects(
        () => adminClientModule.fetchGet('/api/admin/invalid-envelope'),
        (error) => error instanceof adminClientModule.ApiError && error.status === 200,
        `Admin fetch 非法 envelope 必须失败: ${JSON.stringify(payload)}`,
      );
    }
    globalThis.fetch = async () => new Response(null, { status: 204 });
    await assert.rejects(
      () => adminClientModule.fetchGet('/api/admin/unexpected-204'),
      (error) => error instanceof adminClientModule.ApiError && error.status === 204,
      'Admin fetch 意外 204 必须失败',
    );
    const adminFetchCause = new Error('admin fetch socket closed');
    globalThis.fetch = async () => { throw adminFetchCause; };
    await assert.rejects(
      () => adminClientModule.fetchGet('/api/admin/network-failure'),
      (error) => error instanceof adminClientModule.ApiError && error.cause === adminFetchCause,
      'Admin fetch 拒绝必须保留 cause',
    );
    const adminBodyCause = new Error('admin body stream aborted');
    globalThis.fetch = async () => ({
      status: 200,
      ok: true,
      headers: new Headers(),
      text: async () => { throw adminBodyCause; },
    });
    await assert.rejects(
      () => adminClientModule.fetchGet('/api/admin/body-read-failure'),
      (error) => error instanceof adminClientModule.ApiError && error.cause === adminBodyCause,
      'Admin response.text 拒绝必须保留 cause',
    );

    globalThis.fetch = async () => new Response(JSON.stringify({
      code: 401,
      message: '业务会话过期',
      requestId: 'req-admin-fetch-401',
      data: null,
    }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
    const axios401 = adminClientModule.axiosGet('/api/admin/axios-protected', undefined, {
      adapter: axiosErrorAdapter(401, {
        code: 401,
        message: '未登录',
        requestId: 'req-admin-axios-401',
        data: null,
      }),
    });
    const fetchBusiness401 = adminClientModule.fetchGet('/api/admin/fetch-protected');
    await assertPromisePending(Promise.all([axios401, fetchBusiness401]), 'Admin Axios/fetch 已处理 401 必须在 client 层静默');
    assert.deepEqual(
      adminEvents,
      ['clear', 'show', 'navigate:/dashboard-center/dashboards/20/editor?mode=focus#selected-component'],
      'Admin HTTP 401 + HTTP 200/code401 跨客户端并发只能 clear/show/navigate 各一次',
    );
    assert.equal(adminStoreToken, '', 'Admin coordinator 清理必须同步响应式 store');
    adminNavigationGate.resolve();
    await Promise.resolve();

    adminToken = 'admin-old-token';
    adminStoreToken = 'admin-old-token';
    adminEvents = [];
    adminClientModule.resetSessionRecovery();
    let releaseLate401;
    const lateOld401 = adminClientModule.axiosGet('/api/admin/late-old-token', undefined, {
      adapter: (config) => new Promise((resolveResponse) => {
        releaseLate401 = () => resolveResponse({
          data: { code: 401, message: '旧请求已过期', requestId: 'req-late-old', data: null },
          status: 401,
          statusText: '401',
          headers: {},
          config,
          request: {},
        });
      }),
    });
    for (let index = 0; index < 5 && !releaseLate401; index += 1) await Promise.resolve();
    assert.equal(typeof releaseLate401, 'function', '迟到 401 adapter 必须已捕获旧 token 请求');
    adminToken = 'admin-new-token';
    adminStoreToken = 'admin-new-token';
    adminClientModule.resetSessionRecovery();
    releaseLate401();
    await assertPromisePending(lateOld401, '旧 token 的迟到 401 必须静默');
    assert.deepEqual(adminEvents, [], '旧 token 的迟到 401 不得再次提示或导航');
    assert.equal(adminToken, 'admin-new-token', '旧 token 的迟到 401 不得清 storage 新 token');
    assert.equal(adminStoreToken, 'admin-new-token', '旧 token 的迟到 401 不得清响应式新会话');

    globalThis.fetch = async () => new Response(JSON.stringify({
      code: 401,
      message: '新会话过期',
      requestId: 'req-admin-new-401',
      data: null,
    }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    });
    const newSession401 = adminClientModule.fetchGet('/api/admin/new-session-protected');
    await assertPromisePending(newSession401, '新 token 401 必须进入静默 handled 状态');
    assert.deepEqual(
      adminEvents,
      ['clear', 'show', 'navigate:/dashboard-center/dashboards/20/editor?mode=focus#selected-component'],
      '新 token 的独立 401 必须能够开启下一波恢复',
    );

    adminToken = 'admin-login-token';
    adminStoreToken = 'admin-login-token';
    adminEvents = [];
    adminClientModule.resetSessionRecovery();
    await assert.rejects(
      () => adminClientModule.axiosGet('/api/common/auth/login', undefined, {
        skipSessionRecovery: true,
        suppressErrorMessage: true,
        adapter: axiosErrorAdapter(401, { code: 401, message: '凭据错误', requestId: 'req-admin-login', data: null }),
      }),
      (error) => error instanceof adminClientModule.ApiError && error.code === 401,
      'Admin 登录 401 必须正常 reject ApiError',
    );
    assert.deepEqual(adminEvents, [], 'Admin 登录 401 不得触发全局 session recovery');
  } finally {
    globalThis.fetch = originalAdminFetch;
    if (originalAdminWindow === undefined) delete globalThis.window;
    else globalThis.window = originalAdminWindow;
    if (originalAdminLocalStorage === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = originalAdminLocalStorage;
  }

  let receivedUpload;
  const uploadServer = createServer((request, response) => {
    const chunks = [];
    request.on('data', (chunk) => chunks.push(chunk));
    request.on('end', () => {
      receivedUpload = {
        url: request.url,
        contentType: request.headers['content-type'] || '',
        body: Buffer.concat(chunks).toString('utf8'),
      };
      response.writeHead(200, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify({ code: 0, message: 'success', data: { sourceId: 'uploaded' } }));
    });
  });
  await new Promise((resolveListen, rejectListen) => {
    uploadServer.once('error', rejectListen);
    uploadServer.listen(0, '127.0.0.1', resolveListen);
  });
  const uploadAddress = uploadServer.address();
  assert.ok(uploadAddress && typeof uploadAddress === 'object');
  const uploadBase = `http://127.0.0.1:${uploadAddress.port}`;
  const originalUploadLocalStorage = globalThis.localStorage;
  try {
    globalThis.localStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
    const actualUploadModule = await bundleSource(
      `export { uploadDataSourceFile } from './apps/admin/src/services/dataCenter.ts';`,
      'adminUploadActual.mjs',
      {
        define: { 'import.meta.env.VITE_API_BASE': JSON.stringify(uploadBase) },
        plugins: [adminRuntimePlugin],
      },
    );
    const uploadFormData = new FormData();
    uploadFormData.append('file', new Blob(['dashboard-data']), 'dashboard.csv');
    await actualUploadModule.uploadDataSourceFile(uploadFormData);
  } finally {
    if (originalUploadLocalStorage === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = originalUploadLocalStorage;
    await new Promise((resolveClose) => uploadServer.close(resolveClose));
  }
  assert.equal(receivedUpload?.url, '/api/admin/data-sources/upload');
  assert.match(receivedUpload?.contentType || '', /^multipart\/form-data;\s*boundary=.+/i, '最终 multipart Content-Type 必须包含 boundary');
  assert.match(receivedUpload?.body || '', /filename="dashboard\.csv"/);
  assert.match(receivedUpload?.body || '', /dashboard-data/);

  await exerciseCoordinator(adminRecoveryModule.createSessionRecoveryCoordinator, 'Admin');
  await exerciseCoordinator(portalRecoveryModule.createSessionRecoveryCoordinator, 'Portal');
  await exerciseHandledFailure(adminRecoveryModule, 'Admin');
  await exerciseHandledFailure(portalRecoveryModule, 'Portal');
  await exerciseNavigationFailure(adminRecoveryModule, 'Admin');
  await exerciseNavigationFailure(portalRecoveryModule, 'Portal');
  await exerciseResolvedNavigationFailure(adminRecoveryModule, 'Admin');
  await exerciseResolvedNavigationFailure(portalRecoveryModule, 'Portal');
  await exerciseRecoveryEpoch(adminRecoveryModule.createSessionRecoveryCoordinator, 'Admin');
  await exerciseRecoveryEpoch(portalRecoveryModule.createSessionRecoveryCoordinator, 'Portal');

  const [adminRequest, adminApi, adminDataCenter, adminDashboardCenter, adminRouter, adminLogin, adminStore, adminApp, adminEditor, adminMain, adminLoginSubmission] = await Promise.all([
    readFile('apps/admin/src/utils/request.ts', 'utf8'),
    readFile('apps/admin/src/services/api.ts', 'utf8'),
    readFile('apps/admin/src/services/dataCenter.ts', 'utf8'),
    readFile('apps/admin/src/services/dashboardCenter.ts', 'utf8'),
    readFile('apps/admin/src/router/index.ts', 'utf8'),
    readFile('apps/admin/src/views/LoginView.vue', 'utf8'),
    readFile('apps/admin/src/stores/auth.ts', 'utf8'),
    readFile('apps/admin/src/App.vue', 'utf8'),
    readFile('apps/admin/src/views/dashboard-center/DashboardEditorView.vue', 'utf8'),
    readFile('apps/admin/src/main.ts', 'utf8'),
    readFile('apps/admin/src/composables/useLoginSubmission.ts', 'utf8'),
  ]);
  const [portalApi, portalStore, portalRouter, portalLogin, portalLoginSubmission, portalApp, portalDashboard, routeStatusView, portalMain, externalSessionPanel, sessionExpiredPanel] = await Promise.all([
    readFile('apps/portal/src/services/api.ts', 'utf8'),
    readFile('apps/portal/src/stores/auth.ts', 'utf8'),
    readFile('apps/portal/src/router/index.ts', 'utf8'),
    readFile('apps/portal/src/views/LoginView.vue', 'utf8'),
    readFile('apps/portal/src/composables/useLoginSubmission.ts', 'utf8'),
    readFile('apps/portal/src/App.vue', 'utf8'),
    readFile('apps/portal/src/views/portal/PortalDashboardView.vue', 'utf8'),
    readFile('apps/shared/components/RouteStatusView.vue', 'utf8'),
    readFile('apps/portal/src/main.ts', 'utf8'),
    readFile('apps/shared/components/ExternalSessionStatePanel.vue', 'utf8'),
    readFile('apps/shared/components/SessionExpiredStatePanel.vue', 'utf8').catch(() => ''),
  ]);

  for (const [label, source] of [
    ['Admin axios', adminRequest],
    ['Admin fetch client', adminApi],
    ['Portal fetch client', portalApi],
  ]) {
    assert.match(source, /handleUnauthorizedFailure/, `${label} 的 401 必须调用本应用唯一 coordinator 并静默 handled/stale 响应`);
    assert.match(source, /ApiError|createApiError/, `${label} 的失败必须归一为 ApiError`);
  }
  assert.doesNotMatch(adminDataCenter, /\bfetch\s*\(/, 'Admin 上传不得绕过统一 client/coordinator');
  assert.doesNotMatch(adminDataCenter, /multipart\/form-data/i, '上传不得手工设置 multipart Content-Type，必须由 adapter 生成 boundary');
  assert.doesNotMatch(portalStore, /from ['"]\.\.\/router['"]|\bfetch\s*\(/, 'Portal store 不得承担 fetch client 或依赖 router');
  assert.match(adminRequest, /handleUnauthorizedFailure\([^)]*skip:/s, 'Admin axios 必须把 skipSessionRecovery 交给 coordinator');
  assert.match(portalApi, /handleUnauthorizedFailure\([^)]*skip:/s, 'Portal client 必须把 skipSessionRecovery 交给 coordinator');
  assert.match(adminStore, /skipSessionRecovery:\s*true/, 'Admin 登录请求的 401 必须跳过全局恢复');
  assert.match(portalStore, /skipSessionRecovery:\s*true/, 'Portal 登录请求的 401 必须跳过全局恢复');
  assert.match(portalApp, /router\.replace\(['"]\/login['"]\)/, 'Portal 手工退出必须由调用方导航登录页');
  assert.match(portalApp, /portal-content--login/, 'Portal 登录路由必须移除常规内容区 padding，避免多余滚动');

  for (const [label, source] of [['Admin', adminMain], ['Portal', portalMain]]) {
    const routerReadyIndex = source.indexOf('await router.isReady()');
    const mountIndex = source.indexOf("app.mount('#app')");
    assert.ok(
      routerReadyIndex >= 0 && routerReadyIndex < mountIndex,
      `${label} 必须在初始路由就绪后挂载，避免启动 /me 401 丢失深链接`,
    );
  }
  for (const [label, source] of [['Admin', adminRouter], ['Portal', portalRouter]]) {
    assert.doesNotMatch(source, /createAuthStorageSynchronizer\([\s\S]*?\)\.start\(window\)/, `${label} storage listener 不得在 router 模块求值时启动`);
    assert.match(source, /export function startAuthStorageSync/, `${label} 必须暴露显式的 ready 后 storage sync 启动入口`);
    const startIndex = source.indexOf('authStorageSynchronizer.start(window)');
    const reconcileIndex = source.indexOf('authStorageSynchronizer.reconcileStoredToken');
    assert.ok(startIndex >= 0 && reconcileIndex > startIndex, `${label} 启动同步必须先注册 listener，再读取 storage 对账`);
    assert.match(
      source.slice(reconcileIndex, reconcileIndex + 220),
      /localStorage\.getItem\(["']accessToken["']\)/,
      `${label} 启动对账必须读取当前 localStorage token`,
    );
  }
  for (const [label, source] of [['Admin', adminMain], ['Portal', portalMain]]) {
    const readyIndex = source.indexOf('await router.isReady()');
    const storageSyncIndex = source.indexOf('await startAuthStorageSync()');
    assert.ok(storageSyncIndex > readyIndex, `${label} storage listener 必须在 router ready 后启动`);
    assert.ok(source.indexOf("app.mount('#app')") > storageSyncIndex, `${label} 必须等待启动对账完成后再 mount`);
  }

  for (const [label, behaviorSource, viewSource, fallback] of [
    ['Admin', adminLoginSubmission, adminLogin, '/workspace'],
    ['Portal', portalLoginSubmission, portalLogin, '/dashboards'],
  ]) {
    assert.match(behaviorSource, /sanitizeReturnPath|prepareLoginSubmission/, `${label} 登录成功回跳必须经过安全净化`);
    assert.ok(behaviorSource.includes(fallback), `${label} 登录回跳必须保留正确 fallback`);
    assert.match(behaviorSource, /authLoginErrorMessage/, `${label} 登录错误必须使用稳定中文分类`);
    assert.match(viewSource, /width:\s*min\(400px,\s*calc\(100vw\s*-\s*32px\)\)/, `${label} 登录卡片必须可随窄视口收缩`);
  }
  assert.match(adminRouter, /currentRoute\.value\.fullPath/, 'Admin 401 导航必须记录当前 fullPath');
  assert.match(portalRouter, /currentRoute\.value\.fullPath/, 'Portal 401 导航必须记录当前 fullPath');
  assert.match(adminRouter, /getActiveToken:\s*\(\)\s*=>\s*localStorage\.getItem/, 'Admin coordinator 必须与请求头统一使用 storage token authority');
  assert.match(portalRouter, /getActiveToken:\s*\(\)\s*=>\s*localStorage\.getItem/, 'Portal coordinator 必须与请求头统一使用 storage token authority');
  assert.match(adminRouter, /to\.name\s*===\s*["']Login["']/, 'Admin 登录守卫不得用大小写敏感 path 判断');
  assert.match(portalRouter, /to\.name\s*===\s*['"]Login['"]/, 'Portal 登录守卫不得用大小写敏感 path 判断');
  assert.match(adminRouter, /createAuthStorageSynchronizer/, 'Admin 必须集中处理跨标签 token 删除/换号');
  assert.match(portalRouter, /createAuthStorageSynchronizer/, 'Portal 必须集中处理跨标签 token 删除/换号');
  for (const [label, source] of [['Admin', adminRouter], ['Portal', portalRouter]]) {
    assert.match(source, /createExternalSessionCompletion/, `${label} 必须接入共享外部会话完成策略`);
    assert.match(
      source,
      /getCurrentToken:\s*\(\)\s*=>\s*useAuthStore\(\)\.token/,
      `${label} storage synchronizer 必须以 store token 为当前会话真值`,
    );
    assert.match(source, /completeExternalSession,/, `${label} /me 成功后必须显式完成外部会话切换`);
    assert.match(source, /markExternalSessionRetryableError:/, `${label} 必须把瞬时验证失败写入 store 状态`);
    assert.match(source, /markExternalSessionReady:/, `${label} 必须在路由完成后把外部会话标记 ready`);
    assert.match(source, /export function retryAuthStorageSync/, `${label} 必须暴露同 token 强制重试入口`);
    assert.match(source, /reconcileStoredToken\([\s\S]{0,160}force:\s*true/, `${label} 重试必须强制验证当前 storage token`);
    assert.match(
      source,
      /import\.meta\.hot\?\.dispose\(\(\)\s*=>\s*\{[\s\S]*stopAuthStorageSync\?\.\(\)/,
      `${label} HMR dispose 必须移除 storage listener`,
    );
  }
  assert.match(adminStore, /function setExternalToken/, 'Admin store 必须同步外部 token 并清旧 user');
  assert.match(portalStore, /function setExternalToken/, 'Portal store 必须同步外部 token 并清旧 user');
  for (const [label, source] of [['Admin', adminStore], ['Portal', portalStore]]) {
    assert.match(source, /["']ready["']\s*\|\s*["']verifying["']\s*\|\s*["']retryable-error["']/, `${label} store 必须定义明确外部会话验证状态`);
    assert.match(source, /function setExternalToken[\s\S]{0,260}currentUser\.value\s*=\s*null[\s\S]{0,180}externalSessionStatus\.value\s*=\s*["']verifying["']/, `${label} 换号必须清旧用户并进入 verifying`);
    assert.match(source, /function markExternalSessionRetryableError/, `${label} store 必须暴露可重试错误状态动作`);
    assert.match(source, /function markExternalSessionReady/, `${label} store 必须暴露验证完成动作`);
  }
  for (const [label, source] of [['Admin', adminApp], ['Portal', portalApp]]) {
    assert.match(source, /ExternalSessionStatePanel/, `${label} App 必须复用共享外部会话状态 UI`);
    assert.match(source, /externalSessionStatus\s*!==\s*['"]ready['"]/, `${label} 非 ready 时必须优先渲染验证状态`);
    assert.match(source, /@retry=["']retryExternalSession["']/, `${label} 外部会话错误态必须提供重试动作`);
    assert.match(source, /retryAuthStorageSync\(\)/, `${label} 重试动作必须强制验证当前 storage token`);
    const statePanelIndex = source.indexOf('<ExternalSessionStatePanel');
    const gatedContentIndex = source.indexOf('v-else', statePanelIndex);
    const routerViewIndex = source.indexOf('<router-view', gatedContentIndex);
    assert.ok(statePanelIndex >= 0 && gatedContentIndex > statePanelIndex && routerViewIndex > gatedContentIndex, `${label} 验证中/失败时必须卸载 router-view`);
  }
  assert.match(externalSessionPanel, /正在验证新的登录状态/, '共享状态 UI 必须提供稳定中文加载文案');
  assert.match(externalSessionPanel, /暂时无法验证当前账号，请重试/, '共享状态 UI 必须提供稳定中文可重试错误文案');
  for (const [label, source, authName, fallback] of [
    ['Admin', adminApp, 'authStore', '/workspace'],
    ['Portal', portalApp, 'auth', '/dashboards'],
  ]) {
    assert.match(source, /SessionExpiredStatePanel/, `${label} App 必须复用共享会话失效 gate`);
    assert.match(source, /shouldBlockProtectedContent/, `${label} App 必须复用共享受保护内容判定`);
    assert.match(source, /attemptSessionExpiredLoginNavigation/, `${label} App 必须复用共享安全登录恢复导航`);
    assert.match(source, /@login=["']handleSessionExpiredLogin["']/, `${label} 会话 gate 必须连接重新登录动作`);
    assert.match(
      source,
      new RegExp(`shouldBlockProtectedContent\\(\\{[\\s\\S]{0,320}isLoggedIn:\\s*${authName}\\.isLoggedIn[\\s\\S]{0,220}routeName:\\s*route\\.name[\\s\\S]{0,220}requiresAuth:\\s*route\\.meta\\.requiresAuth`),
      `${label} gate 必须同时依据认证态、路由名和 requiresAuth`,
    );
    assert.match(
      source,
      new RegExp(`attemptSessionExpiredLoginNavigation\\(\\{[\\s\\S]{0,320}currentPath:\\s*route\\.fullPath[\\s\\S]{0,180}fallbackPath:\\s*["']${fallback}["'][\\s\\S]{0,220}router\\.replace`),
      `${label} 重新登录必须保留当前安全 fullPath，并统一处理导航失败`,
    );
    const externalPanelIndex = source.indexOf('<ExternalSessionStatePanel');
    const sessionPanelIndex = source.indexOf('<SessionExpiredStatePanel');
    const sessionPanelEnd = source.indexOf('/>', sessionPanelIndex);
    const finalElseIndex = source.indexOf('v-else', sessionPanelEnd);
    const routerViewIndex = source.indexOf('<router-view', finalElseIndex);
    assert.ok(
      externalPanelIndex >= 0
        && sessionPanelIndex > externalPanelIndex
        && /v-else-if=["']blockProtectedContent["']/.test(source.slice(sessionPanelIndex, sessionPanelEnd))
        && finalElseIndex > sessionPanelEnd
        && routerViewIndex > finalElseIndex,
      `${label} 必须保持 external session 优先，并在未登录受保护路由时卸载全部 layout/router-view`,
    );
  }
  assert.match(sessionExpiredPanel, /role=["']alert["']/, '共享会话失效面板必须提供 alert 语义');
  assert.match(sessionExpiredPanel, /登录状态已失效/, '共享会话失效面板必须提供稳定中文标题');
  assert.match(sessionExpiredPanel, /重新登录/, '共享会话失效面板必须提供明确恢复动作');
  assert.match(sessionExpiredPanel, /\$emit\(["']login["']\)/, '共享会话失效面板必须发出登录恢复动作');
  assert.match(adminStore, /get<UserInfo>\(['"]\/api\/common\/auth\/me['"]/, 'Admin 必须真实拉取当前用户');
  assert.match(
    adminApp,
    /if\s*\(authStore\.isLoggedIn\s*&&\s*authStore\.externalSessionStatus\s*===\s*['"]ready['"]\)\s*\{\s*void authStore\.fetchUserInfo\(\)\.catch/s,
    'Admin 已有 token 挂载时必须拉取当前用户，避免页头永久显示默认名称',
  );
  assert.match(
    portalApp,
    /if\s*\(auth\.isLoggedIn\s*&&\s*auth\.externalSessionStatus\s*===\s*['"]ready['"]\)\s*\{\s*void auth\.fetchUserInfo\(\)\.catch/s,
    'Portal 外部会话验证失败时不得绕过同步器偷偷重试 /me',
  );
  assert.match(adminRouter, /path:\s*["']\/forbidden["']/, 'Admin 必须提供 403 页面路由');
  assert.match(adminRouter, /actionTo:\s*["']\/dashboard-center\/dashboards["']/, 'Admin 403 必须提供返回看板列表动作');
  assert.match(portalRouter, /path:\s*['"]\/forbidden['"]/, 'Portal 必须提供 403 页面路由');
  assert.match(portalRouter, /path:\s*['"]\/not-found['"]/, 'Portal 必须提供 404 页面路由');
  assert.match(portalRouter, /actionTo:\s*['"]\/dashboards['"]/, 'Portal 403/404 必须提供返回看板目录动作');
  assert.match(portalRouter, /:pathMatch\(\.\*\)\*/, 'Portal 不存在目标不得静默回首页');
  assert.doesNotMatch(routeStatusView, /<router-link(?![^>]*\bcustom\b)[^>]*>\s*<a-button/s, 'RouteStatusView 不得嵌套 link + button 交互控件');
  assert.match(routeStatusView, /custom/, 'RouteStatusView 必须用 router-link custom slot 或单一控件');
  assert.match(adminEditor, /attemptResourceStatusNavigation/, 'Admin 编辑器必须按 ApiError status 呈现 403/404');
  const adminEditorLoadStart = adminEditor.indexOf('async function loadEditorData');
  const adminEditorLoadEnd = adminEditor.indexOf('onMounted(', adminEditorLoadStart);
  const adminEditorLoadSection = adminEditor.slice(adminEditorLoadStart, adminEditorLoadEnd);
  assert.doesNotMatch(
    adminEditorLoadSection,
    /(?:previewDashboard|getDashboardConfig)\([^;]+\.catch\(\(\)\s*=>\s*null\)/,
    'Admin 编辑器初始 preview/config 请求不得把 403、404、5xx 吞成空配置',
  );
  assert.match(
    adminEditorLoadSection,
    /const resourceLoadRequestConfig[\s\S]*suppressErrorMessage:\s*true/,
    'Admin 编辑器资源加载必须关闭 request 层 toast，由 403/404 页面提供唯一主错误',
  );
  for (const call of ['previewDashboard', 'getDashboard', 'getDashboardConfig']) {
    assert.match(
      adminEditorLoadSection,
      new RegExp(`${call}\\([^)]*resourceLoadRequestConfig`),
      `Admin 编辑器 ${call} 初始请求必须使用静默资源加载配置`,
    );
  }
  const editorPromiseAllStart = adminEditorLoadSection.indexOf('Promise.all([');
  const editorPromiseAllEnd = adminEditorLoadSection.indexOf(']);', editorPromiseAllStart);
  const editorPromiseAllSection = adminEditorLoadSection.slice(editorPromiseAllStart, editorPromiseAllEnd);
  assert.ok(
    adminEditorLoadSection.indexOf('const previewPromise = previewDashboard') >= 0 &&
      adminEditorLoadSection.indexOf('const previewPromise = previewDashboard') < editorPromiseAllStart,
    'Admin 编辑器 previewDashboard 必须与详情/配置同批启动，但不能阻塞配置渲染',
  );
  assert.doesNotMatch(
    editorPromiseAllSection,
    /previewDashboard/,
    'Admin 编辑器 previewDashboard 不得纳入等待详情/配置的 Promise.all，避免 PageStatePanel loading 阻塞首屏',
  );
  for (const call of ['getDashboard', 'getDashboardConfig']) {
    assert.ok(editorPromiseAllSection.includes(call), `Admin 编辑器 ${call} 必须纳入同一初始 Promise.all`);
  }
  assert.match(adminEditor, /import\s+PageStatePanel\s+from\s+["']@shared\/components\/PageStatePanel\.vue["']/, 'Admin 编辑器必须复用共享主状态面板');
  assert.match(adminEditor, /<PageStatePanel[\s\S]{0,220}@retry=["']retryEditorLoad["']/, 'Admin 编辑器 5xx 主错误必须提供 retry 动作');
  assert.match(adminEditor, /const editorLoadError = ref<unknown>/, 'Admin 编辑器必须持久保存初始加载错误');
  assert.match(adminEditor, /resolvePageState\(\{[\s\S]{0,300}error:\s*editorLoadError\.value/, 'Admin 编辑器必须把初始加载错误映射为共享主状态');
  assert.match(adminEditor, /function retryEditorLoad\([\s\S]{0,180}loadEditorPage\(\)/, 'Admin 编辑器 retry 必须重新执行同一加载流程');
  const editorPageLoadStart = adminEditor.indexOf('async function loadEditorPage');
  const editorPageLoadEnd = adminEditor.indexOf('onMounted(', editorPageLoadStart);
  const editorPageLoadSection = adminEditor.slice(editorPageLoadStart, editorPageLoadEnd);
  const editorLoadCatchStart = editorPageLoadSection.indexOf('catch (error');
  const editorLoadCatchEnd = editorPageLoadSection.indexOf('finally', editorLoadCatchStart);
  const editorLoadCatchSection = editorPageLoadSection.slice(editorLoadCatchStart, editorLoadCatchEnd);
  assert.match(editorPageLoadSection, /catch\s*\([^)]*\)[\s\S]{0,700}editorLoadError\.value\s*=\s*(?:error|e)/, 'Admin 编辑器网络/5xx 必须进入持久主错误态');
  assert.match(
    adminEditor,
    /import\s*\{[^}]*attemptResourceStatusNavigation[^}]*\}\s*from\s*["']@shared\/apiError["']/,
    'Admin 编辑器资源状态跳转必须复用可执行导航结果 helper',
  );
  assert.ok(
    editorLoadCatchSection.indexOf('editorLoadError.value = error') >= 0
      && editorLoadCatchSection.indexOf('editorLoadError.value = error')
        < editorLoadCatchSection.indexOf('await attemptResourceStatusNavigation(error'),
    'Admin 编辑器必须在尝试 403/404 导航前保留原加载错误',
  );
  assert.match(
    editorLoadCatchSection,
    /await attemptResourceStatusNavigation\(error,[\s\S]{0,420}router\.replace\(\{\s*path:[\s\S]{0,220}returnTo:\s*route\.fullPath/,
    'Admin 编辑器必须让导航 helper 统一处理 router.replace 的 resolved failure 与 reject',
  );
  assert.match(
    editorPageLoadSection,
    /const applied = await loadEditorData\(request\)[\s\S]{0,180}!applied\s*\|\|\s*!canApplyEditorLoad\(request\)[\s\S]{0,420}liveSync\.start\(\)/,
    'Admin 编辑器只能在全部初始请求成功且 request 仍有效后启动 liveSync',
  );
  assert.match(
    editorPageLoadSection,
    /await loadEditorData\([^)]*\)[\s\S]{0,220}editorLoading\.value\s*=\s*false[\s\S]{0,160}await nextTick\(\)[\s\S]{0,160}initializeEditorViewport\(\)[\s\S]{0,160}liveSync\.start\(\)/,
    'Admin 编辑器主状态 ready 后必须重新绑定画布尺寸观察器再启动 liveSync',
  );
  assert.doesNotMatch(editorPageLoadSection, /message\.error\(["']看板加载失败/, 'Admin 编辑器 5xx 不得只 toast 后留下空编辑器');
  assert.match(adminEditor, /import\s+\{\s*canApplyResourceRequest\s*\}\s+from\s+["']@shared\/resourceRequestGuard["']/, 'Admin 编辑器必须复用共享资源请求 guard');
  assert.match(adminEditor, /let editorLoadGeneration = 0/, 'Admin 编辑器必须维护初始加载 generation');
  assert.match(adminEditor, /function createEditorLoadRequest\([\s\S]{0,220}generation:\s*\+\+editorLoadGeneration/, '每次 Editor load 必须捕获递增 generation');
  assert.match(adminEditor, /function canApplyEditorLoad\([\s\S]{0,420}canApplyResourceRequest\(\{[\s\S]{0,260}requestedResourceId:\s*request\.id[\s\S]{0,220}currentResourceId:\s*String\(route\.params\.id\s*\|\|\s*["']["']\)[\s\S]{0,220}requestedGeneration:\s*request\.generation[\s\S]{0,160}currentGeneration:\s*editorLoadGeneration/, 'Editor guard 必须同时核对 route id 与 generation');
  assert.match(adminEditorLoadSection, /Promise\.all\(\[[\s\S]{0,500}\]\)[\s\S]{0,180}if\s*\(!canApplyEditorLoad\(request\)\)\s*return false[\s\S]{0,220}store\.dashboardName/, 'Promise.all 完成后必须先 guard 再回写 store');
  const editorRevisionStart = adminEditor.indexOf('async function syncInitialRevision');
  const editorRevisionEnd = adminEditor.indexOf('async function loadEditorData', editorRevisionStart);
  const editorRevisionSection = adminEditor.slice(editorRevisionStart, editorRevisionEnd);
  assert.match(editorRevisionSection, /await getDashboardRevisions\([\s\S]{0,240}if\s*\(!canApplyEditorLoad\(request\)\)\s*return false[\s\S]{0,220}store\.setRevisionEtag/, 'revision 响应必须 guard 后才能回写');
  const revisionServiceStart = adminDashboardCenter.indexOf('export async function getDashboardRevisions');
  const revisionServiceEnd = adminDashboardCenter.indexOf('export async function getDashboardComponentDefinitions', revisionServiceStart);
  const revisionServiceSection = adminDashboardCenter.slice(revisionServiceStart, revisionServiceEnd);
  assert.match(
    revisionServiceSection,
    /etag\?:\s*string,\s*config\?:\s*SessionAwareRequestConfig/,
    'getDashboardRevisions 必须接收 session-aware 请求配置',
  );
  assert.match(
    revisionServiceSection,
    /requestRaw[^]*\{\s*\.\.\.config,[^]*headers:\s*\{\s*\.\.\.config\?\.headers,[^]*['"]If-None-Match['"]:\s*etag/,
    'getDashboardRevisions 必须透传请求配置，并在保留调用者 headers 后合并 ETag',
  );
  assert.match(
    editorRevisionSection,
    /getDashboardRevisions\([^]*\{\s*suppressErrorMessage:\s*true\s*\}/,
    'Editor 初始 revision 同步必须静默 toast',
  );
  assert.ok(
    (editorPageLoadSection.match(/canApplyEditorLoad\(request\)/g) || []).length >= 5,
    'loadEditorPage 必须在成功、catch、finally、nextTick 与 liveSync 边界持续校验当前请求',
  );
  assert.match(editorPageLoadSection, /catch\s*\([^)]*\)\s*\{\s*if\s*\(!canApplyEditorLoad\(request\)\)\s*return/, '迟到旧错误不得导航或写 editorLoadError');
  assert.match(editorPageLoadSection, /finally\s*\{\s*if\s*\(canApplyEditorLoad\(request\)\)\s*editorLoading\.value\s*=\s*false/, '迟到旧请求不得关闭当前 loading');
  assert.match(editorPageLoadSection, /await nextTick\(\)[\s\S]{0,160}if\s*\(!canApplyEditorLoad\(request\)\)\s*return[\s\S]{0,180}initializeEditorViewport\(\)[\s\S]{0,160}if\s*\(!canApplyEditorLoad\(request\)\)\s*return[\s\S]{0,160}liveSync\.start\(\)/, 'nextTick 后和 liveSync.start 前必须再次 guard');
  assert.match(adminEditor, /watch\(\s*\(\)\s*=>\s*route\.params\.id[\s\S]{0,300}loadEditorPage\(\)/, '同组件 route id 变化必须启动新 generation 加载');
  assert.match(adminEditor, /onUnmounted\(\(\)\s*=>\s*\{\s*editorLoadGeneration\s*\+=\s*1[\s\S]{0,240}store\.resetEditor\(\)/, 'unmount 必须先使旧 generation 失效再 reset store');
  const editorLiveSyncStart = adminEditor.indexOf('const liveSync = useDashboardLiveSync');
  const editorLiveSyncEnd = adminEditor.indexOf('type PropertyTab', editorLiveSyncStart);
  const editorLiveSyncSection = adminEditor.slice(editorLiveSyncStart, editorLiveSyncEnd);
  const editorFetchRevisionStart = editorLiveSyncSection.indexOf('fetchRevision:');
  const editorFetchRevisionEnd = editorLiveSyncSection.indexOf('onRevisionAccepted:', editorFetchRevisionStart);
  const editorFetchRevisionSection = editorLiveSyncSection.slice(editorFetchRevisionStart, editorFetchRevisionEnd);
  assert.match(
    editorFetchRevisionSection,
    /getDashboardRevisions\([^]*\{\s*suppressErrorMessage:\s*true\s*\}/,
    'Editor live sync revisions 轮询必须静默 toast',
  );
  assert.doesNotMatch(editorFetchRevisionSection, /store\.setRevision(?:Etag|Context)/, 'Editor fetchRevision 必须是纯读取，不能在 coordinator 接受响应前写 store');
  assert.match(editorLiveSyncSection, /onRevisionAccepted:\s*\(revision,\s*etag\)\s*=>\s*\{[\s\S]{0,520}revision\.dashboardId[\s\S]{0,260}route\.params\.id[\s\S]{0,260}store\.dashboardId[\s\S]{0,360}store\.setRevisionContext\(revision,\s*etag\)/, 'Editor 只能在 revision dashboard、路由和 store id 一致时接受 revision');
  assert.match(
    adminEditor,
    /import\s*\{[^}]*shouldApplyAcceptedRevisionContext[^}]*\}\s*from\s*["']@\/composables\/useDashboardLiveSync["']/,
    'Editor 必须导入 dirty revision 接受策略',
  );
  assert.match(
    editorLiveSyncSection,
    /if\s*\(shouldApplyAcceptedRevisionContext\(revision,\s*store\.isDirty\)\)\s*\{\s*store\.setRevisionContext\(revision,\s*etag\)/,
    'dirty config conflict 时 Editor 必须保留本地 config revision 供后续 CAS 保存',
  );
  const refreshEditorDataStart = adminEditor.indexOf('async function refreshEditorData');
  const refreshEditorDataEnd = adminEditor.indexOf('async function syncInitialRevision', refreshEditorDataStart);
  const refreshEditorDataSection = adminEditor.slice(refreshEditorDataStart, refreshEditorDataEnd);
  assert.match(refreshEditorDataSection, /const id = store\.dashboardId[\s\S]{0,180}const request:\s*EditorLoadRequest\s*=\s*\{\s*id,\s*generation:\s*editorLoadGeneration\s*\}/, 'preview 刷新必须捕获当前 dashboard id 与 editor generation');
  assert.match(refreshEditorDataSection, /const preview = await previewDashboard\(id[\s\S]{0,420}if\s*\(!canApplyEditorLoad\(request\)\)\s*return[\s\S]{0,180}mergeEditorPreviewData\(preview\)/, 'preview await 后必须 guard 再 merge，旧响应不得回写');
  assert.match(portalDashboard, /resourceStatusPath/, 'Portal 看板必须按 ApiError status 呈现 403/404');
  assert.match(portalDashboard, /canApplyResourceRequest/, 'Portal 资源错误必须同时校验 route generation 与目标 id');
  assert.match(portalDashboard, /fetchComponentData[\s\S]*await navigateToResourceStatus\(e, requestContext\)/, '组件数据 403/404 必须在当前请求上下文中导航');
  const revisionStart = portalDashboard.indexOf('async function fetchPortalRevisionSnapshot');
  const revisionEnd = portalDashboard.indexOf('function updateFilter', revisionStart);
  const revisionSection = portalDashboard.slice(revisionStart, revisionEnd);
  assert.match(
    revisionSection,
    /await navigateToResourceStatus\(requestError, requestContext\)/,
    'Portal revision 后台请求的 403/404 必须进入资源状态路由',
  );
  const portalLoginFormTag = portalLogin.match(/<a-form\b[^>]*>/)?.[0] ?? '';
  assert.doesNotMatch(portalLogin, /@click="handleLogin"|@press-enter="handleLogin"|@submit\.prevent="handleLogin"/, 'Portal 登录只允许单一 form finish 提交入口');
  assert.match(portalLogin, /@finish="handleLogin"/, 'Portal 登录必须使用单一 form finish 提交');
  assert.match(
    portalLoginFormTag,
    /(?:^|\s):model\s*=\s*(["'])formState\1/,
    'Portal Ant Design Vue form 必须绑定 model，否则 submit 不会触发 finish',
  );
  assert.match(portalLogin, /<a-form-item[^>]*name="username"/, 'Portal 用户名字段必须注册到 form model');
  assert.match(portalLogin, /<a-form-item[^>]*name="password"/, 'Portal 密码字段必须注册到 form model');
  assert.match(portalLogin, /html-type="submit"/, 'Portal 登录按钮必须是 submit');
  assert.match(portalLogin, /const navigationPending = ref\(false\)/, 'Portal 登录页必须保存认证成功后的待导航状态');
  assert.match(portalLogin, /navigationPending,\s*\n\s*getReturnTarget:/, 'Portal 登录 helper 必须接收待导航状态');
  assert.match(portalLogin, /isAuthenticated:\s*\(\)\s*=>\s*auth\.isLoggedIn/, 'Portal 登录 helper 必须读取当前响应式认证态');
  assert.match(portalLogin, /<a-button\s+v-if=["']!navigationPending["'][\s\S]{0,260}html-type=["']submit["'][\s\S]{0,180}>\s*登录\s*<\/a-button>/, 'Portal 正常登录必须保留唯一 form submit 按钮');
  assert.match(portalLogin, /<a-button\s+v-else[\s\S]{0,220}html-type=["']button["'][\s\S]{0,160}@click=["']retryNavigation["'][\s\S]{0,100}>\s*继续进入\s*<\/a-button>/, 'Portal 继续进入必须是绕过表单校验的独立按钮');
  assert.match(portalLogin, /function retryNavigation\([\s\S]{0,140}(?:handleLogin|submitLogin)\(formState\)/, 'Portal 继续进入必须调用已认证 helper 的仅导航分支');
  assert.match(adminLogin, /createAdminLoginSubmission/, 'Admin 登录页必须接入可执行两阶段提交 helper');
  assert.match(adminLogin, /const navigationPending = ref\(false\)/, 'Admin 登录页必须保存认证成功后的待导航状态');
  assert.match(adminLogin, /navigationPending,\s*\n\s*getReturnTarget:/, 'Admin 登录 helper 必须接收待导航状态');
  assert.match(adminLogin, /isAuthenticated:\s*\(\)\s*=>\s*authStore\.isLoggedIn/, 'Admin 登录 helper 必须读取当前响应式认证态');
  assert.match(adminLogin, /<a-button\s+v-if=["']!navigationPending["'][\s\S]{0,260}html-type=["']submit["'][\s\S]{0,180}>\s*登录\s*<\/a-button>/, 'Admin 正常登录必须保留唯一 form submit 按钮');
  assert.match(adminLogin, /<a-button\s+v-else[\s\S]{0,220}html-type=["']button["'][\s\S]{0,160}@click=["']retryNavigation["'][\s\S]{0,100}>\s*继续进入\s*<\/a-button>/, 'Admin 继续进入必须是绕过表单校验的独立按钮');
  assert.match(adminLogin, /function retryNavigation\([\s\S]{0,140}submitLogin\(formState\)/, 'Admin 继续进入必须调用已认证 helper 的仅导航分支');
  for (const [label, source] of [['Admin', adminLoginSubmission], ['Portal', portalLoginSubmission]]) {
    assert.match(source, /create(?:Admin|Portal)LoginSubmission/, `${label} 登录必须使用可执行提交 helper`);
    const prepareIndex = source.search(/const returnPath = sanitizeReturnPath\(/);
    const requestIndex = source.search(/await options\.login/);
    assert.ok(prepareIndex >= 0 && prepareIndex < requestIndex, `${label} returnPath 必须在请求前捕获`);
  }

  console.log('session recovery tests passed');
} finally {
  await rm(outdir, { recursive: true, force: true });
}
