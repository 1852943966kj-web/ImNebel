import assert from 'node:assert/strict';
import { mkdir, rm } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const outdir = new URL('../.tmp-page-state-test/', import.meta.url);
const outfile = new URL('pageState.mjs', outdir);

await rm(outdir, { recursive: true, force: true });
await mkdir(outdir, { recursive: true });

try {
  await build({
    entryPoints: ['apps/shared/pageState.ts'],
    outfile: fileURLToPath(outfile),
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node20',
  });

  const { resolvePageState } = await import(pathToFileURL(fileURLToPath(outfile)).href);
  const baseInput = {
    pending: false,
    authorized: true,
    emptyTitle: '暂无看板',
    emptyDescription: '创建第一个看板后即可开始分析',
    emptyActionLabel: '新建看板',
  };

  assert.deepEqual(
    resolvePageState({
      ...baseInput,
      pending: true,
      authorized: false,
      error: { response: { status: 401 } },
      itemCount: 0,
    }),
    { phase: 'loading', message: '正在加载...' },
    '加载中必须优先于未授权、错误与空态',
  );

  const unauthorized = resolvePageState({
    ...baseInput,
    error: { response: { status: 401 } },
    itemCount: 0,
  });
  assert.equal(unauthorized.phase, 'unauthorized', '401 必须映射为 unauthorized');
  assert.deepEqual(
    unauthorized,
    {
      phase: 'unauthorized',
      title: '登录状态已失效',
      description: '请重新登录后继续',
      loginLabel: '重新登录',
    },
    '401 不得同时表现为错误态或空态',
  );

  assert.equal(
    resolvePageState({ ...baseInput, authorized: false, itemCount: 3 }).phase,
    'unauthorized',
    '显式未授权必须持续显示登录恢复入口',
  );

  for (const error of [
    { response: { status: 200, data: { code: 401 } } },
    { response: { status: null }, status: 401 },
    { response: { status: '' }, statusCode: '401' },
    { code: '401' },
  ]) {
    assert.equal(
      resolvePageState({ ...baseInput, error, itemCount: 0 }).phase,
      'unauthorized',
      '任一明确的 401 状态都不得被 HTTP 200、null、空串或字符串类型遮蔽',
    );
  }

  assert.equal(
    resolvePageState({
      ...baseInput,
      error: { response: { status: 403, data: { code: 401, message: '业务码与 HTTP 状态冲突' } } },
      itemCount: 0,
    }).phase,
    'error',
    '非 2xx HTTP 403 必须优先于 body code 401，不得误判为登录失效',
  );

  const serverError = resolvePageState({
    ...baseInput,
    error: { response: { status: 503, data: { message: '服务暂不可用' } } },
    itemCount: 0,
  });
  assert.deepEqual(
    serverError,
    {
      phase: 'error',
      title: '加载失败',
      description: '服务暂不可用',
      retryable: true,
    },
    '非 401 错误必须保留错误原因和重试能力，不得伪装为空态',
  );

  assert.equal(
    resolvePageState({
      ...baseInput,
      error: { response: { status: 422, data: { message: '数据源连接已断开，请检查配置' } } },
      itemCount: 3,
    }).description,
    '数据源连接已断开，请检查配置',
    '可信的短中文业务消息应保留给用户',
  );

  for (const technicalMessage of [
    "Cannot read properties of undefined (reading 'map')",
    "Unexpected token '<', \"<!DOCTYPE \" is not valid JSON",
    'AxiosError: Request failed with status code 500',
    'QueryFailedError: SELECT * FROM users\n    at QueryRunner.query (database.ts:42:9)',
  ]) {
    const technicalError = resolvePageState({
      ...baseInput,
      error: new Error(technicalMessage),
      itemCount: 3,
    });
    assert.equal(technicalError.phase, 'error');
    assert.equal(
      technicalError.description,
      '请求失败，请稍后重试',
      `不得直接展示技术异常：${technicalMessage}`,
    );
  }

  assert.deepEqual(
    resolvePageState({ ...baseInput, itemCount: 0, hasActiveQuery: false }),
    {
      phase: 'empty',
      kind: 'collection',
      title: '暂无看板',
      description: '创建第一个看板后即可开始分析',
      actionLabel: '新建看板',
    },
    '成功且集合为空时才显示 collection 空态及页面主操作',
  );

  assert.deepEqual(
    resolvePageState({ ...baseInput, itemCount: 0, hasActiveQuery: true }),
    {
      phase: 'empty',
      kind: 'search',
      title: '暂无看板',
      description: '创建第一个看板后即可开始分析',
      actionLabel: '新建看板',
    },
    '有查询条件的成功空结果必须显示 search 空态',
  );

  assert.deepEqual(
    resolvePageState({ ...baseInput, itemCount: 2, hasActiveQuery: true }),
    { phase: 'ready' },
    '成功且存在数据时必须进入 ready',
  );

  assert.deepEqual(
    resolvePageState({ ...baseInput, itemCount: undefined }),
    { phase: 'ready' },
    '未知数量不得被误判为空态',
  );

  console.log('pageState tests passed');
} finally {
  await rm(outdir, { recursive: true, force: true });
}
