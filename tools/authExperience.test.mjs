import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';

async function readRequired(path) {
  try {
    return await readFile(path, 'utf8');
  } catch (error) {
    throw new Error(`${path} 必须存在：${error.message}`);
  }
}

function compileSharedAuthModule(source) {
  const output = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  }).outputText;
  const exports = {};
  const module = { exports };
  new Function('exports', 'module', output)(exports, module);
  return module.exports;
}

function assertNoTechnicalLeak(message) {
  assert.ok(!/JSON|Unexpected token|stack|<html|<!doctype|SyntaxError|TypeError/i.test(message), `登录错误文案泄露技术细节：${message}`);
}

function requireIncludes(source, path, snippets) {
  for (const snippet of snippets) {
    assert.ok(source.includes(snippet), `${path} 必须包含「${snippet}」`);
  }
}

const authErrorSource = await readRequired('apps/shared/authErrorMessage.ts');
const authModule = compileSharedAuthModule(authErrorSource);
assert.equal(typeof authModule.authLoginErrorMessage, 'function', '必须导出 authLoginErrorMessage');

const credentialMessages = [
  authModule.authLoginErrorMessage({ status: 401 }),
  authModule.authLoginErrorMessage({ response: { status: 401, data: { message: 'Unauthorized' } } }),
];
for (const message of credentialMessages) {
  assert.equal(message, '用户名或密码不正确');
  assertNoTechnicalLeak(message);
}

const networkMessage = authModule.authLoginErrorMessage({ status: 0, message: 'Network Error' });
assert.equal(networkMessage, '无法连接服务器，请检查网络后重试');
assertNoTechnicalLeak(networkMessage);

const serviceMessage = authModule.authLoginErrorMessage({ status: 503, message: 'Unexpected token < in JSON at position 0' });
assert.equal(serviceMessage, '服务暂时不可用，请稍后重试');
assertNoTechnicalLeak(serviceMessage);

const unknownMessage = authModule.authLoginErrorMessage(new SyntaxError('Unexpected token < in JSON'));
assert.equal(unknownMessage, '登录失败，请重试');
assertNoTechnicalLeak(unknownMessage);

const adminSubmission = await readRequired('apps/admin/src/composables/useLoginSubmission.ts');
const portalSubmission = await readRequired('apps/portal/src/composables/useLoginSubmission.ts');
for (const [path, source] of [
  ['apps/admin/src/composables/useLoginSubmission.ts', adminSubmission],
  ['apps/portal/src/composables/useLoginSubmission.ts', portalSubmission],
]) {
  requireIncludes(source, path, [
    "@shared/authErrorMessage",
    'authLoginErrorMessage(error)',
    '登录成功，但页面跳转失败，请重试进入',
  ]);
  assert.ok(!source.includes("from '@shared/apiError'"), `${path} 不应继续从 apiError 读取登录错误文案`);
}

const adminLogin = await readRequired('apps/admin/src/views/LoginView.vue');
const portalLogin = await readRequired('apps/portal/src/views/LoginView.vue');
for (const [path, source] of [
  ['apps/admin/src/views/LoginView.vue', adminLogin],
  ['apps/portal/src/views/LoginView.vue', portalLogin],
]) {
  requireIncludes(source, path, [
    'errorSummaryRef',
    'ref="errorSummaryRef"',
    'tabindex="-1"',
    'aria-describedby',
    ':disabled="loading"',
    '请输入用户名',
    '请输入密码',
  ]);
  assert.ok(!/JSON|Unexpected token|stack|原始响应体/.test(source), `${path} 不得包含技术错误原文`);
}

const adminRequest = await readRequired('apps/admin/src/utils/request.ts');
requireIncludes(adminRequest, 'apps/admin/src/utils/request.ts', [
  'suppressErrorMessage',
  'skipSessionRecovery',
]);

const portalAuth = await readRequired('apps/portal/src/stores/auth.ts');
requireIncludes(portalAuth, 'apps/portal/src/stores/auth.ts', [
  'skipAuthorization',
  'skipSessionRecovery',
]);

const portalApi = await readRequired('apps/portal/src/services/api.ts');
requireIncludes(portalApi, 'apps/portal/src/services/api.ts', [
  'skipAuthorization',
]);

console.log('auth experience contract passed');
