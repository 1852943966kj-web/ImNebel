export type ComponentRenderIssue = {
  kind: 'query' | 'invalidDefinition';
  code: string;
  message: string;
  retryable: boolean;
  lastSuccessAt?: string;
  revision?: string;
};

export type ComponentRenderState = {
  phase: 'idle' | 'loading' | 'ready' | 'error';
  content: 'unconfigured' | 'empty' | 'data';
  freshness: 'fresh' | 'refreshing' | 'stale';
  issue?: ComponentRenderIssue;
};

export type ChartRuntimeRenderState =
  | 'loading'
  | 'ready'
  | 'empty'
  | 'invalid-config'
  | 'query-error'
  | 'stale-data';

export function resolveDashboardComponentRenderState(input: {
  configured: boolean;
  pending?: boolean;
  refreshing?: boolean;
  rows?: unknown[] | null;
  hasLastSuccess?: boolean;
  error?: ComponentRenderIssue | null;
  invalidDefinition?: boolean;
  sourceUnavailable?: boolean;
  runtimeState?: ChartRuntimeRenderState;
}): ComponentRenderState {
  if (!input.configured) return { phase: 'idle', content: 'unconfigured', freshness: 'fresh' };
  const hasData = Array.isArray(input.rows) && input.rows.length > 0;
  const content = hasData || input.hasLastSuccess ? 'data' : 'empty';
  const invalidRuntime = input.runtimeState === 'invalid-config';
  const queryRuntime = input.runtimeState === 'query-error';
  const issue = input.invalidDefinition || invalidRuntime
    ? { kind: 'invalidDefinition' as const, code: 'INVALID_DEFINITION', message: '图表定义已失效', retryable: false }
    : queryRuntime
      ? { kind: 'query' as const, code: 'CHART_QUERY_FAILED', message: '图表数据加载失败', retryable: true }
    : input.error ?? undefined;
  const pending = input.pending || input.runtimeState === 'loading';
  const phase = issue ? 'error' : pending && !hasData ? 'loading' : 'ready';
  const freshness = issue || input.sourceUnavailable || input.runtimeState === 'stale-data'
    ? 'stale'
    : input.refreshing
      ? 'refreshing'
      : 'fresh';
  return { phase, content, freshness, ...(issue ? { issue } : {}) };
}

export function resolveRuntimeChartComponentRenderState(input: {
  isTableChart: boolean;
  rows?: unknown[] | null;
  hasChartData: boolean;
  runtimeState: ChartRuntimeRenderState;
}): ComponentRenderState {
  const rows = Array.isArray(input.rows) ? input.rows : [];
  const tableOwnsEmptyContent = input.isTableChart && (
    input.runtimeState === 'ready'
    || input.runtimeState === 'empty'
    || input.runtimeState === 'stale-data'
  );
  return resolveDashboardComponentRenderState({
    configured: true,
    rows,
    hasLastSuccess: input.hasChartData || rows.length > 0 || tableOwnsEmptyContent,
    runtimeState: input.runtimeState,
  });
}
