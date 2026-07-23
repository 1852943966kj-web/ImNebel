import { ApiError, apiErrorStatus, createApiError } from '@shared/apiError';
import { parseApiEnvelope } from '@shared/apiEnvelope';
import { handleUnauthorizedFailure } from '../composables/useSessionRecovery';
import { normalizeApiBase } from '../utils/request';

const API_BASE = normalizeApiBase();

export interface ApiRequestOptions {
  skipSessionRecovery?: boolean;
}

function getToken(): string {
  if (typeof window !== 'undefined') return localStorage.getItem('accessToken') || '';
  return '';
}

async function responsePayload(response: Response): Promise<unknown> {
  let text: string;
  try {
    text = await response.text();
  } catch (cause) {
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
    return await responsePayload(response);
  } catch (error) {
    if (error instanceof ApiError && apiErrorStatus(error) === 401) {
      return handleUnauthorizedFailure(requestToken, error, { skip: skipSessionRecovery });
    }
    throw error;
  }
}

async function request<T>(path: string, init: RequestInit, options: ApiRequestOptions = {}): Promise<T> {
  const requestToken = getToken();
  const headers = new Headers(init.headers);
  headers.set('Content-Type', 'application/json');
  if (requestToken) headers.set('Authorization', `Bearer ${requestToken}`);

  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, { ...init, headers });
  } catch (cause) {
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
  return parsed.data;
}

export function apiGet<T>(path: string, options?: ApiRequestOptions): Promise<T> {
  return request<T>(path, { method: 'GET' }, options);
}

export function apiPost<T>(path: string, body?: unknown, options?: ApiRequestOptions): Promise<T> {
  return request<T>(path, {
    method: 'POST',
    body: body === undefined ? undefined : JSON.stringify(body),
  }, options);
}

export function apiPut<T>(path: string, body?: unknown, options?: ApiRequestOptions): Promise<T> {
  return request<T>(path, {
    method: 'PUT',
    body: body === undefined ? undefined : JSON.stringify(body),
  }, options);
}

export function apiPatch<T>(path: string, body?: unknown, options?: ApiRequestOptions): Promise<T> {
  return request<T>(path, {
    method: 'PATCH',
    body: body === undefined ? undefined : JSON.stringify(body),
  }, options);
}

export function apiDelete<T>(path: string, options?: ApiRequestOptions): Promise<T> {
  return request<T>(path, { method: 'DELETE' }, options);
}

export { ApiError };
