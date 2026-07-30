import { ApiError, apiErrorStatus, createApiError } from '@shared/apiError';
import { parseApiEnvelope } from '@shared/apiEnvelope';
import { handleUnauthorizedFailure } from '../composables/useSessionRecovery';

const API_BASE = String(import.meta.env.VITE_API_BASE || '').replace(/\/$/, '');

export interface ApiResponse<T> {
  code: number;
  message: string;
  data: T;
  requestId: string;
}

export interface RawApiResponse<T> {
  status: number;
  etag?: string;
  code: number;
  message: string;
  data: T | null;
  requestId: string;
}

export interface ApiRequestOptions {
  skipAuthorization?: boolean;
  skipSessionRecovery?: boolean;
  signal?: AbortSignal;
}

type RequestResult<T> = {
  response: Response;
  envelope: ApiResponse<T>;
};

function isAbortError(error: unknown): boolean {
  return Boolean(error && typeof error === 'object' && (error as { name?: string }).name === 'AbortError');
}

function getToken(): string {
  if (typeof window !== 'undefined') return localStorage.getItem('accessToken') || '';
  return '';
}

async function readPayload(response: Response): Promise<unknown> {
  let text: string;
  try {
    text = await response.text();
  } catch (cause) {
    if (isAbortError(cause)) throw cause;
    throw createApiError({
      status: response.status,
      payload: null,
      requestId: response.headers.get('x-request-id'),
      cause,
    });
  }
  if (!text) {
    throw createApiError({
      status: response.status,
      payload: null,
      requestId: response.headers.get('x-request-id'),
      cause: new SyntaxError('Empty JSON response'),
    });
  }
  try {
    return JSON.parse(text) as unknown;
  } catch (cause) {
    throw createApiError({
      status: response.status,
      payload: null,
      requestId: response.headers.get('x-request-id'),
      cause,
    });
  }
}

async function rejectResponse(
  response: Response,
  payload: unknown,
  requestToken: string,
  skipSessionRecovery: boolean,
  cause?: unknown,
): Promise<never> {
  const apiError = createApiError({
    status: response.status,
    payload,
    requestId: response.headers.get('x-request-id'),
    cause,
  });
  if (apiErrorStatus(apiError) === 401) {
    return handleUnauthorizedFailure(requestToken, apiError, { skip: skipSessionRecovery });
  }
  throw apiError;
}

async function readPayloadOrRecover(
  response: Response,
  requestToken: string,
  skipSessionRecovery: boolean,
): Promise<unknown> {
  try {
    return await readPayload(response);
  } catch (error) {
    if (error instanceof ApiError && apiErrorStatus(error) === 401) {
      return handleUnauthorizedFailure(requestToken, error, { skip: skipSessionRecovery });
    }
    throw error;
  }
}

async function requestEnvelope<T>(
  path: string,
  init: RequestInit,
  options: ApiRequestOptions = {},
): Promise<RequestResult<T>> {
  const requestToken = getToken();
  const headers = new Headers(init.headers);
  headers.set('Content-Type', 'application/json');
  if (requestToken && options.skipAuthorization !== true) {
    headers.set('Authorization', `Bearer ${requestToken}`);
  }

  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, { ...init, headers });
  } catch (cause) {
    if (isAbortError(cause)) throw cause;
    throw createApiError({ status: 0, payload: null, cause });
  }

  const payload = await readPayloadOrRecover(response, requestToken, options.skipSessionRecovery === true);
  const parsed = parseApiEnvelope<T>(payload);
  if (!response.ok || parsed.kind !== 'success') {
    return rejectResponse(
      response,
      parsed.kind === 'failure' ? parsed.payload : payload,
      requestToken,
      options.skipSessionRecovery === true,
      parsed.kind === 'invalid' ? new TypeError('Invalid API envelope') : undefined,
    );
  }

  return {
    response,
    envelope: {
      code: 0,
      message: typeof parsed.payload.message === 'string' ? parsed.payload.message : 'success',
      data: parsed.data,
      requestId: typeof parsed.payload.requestId === 'string' ? parsed.payload.requestId : '',
    },
  };
}

export async function apiGet<T>(path: string, options?: ApiRequestOptions): Promise<ApiResponse<T>> {
  const result = await requestEnvelope<T>(path, { method: 'GET', signal: options?.signal }, options);
  return result.envelope;
}

export async function apiGetRaw<T>(path: string, etag?: string): Promise<RawApiResponse<T>> {
  const requestToken = getToken();
  const headers = new Headers({ 'Content-Type': 'application/json' });
  if (requestToken) headers.set('Authorization', `Bearer ${requestToken}`);
  if (etag) headers.set('If-None-Match', etag);

  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, { method: 'GET', headers });
  } catch (cause) {
    if (isAbortError(cause)) throw cause;
    throw createApiError({ status: 0, payload: null, cause });
  }

  const responseEtag = response.headers.get('etag') || undefined;
  if (response.status === 304) {
    return {
      status: 304,
      etag: responseEtag,
      code: 0,
      message: 'not modified',
      data: null,
      requestId: response.headers.get('x-request-id') || '',
    };
  }

  const payload = await readPayloadOrRecover(response, requestToken, false);
  const parsed = parseApiEnvelope<T>(payload);
  if (!response.ok || parsed.kind !== 'success') {
    return rejectResponse(
      response,
      parsed.kind === 'failure' ? parsed.payload : payload,
      requestToken,
      false,
      parsed.kind === 'invalid' ? new TypeError('Invalid API envelope') : undefined,
    );
  }

  return {
    status: response.status,
    etag: responseEtag,
    code: 0,
    message: typeof parsed.payload.message === 'string' ? parsed.payload.message : 'success',
    data: parsed.data,
    requestId: typeof parsed.payload.requestId === 'string' ? parsed.payload.requestId : '',
  };
}

export async function apiPost<T>(
  path: string,
  body?: unknown,
  options?: ApiRequestOptions,
): Promise<ApiResponse<T>> {
  const result = await requestEnvelope<T>(path, {
    method: 'POST',
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: options?.signal,
  }, options);
  return result.envelope;
}

export { ApiError };
