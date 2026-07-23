import {
  AI_HTML_RUNTIME_PROTOCOL_VERSION,
  AI_HTML_RUNTIME_SOURCE,
  type AiHtmlRuntimeMessage,
} from '../../packages/schemas/src/ai-html-runtime';

export const AI_HTML_QUERY_TIMEOUT_MS = 8_000;
export const AI_HTML_QUERY_MAX_PENDING = 32;

export type AiHtmlQueryExecutionContext = {
  dashboardId: string;
  artifactVersion: string;
  requestId: string;
  queryId: string;
  payload: Record<string, unknown>;
  signal: AbortSignal;
};

export type AiHtmlQueryResolver = (
  context: AiHtmlQueryExecutionContext,
) => Record<string, unknown> | Promise<Record<string, unknown>>;

export type AiHtmlQueryBridgeOptions = {
  dashboardId: string;
  artifactVersion: string;
  allowedQueryIds: Iterable<string>;
  resolveQuery: AiHtmlQueryResolver;
  send: (message: AiHtmlRuntimeMessage) => void;
  timeoutMs?: number;
  maxPending?: number;
};

type PendingQuery = {
  requestId: string;
  queryId: string;
  controller: AbortController;
  timeoutHandle: ReturnType<typeof setTimeout> | null;
  timedOut: boolean;
  cancelled: boolean;
};

const SAFE_ID_PATTERN = /^[A-Za-z][A-Za-z0-9_-]{0,127}$/;
const FORBIDDEN_PAYLOAD_KEYS = new Set([
  'authorization',
  'cookie',
  'jwt',
  'sql',
  'token',
  'accesstoken',
  'userid',
]);

export class AiHtmlQueryBridge {
  private readonly dashboardId: string;
  private readonly artifactVersion: string;
  private readonly allowedQueryIds: Set<string>;
  private readonly resolveQuery: AiHtmlQueryResolver;
  private readonly send: (message: AiHtmlRuntimeMessage) => void;
  private readonly timeoutMs: number;
  private readonly maxPending: number;
  private readonly pending = new Map<string, PendingQuery>();
  private counters = {
    requested: 0,
    resolved: 0,
    rejected: 0,
    cancelled: 0,
    timedOut: 0,
  };

  constructor(options: AiHtmlQueryBridgeOptions) {
    if (!SAFE_ID_PATTERN.test(options.dashboardId)) throw new TypeError('dashboardId must be a safe identifier');
    if (!options.artifactVersion) throw new TypeError('artifactVersion is required');
    if (typeof options.resolveQuery !== 'function') throw new TypeError('resolveQuery is required');
    if (typeof options.send !== 'function') throw new TypeError('send is required');

    this.dashboardId = options.dashboardId;
    this.artifactVersion = options.artifactVersion;
    this.allowedQueryIds = new Set(options.allowedQueryIds);
    if ([...this.allowedQueryIds].some((queryId) => !SAFE_ID_PATTERN.test(queryId))) {
      throw new TypeError('allowedQueryIds contains an invalid queryId');
    }
    this.resolveQuery = options.resolveQuery;
    this.send = options.send;
    this.timeoutMs = boundedInteger(options.timeoutMs ?? AI_HTML_QUERY_TIMEOUT_MS, 50, 60_000, 'timeoutMs');
    this.maxPending = boundedInteger(options.maxPending ?? AI_HTML_QUERY_MAX_PENDING, 1, 256, 'maxPending');
  }

  handleMessage(message: AiHtmlRuntimeMessage): boolean {
    if (message.type === 'BI_QUERY_CANCEL') {
      this.cancel(message);
      return true;
    }
    if (message.type !== 'BI_QUERY_REQUEST') return false;
    this.start(message);
    return true;
  }

  stats() {
    return {
      ...this.counters,
      pending: this.pending.size,
    };
  }

  dispose() {
    for (const pending of this.pending.values()) {
      pending.cancelled = true;
      if (pending.timeoutHandle !== null) clearTimeout(pending.timeoutHandle);
      pending.controller.abort();
    }
    this.pending.clear();
  }

  private start(message: AiHtmlRuntimeMessage) {
    const queryId = String(message.queryId || '');
    this.counters.requested += 1;

    if (!this.allowedQueryIds.has(queryId)) {
      this.reject(message, 'QUERY_NOT_BOUND', `queryId ${queryId || '(empty)'} 未绑定到当前资产`);
      return;
    }
    if (this.pending.has(message.requestId)) {
      this.reject(message, 'QUERY_REQUEST_DUPLICATE', `requestId ${message.requestId} 正在执行`);
      return;
    }
    if (this.pending.size >= this.maxPending) {
      this.reject(message, 'QUERY_CONCURRENCY_LIMIT', '当前 iframe 的并发查询已达上限');
      return;
    }

    const payload = message.payload || {};
    const payloadIssue = inspectQueryPayload(payload);
    if (payloadIssue) {
      this.reject(message, payloadIssue.code, payloadIssue.message);
      return;
    }

    const controller = new AbortController();
    let rejectTimeout: (reason: Error) => void = () => undefined;
    const timeout = new Promise<never>((_resolve, reject) => {
      rejectTimeout = reject;
    });
    const pending: PendingQuery = {
      requestId: message.requestId,
      queryId,
      controller,
      timeoutHandle: null,
      timedOut: false,
      cancelled: false,
    };
    pending.timeoutHandle = setTimeout(() => {
      pending.timedOut = true;
      controller.abort();
      rejectTimeout(new Error('query timeout'));
    }, this.timeoutMs);
    this.pending.set(message.requestId, pending);

    const execution = Promise.resolve().then(() => {
      if (!this.isActive(pending) || controller.signal.aborted) {
        throw new DOMException('query cancelled before execution', 'AbortError');
      }
      return this.resolveQuery({
        dashboardId: this.dashboardId,
        artifactVersion: this.artifactVersion,
        requestId: message.requestId,
        queryId,
        payload,
        signal: controller.signal,
      });
    });

    void Promise.race([execution, timeout])
      .then((result) => {
        if (!this.isActive(pending)) return;
        if (!isRecord(result)) throw new TypeError('query resolver must return an object');
        this.counters.resolved += 1;
        this.send(this.response(message, 'BI_QUERY_RESULT', result));
      })
      .catch((error) => {
        if (!this.isActive(pending) || pending.cancelled) return;
        if (pending.timedOut) {
          this.counters.timedOut += 1;
          this.reject(message, 'QUERY_TIMEOUT', `查询超过 ${this.timeoutMs}ms`);
          return;
        }
        this.reject(message, 'QUERY_FAILED', safeErrorMessage(error));
      })
      .finally(() => {
        if (!this.isActive(pending)) return;
        if (pending.timeoutHandle !== null) clearTimeout(pending.timeoutHandle);
        this.pending.delete(pending.requestId);
      });
  }

  private cancel(message: AiHtmlRuntimeMessage) {
    const pending = this.pending.get(message.requestId);
    if (!pending || pending.queryId !== message.queryId) return;
    pending.cancelled = true;
    if (pending.timeoutHandle !== null) clearTimeout(pending.timeoutHandle);
    this.pending.delete(pending.requestId);
    pending.controller.abort();
    this.counters.cancelled += 1;
  }

  private reject(request: AiHtmlRuntimeMessage, code: string, message: string) {
    this.counters.rejected += 1;
    this.send(this.response(request, 'BI_QUERY_ERROR', { code, message }));
  }

  private response(
    request: AiHtmlRuntimeMessage,
    type: 'BI_QUERY_RESULT' | 'BI_QUERY_ERROR',
    payload: Record<string, unknown>,
  ): AiHtmlRuntimeMessage {
    return {
      source: AI_HTML_RUNTIME_SOURCE,
      protocolVersion: AI_HTML_RUNTIME_PROTOCOL_VERSION,
      type,
      dashboardId: this.dashboardId,
      artifactVersion: this.artifactVersion,
      requestId: request.requestId,
      queryId: request.queryId,
      payload,
    };
  }

  private isActive(pending: PendingQuery) {
    return this.pending.get(pending.requestId) === pending;
  }
}

function boundedInteger(value: number, min: number, max: number, label: string) {
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new TypeError(`${label} must be an integer between ${min} and ${max}`);
  }
  return value;
}

function safeErrorMessage(value: unknown) {
  const message = value instanceof Error ? value.message : String(value || 'query failed');
  return message.slice(0, 240) || 'query failed';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function inspectQueryPayload(payload: Record<string, unknown>) {
  const seen = new Set<object>();
  let nodes = 0;

  function visit(value: unknown, path: string, depth: number): { code: string; message: string } | null {
    if (!value || typeof value !== 'object') return null;
    if (depth > 8) return { code: 'QUERY_PAYLOAD_INVALID', message: `查询参数 ${path} 嵌套过深` };
    if (seen.has(value as object)) return { code: 'QUERY_PAYLOAD_INVALID', message: `查询参数 ${path} 存在循环引用` };
    seen.add(value as object);
    nodes += 1;
    if (nodes > 1_000) return { code: 'QUERY_PAYLOAD_INVALID', message: '查询参数节点数超过上限' };

    if (Array.isArray(value)) {
      for (let index = 0; index < value.length; index += 1) {
        const issue = visit(value[index], `${path}[${index}]`, depth + 1);
        if (issue) return issue;
      }
      return null;
    }

    for (const [key, child] of Object.entries(value)) {
      const childPath = path ? `${path}.${key}` : key;
      if (FORBIDDEN_PAYLOAD_KEYS.has(key.toLowerCase())) {
        return { code: 'QUERY_PAYLOAD_FORBIDDEN', message: `查询参数不允许包含 ${childPath}` };
      }
      const issue = visit(child, childPath, depth + 1);
      if (issue) return issue;
    }
    return null;
  }

  return visit(payload, 'payload', 0);
}
