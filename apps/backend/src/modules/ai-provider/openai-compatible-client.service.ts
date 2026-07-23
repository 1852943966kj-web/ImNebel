import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import {
  AiProviderAuthType,
  AiProviderRequestStatus,
} from '../../database/enums/ai-provider.enums';
import {
  buildAiProviderEndpoint,
  normalizeCustomHeaders,
} from './ai-provider.config';
import {
  AiProviderClientError,
  toAiProviderClientError,
} from './ai-provider-client.error';
import { AiProviderEgressService } from './ai-provider-egress.service';
import { AiProviderHttpsTransportService } from './ai-provider-https-transport.service';
import type {
  AiProviderHttpResponse,
  AiProviderHttpTransport,
} from './ai-provider-https-transport.service';
import { AiProviderRequestLimiterService } from './ai-provider-request-limiter.service';
import { AiProviderService } from './ai-provider.service';
import type { AiProviderInvocationSnapshot } from './ai-provider.types';

const MAX_REQUEST_BYTES = 2 * 1024 * 1024;
const MAX_MESSAGES = 128;
const MAX_MESSAGE_CHARACTERS = 1_000_000;

export type OpenAiMessage = {
  role: 'system' | 'user' | 'assistant';
  content: string;
};

export type OpenAiCompletionInput = {
  providerId?: string;
  messages: OpenAiMessage[];
  actorId?: string | null;
  operation?: string;
  signal?: AbortSignal;
  expectedConfigRevision?: string;
  timeoutMs?: number;
};

export type OpenAiCompletionResult = {
  requestId: string;
  providerId: string;
  model: string;
  content: string;
  finishReason: string | null;
  usage: OpenAiTokenUsage;
  latencyMs: number;
};

export type OpenAiHealthCheckResult = {
  healthy: boolean;
  providerId: string;
  latencyMs: number;
  errorCode: string | null;
  httpStatus: number | null;
  applied: boolean;
};

type OpenAiTokenUsage = {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
};

type ExecutionOutcome = OpenAiCompletionResult;

@Injectable()
export class OpenAiCompatibleClientService {
  private readonly transport: AiProviderHttpTransport;

  constructor(
    private readonly providerService: AiProviderService,
    private readonly egressService: AiProviderEgressService,
    transport: AiProviderHttpsTransportService,
    private readonly limiter: AiProviderRequestLimiterService,
  ) {
    this.transport = transport;
  }

  async complete(
    input: OpenAiCompletionInput,
  ): Promise<OpenAiCompletionResult> {
    const snapshot = await this.providerService.resolveForInvocation(
      input.providerId,
    );
    if (
      input.expectedConfigRevision !== undefined &&
      snapshot.configRevision !== input.expectedConfigRevision
    ) {
      throw new AiProviderClientError(
        'AI_PROVIDER_CONFIG_REVISION_CHANGED',
        'configuration',
        false,
      );
    }
    return this.execute(snapshot, input.messages, {
      actorId: input.actorId ?? null,
      operation: normalizeOperation(input.operation ?? 'completion'),
      signal: input.signal,
      timeoutMs: normalizeExecutionTimeout(input.timeoutMs),
    });
  }

  async testConnection(
    providerId: string,
    checkedBy: string,
  ): Promise<OpenAiHealthCheckResult> {
    const snapshot =
      await this.providerService.resolveForHealthCheck(providerId);
    const startedAt = Date.now();
    let error: AiProviderClientError | null = null;
    try {
      await this.execute(
        snapshot,
        [{ role: 'user', content: 'Reply with OK.' }],
        { actorId: checkedBy, operation: 'health_check' },
      );
    } catch (caught) {
      error = toAiProviderClientError(caught);
    }
    const latencyMs = Math.max(0, Date.now() - startedAt);
    const recorded = await this.providerService.recordHealthResult(snapshot, {
      healthy: error === null,
      latencyMs,
      checkedBy,
      httpStatus: error?.upstreamHttpStatus ?? null,
      errorCode: error?.code ?? null,
      diagnostic: error
        ? {
            category: error.category,
            retryable: error.retryable,
            retryAfterMs: error.retryAfterMs,
          }
        : {},
    });
    return {
      healthy: error === null,
      providerId,
      latencyMs,
      errorCode: error?.code ?? null,
      httpStatus: error?.upstreamHttpStatus ?? null,
      applied: recorded.applied,
    };
  }

  private async execute(
    snapshot: AiProviderInvocationSnapshot,
    rawMessages: OpenAiMessage[],
    context: {
      actorId: string | null;
      operation: string;
      signal?: AbortSignal;
      timeoutMs?: number;
    },
  ): Promise<ExecutionOutcome> {
    const requestId = randomUUID();
    const startedAt = Date.now();
    let release: (() => void) | undefined;
    let error: AiProviderClientError | null = null;
    let outcome: ExecutionOutcome | null = null;
    let usage: OpenAiTokenUsage = {
      promptTokens: 0,
      completionTokens: 0,
      totalTokens: 0,
    };
    let upstreamHttpStatus: number | null = null;

    try {
      assertNotAborted(context.signal);
      const messages = normalizeMessages(rawMessages);
      release = this.limiter.acquire(
        snapshot.providerId,
        snapshot.requestsPerMinute,
        snapshot.maxConcurrency,
      );
      const endpoint = buildAiProviderEndpoint(
        snapshot.baseUrl,
        snapshot.apiPath,
      );
      const deadlineAt =
        startedAt +
        Math.min(
          snapshot.requestTimeoutMs,
          context.timeoutMs ?? snapshot.requestTimeoutMs,
        );
      const target = await this.egressService.resolve(
        endpoint,
        remainingTimeout(deadlineAt),
      );
      assertNotAborted(context.signal);
      const body = buildRequestBody(snapshot, messages);
      const response = await this.transport.send({
        target,
        headers: buildRequestHeaders(snapshot),
        body,
        timeoutMs: remainingTimeout(deadlineAt),
        maxResponseBytes: snapshot.maxResponseBytes,
        signal: context.signal,
      });
      upstreamHttpStatus = response.statusCode || null;
      assertSuccessfulResponse(response);
      const parsed = parseCompletionResponse(response);
      usage = parsed.usage;
      outcome = {
        requestId,
        providerId: snapshot.providerId,
        model: parsed.model || snapshot.defaultModel,
        content: parsed.content,
        finishReason: parsed.finishReason,
        usage,
        latencyMs: Math.max(0, Date.now() - startedAt),
      };
    } catch (caught) {
      error = toAiProviderClientError(caught);
    } finally {
      release?.();
    }

    const latencyMs = Math.max(0, Date.now() - startedAt);
    try {
      await this.providerService.recordUsage({
        providerId: snapshot.providerId,
        secretVersionId: snapshot.secretVersionId,
        configRevision: snapshot.configRevision,
        requestId,
        operation: context.operation,
        modelName: snapshot.defaultModel,
        requestStatus: error
          ? AiProviderRequestStatus.ERROR
          : AiProviderRequestStatus.SUCCESS,
        httpStatus: error?.upstreamHttpStatus ?? upstreamHttpStatus,
        errorCode: error?.code ?? null,
        ...usage,
        latencyMs,
        actorId: context.actorId,
      });
    } catch {
      if (!error) {
        error = new AiProviderClientError(
          'AI_PROVIDER_USAGE_LOG_FAILED',
          'audit',
          true,
        );
      }
    }
    if (error) throw error;
    if (!outcome) {
      throw new AiProviderClientError(
        'AI_PROVIDER_RESPONSE_INVALID',
        'protocol',
        false,
      );
    }
    return outcome;
  }
}

function buildRequestHeaders(
  snapshot: AiProviderInvocationSnapshot,
): Record<string, string> {
  let customHeaders: Record<string, string>;
  try {
    customHeaders = normalizeCustomHeaders(snapshot.customHeaders);
  } catch {
    throw new AiProviderClientError(
      'AI_PROVIDER_CUSTOM_HEADERS_INVALID',
      'security',
      false,
    );
  }
  const headers: Record<string, string> = {
    accept: 'application/json',
    'accept-encoding': 'identity',
    'content-type': 'application/json',
    'user-agent': 'SanqingqiBI-AI-Provider/1.0',
    ...customHeaders,
  };
  if (snapshot.authType === AiProviderAuthType.BEARER) {
    headers.authorization = `Bearer ${snapshot.apiKey}`;
  } else {
    if (!snapshot.authHeaderName) {
      throw new AiProviderClientError(
        'AI_PROVIDER_AUTH_CONFIGURATION_INVALID',
        'configuration',
        false,
      );
    }
    headers[snapshot.authHeaderName] = snapshot.apiKey;
  }
  return headers;
}

function buildRequestBody(
  snapshot: AiProviderInvocationSnapshot,
  messages: OpenAiMessage[],
): Buffer {
  const serialized = JSON.stringify({
    model: snapshot.defaultModel,
    messages,
    temperature: snapshot.temperature,
    max_tokens: snapshot.maxOutputTokens,
    stream: false,
  });
  const body = Buffer.from(serialized, 'utf8');
  if (body.byteLength > MAX_REQUEST_BYTES) {
    throw new AiProviderClientError(
      'AI_PROVIDER_REQUEST_TOO_LARGE',
      'configuration',
      false,
    );
  }
  return body;
}

function normalizeMessages(value: unknown): OpenAiMessage[] {
  if (
    !Array.isArray(value) ||
    value.length === 0 ||
    value.length > MAX_MESSAGES
  ) {
    throw new AiProviderClientError(
      'AI_PROVIDER_MESSAGES_INVALID',
      'configuration',
      false,
    );
  }
  let characters = 0;
  return value.map((item) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      throw new AiProviderClientError(
        'AI_PROVIDER_MESSAGES_INVALID',
        'configuration',
        false,
      );
    }
    const record = item as Record<string, unknown>;
    if (
      !['system', 'user', 'assistant'].includes(String(record.role)) ||
      typeof record.content !== 'string' ||
      record.content.length === 0
    ) {
      throw new AiProviderClientError(
        'AI_PROVIDER_MESSAGES_INVALID',
        'configuration',
        false,
      );
    }
    characters += record.content.length;
    if (characters > MAX_MESSAGE_CHARACTERS) {
      throw new AiProviderClientError(
        'AI_PROVIDER_REQUEST_TOO_LARGE',
        'configuration',
        false,
      );
    }
    return {
      role: record.role as OpenAiMessage['role'],
      content: record.content,
    };
  });
}

function assertSuccessfulResponse(response: AiProviderHttpResponse): void {
  const status = response.statusCode;
  if (status >= 200 && status < 300) return;
  if (status >= 300 && status < 400) {
    throw new AiProviderClientError(
      'AI_PROVIDER_REDIRECT_FORBIDDEN',
      'security',
      false,
      status,
    );
  }
  if (status === 401 || status === 403) {
    throw new AiProviderClientError(
      'AI_PROVIDER_AUTHENTICATION_FAILED',
      'authentication',
      false,
      status,
    );
  }
  if (status === 429) {
    throw new AiProviderClientError(
      'AI_PROVIDER_UPSTREAM_RATE_LIMITED',
      'capacity',
      true,
      status,
      parseRetryAfter(response.headers['retry-after']),
    );
  }
  if (status >= 500 && status < 600) {
    throw new AiProviderClientError(
      'AI_PROVIDER_UPSTREAM_UNAVAILABLE',
      'upstream',
      true,
      status,
    );
  }
  throw new AiProviderClientError(
    'AI_PROVIDER_UPSTREAM_REQUEST_REJECTED',
    'upstream',
    false,
    status || null,
  );
}

function parseCompletionResponse(response: AiProviderHttpResponse): {
  model: string;
  content: string;
  finishReason: string | null;
  usage: OpenAiTokenUsage;
} {
  let parsed: unknown;
  try {
    parsed = JSON.parse(response.body.toString('utf8'));
  } catch {
    throw new AiProviderClientError(
      'AI_PROVIDER_RESPONSE_INVALID',
      'protocol',
      false,
      response.statusCode,
    );
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new AiProviderClientError(
      'AI_PROVIDER_RESPONSE_INVALID',
      'protocol',
      false,
      response.statusCode,
    );
  }
  const record = parsed as Record<string, unknown>;
  const choices = Array.isArray(record.choices)
    ? (record.choices as unknown[])
    : [];
  const first: unknown = choices[0] ?? null;
  const message =
    first && typeof first === 'object' && !Array.isArray(first)
      ? (first as Record<string, unknown>).message
      : null;
  const content =
    message && typeof message === 'object' && !Array.isArray(message)
      ? (message as Record<string, unknown>).content
      : null;
  if (typeof content !== 'string') {
    throw new AiProviderClientError(
      'AI_PROVIDER_RESPONSE_INVALID',
      'protocol',
      false,
      response.statusCode,
    );
  }
  const firstRecord = first as Record<string, unknown>;
  return {
    model: typeof record.model === 'string' ? record.model.slice(0, 128) : '',
    content,
    finishReason:
      typeof firstRecord.finish_reason === 'string'
        ? firstRecord.finish_reason.slice(0, 64)
        : null,
    usage: parseUsage(record.usage),
  };
}

function parseUsage(value: unknown): OpenAiTokenUsage {
  const record =
    value && typeof value === 'object' && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {};
  const promptTokens = normalizeTokenCount(record.prompt_tokens);
  const completionTokens = normalizeTokenCount(record.completion_tokens);
  const reportedTotal = normalizeTokenCount(record.total_tokens);
  return {
    promptTokens,
    completionTokens,
    totalTokens: reportedTotal || promptTokens + completionTokens,
  };
}

function normalizeTokenCount(value: unknown): number {
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0) return 0;
  return Math.min(2_147_483_647, Math.trunc(number));
}

function parseRetryAfter(value: string | string[] | undefined): number | null {
  const raw = Array.isArray(value) ? value[0] : value;
  if (!raw) return null;
  const seconds = Number(raw);
  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.min(3_600_000, Math.ceil(seconds * 1000));
  }
  const timestamp = Date.parse(raw);
  if (!Number.isFinite(timestamp)) return null;
  return Math.min(3_600_000, Math.max(0, timestamp - Date.now()));
}

function normalizeOperation(value: string): string {
  const normalized = String(value || '')
    .trim()
    .toLowerCase();
  return /^[a-z][a-z0-9_-]{0,31}$/.test(normalized) ? normalized : 'completion';
}

function remainingTimeout(deadlineAt: number): number {
  const remaining = Math.trunc(deadlineAt - Date.now());
  if (remaining <= 0) {
    throw new AiProviderClientError('AI_PROVIDER_TIMEOUT', 'timeout', true);
  }
  return remaining;
}

function assertNotAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new AiProviderClientError(
      'AI_PROVIDER_REQUEST_CANCELLED',
      'cancelled',
      false,
    );
  }
}

function normalizeExecutionTimeout(
  value: number | undefined,
): number | undefined {
  if (value === undefined) return undefined;
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new AiProviderClientError(
      'AI_PROVIDER_TIMEOUT_INVALID',
      'configuration',
      false,
    );
  }
  return Math.min(value, 600_000);
}
