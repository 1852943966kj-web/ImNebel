import { authLoginErrorMessage } from './authErrorMessage';

export interface ApiErrorOptions {
  status: number;
  code: number;
  message: string;
  requestId: string;
  data: unknown;
  cause?: unknown;
}

export interface CreateApiErrorInput {
  status?: unknown;
  payload?: unknown;
  requestId?: unknown;
  fallbackMessage?: string;
  cause?: unknown;
}

type ApiErrorResponse = {
  status: number;
  data: {
    code: number;
    message: string;
    requestId: string;
    data: unknown;
  };
};

const TECHNICAL_MESSAGE_PATTERN = /(?:cannot read properties|is not (?:a function|defined|iterable)|unexpected token|json\.parse|axios|request failed|status code|queryfailed|syntax error|<!doctype|<html|\.ts:\d+|\bat\s+[\w$.]+\s*\(|\b(?:select|insert|update|delete|drop|alter)\b)/i;

function finiteNumber(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && /^\d+$/.test(value.trim())) return Number(value.trim());
  return undefined;
}

function payloadRecord(payload: unknown): Record<string, unknown> | undefined {
  return payload && typeof payload === 'object' && !Array.isArray(payload)
    ? payload as Record<string, unknown>
    : undefined;
}

function trustedBusinessMessage(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const message = value.trim();
  if (!message || message.length > 120 || !/[\u3400-\u9fff]/u.test(message)) return undefined;
  if (/[\r\n]/.test(message) || TECHNICAL_MESSAGE_PATTERN.test(message)) return undefined;
  return message;
}

function isHttpStatus(status: number | undefined): status is number {
  return status !== undefined && status >= 100 && status <= 599;
}

function effectiveErrorStatus(status: number | undefined, code: number): number {
  if (isHttpStatus(status) && (status < 200 || status >= 300)) return status;
  return code || status || 0;
}

function defaultMessage(effectiveStatus: number): string {
  if (effectiveStatus === 401) return '登录状态已失效，请重新登录';
  if (effectiveStatus === 403) return '没有权限访问该内容';
  if (effectiveStatus === 404) return '请求的内容不存在';
  if (effectiveStatus === 429) return '请求过于频繁，请稍后重试';
  if (effectiveStatus === 0) return '网络连接异常，请稍后重试';
  if (effectiveStatus >= 500) return '服务暂不可用，请稍后重试';
  return '请求失败，请稍后重试';
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: number;
  readonly requestId: string;
  readonly data: unknown;
  readonly response: ApiErrorResponse;
  readonly cause?: unknown;

  constructor(options: ApiErrorOptions) {
    super(options.message);
    this.name = 'ApiError';
    this.status = options.status;
    this.code = options.code;
    this.requestId = options.requestId;
    this.data = options.data;
    this.cause = options.cause;
    this.response = {
      status: options.status,
      data: {
        code: options.code,
        message: options.message,
        requestId: options.requestId,
        data: options.data,
      },
    };
  }
}

export function createApiError(input: CreateApiErrorInput): ApiError {
  if (input.payload instanceof ApiError) return input.payload;

  const record = payloadRecord(input.payload);
  const inputStatus = finiteNumber(input.status);
  const status = inputStatus ?? 0;
  const code = finiteNumber(record?.code) ?? (status || 0);
  const bodyRequestId = typeof record?.requestId === 'string' ? record.requestId.trim() : '';
  const headerRequestId = typeof input.requestId === 'string' ? input.requestId.trim() : '';
  const requestId = bodyRequestId || headerRequestId;
  const data = record && 'data' in record ? record.data : null;
  const effectiveStatus = effectiveErrorStatus(inputStatus, code);
  const protectedHttpFailure = isHttpStatus(inputStatus)
    && (inputStatus < 200 || inputStatus >= 300)
    && [401, 403, 404].includes(inputStatus);
  const safeMessage = effectiveStatus >= 500 || protectedHttpFailure
    ? undefined
    : trustedBusinessMessage(record?.message) ?? trustedBusinessMessage(input.fallbackMessage);
  const message = effectiveStatus === 401 ? defaultMessage(effectiveStatus) : safeMessage ?? defaultMessage(effectiveStatus);

  return new ApiError({ status, code, message, requestId, data, cause: input.cause });
}

export function apiErrorStatus(error: unknown): number | undefined {
  if (!error || typeof error !== 'object') return undefined;
  const candidate = error as {
    code?: unknown;
    status?: unknown;
    statusCode?: unknown;
    response?: { status?: unknown; data?: { code?: unknown; statusCode?: unknown } };
  };
  const directStatus = finiteNumber(candidate.status) ?? finiteNumber(candidate.statusCode);
  const responseStatus = finiteNumber(candidate.response?.status);
  const httpStatus = responseStatus ?? directStatus;
  if (isHttpStatus(httpStatus) && (httpStatus < 200 || httpStatus >= 300)) return httpStatus;

  const businessCode = finiteNumber(candidate.code)
    ?? finiteNumber(candidate.response?.data?.code)
    ?? finiteNumber(candidate.response?.data?.statusCode);
  return businessCode ?? httpStatus;
}

export function isRequestCanceled(error: unknown): boolean {
  const seen = new Set<unknown>();
  let current = error;
  for (let depth = 0; current && typeof current === 'object' && depth < 8; depth += 1) {
    if (seen.has(current)) return false;
    seen.add(current);
    const candidate = current as {
      name?: unknown;
      code?: unknown;
      message?: unknown;
      cause?: unknown;
    };
    const name = String(candidate.name || '');
    const code = String(candidate.code || '');
    const message = String(candidate.message || '').toLowerCase();
    if (
      name === 'CanceledError'
      || name === 'AbortError'
      || code === 'ERR_CANCELED'
      || /\b(?:cancell?ed|aborted)\b/.test(message)
    ) return true;
    current = candidate.cause;
  }
  return false;
}

export function loginErrorMessage(error: unknown): string {
  return authLoginErrorMessage(error);
}

export function resourceStatusPath(error: unknown): '/forbidden' | '/not-found' | null {
  const status = apiErrorStatus(error);
  if (status === 403) return '/forbidden';
  if (status === 404) return '/not-found';
  return null;
}

export async function attemptResourceStatusNavigation(
  error: unknown,
  navigate: (path: '/forbidden' | '/not-found') => unknown | Promise<unknown>,
): Promise<boolean> {
  const path = resourceStatusPath(error);
  if (!path) return false;
  try {
    return !await navigate(path);
  } catch {
    return false;
  }
}
