import axios, {
  type AxiosRequestConfig,
  type AxiosResponse,
  type InternalAxiosRequestConfig,
} from 'axios';
import { message } from 'ant-design-vue';
import { ApiError, apiErrorStatus, createApiError } from '@shared/apiError';
import { parseApiEnvelope } from '@shared/apiEnvelope';
import { handleUnauthorizedFailure } from '../composables/useSessionRecovery';

export interface SessionAwareRequestConfig extends AxiosRequestConfig {
  skipAuthorization?: boolean;
  skipSessionRecovery?: boolean;
  suppressErrorMessage?: boolean;
}

type InternalSessionAwareConfig = InternalAxiosRequestConfig & {
  requestSessionToken?: string;
  skipAuthorization?: boolean;
  skipSessionRecovery?: boolean;
  suppressErrorMessage?: boolean;
};

export function normalizeApiBase(): string {
  return String(import.meta.env.VITE_API_BASE || '').replace(/\/$/, '');
}

const baseConfig: AxiosRequestConfig = {
  baseURL: normalizeApiBase(),
  timeout: 30000,
};

const instance = axios.create(baseConfig);
const rawInstance = axios.create({
  ...baseConfig,
  validateStatus: (status) => (status >= 200 && status < 300) || status === 304,
});

function attachAuthorization(config: InternalAxiosRequestConfig): InternalAxiosRequestConfig {
  const sessionConfig = config as InternalSessionAwareConfig;
  const token = localStorage.getItem('accessToken') || '';
  sessionConfig.requestSessionToken = token;
  if (sessionConfig.skipAuthorization) {
    config.headers.delete?.('Authorization');
  } else if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
}

async function normalizeFailure(
  status: number,
  payload: unknown,
  config: InternalSessionAwareConfig | undefined,
  requestId?: unknown,
  cause?: unknown,
): Promise<ApiError> {
  const apiError = createApiError({ status, payload, requestId, cause });
  if (apiErrorStatus(apiError) === 401) {
    return handleUnauthorizedFailure(config?.requestSessionToken || '', apiError, {
      skip: config?.skipSessionRecovery === true,
    });
  } else if (!config?.suppressErrorMessage) {
    message.error(apiError.message);
  }
  return apiError;
}

async function unwrapResponseData<T>(response: AxiosResponse): Promise<T> {
  const parsed = parseApiEnvelope<T>(response.data);
  if (parsed.kind === 'invalid') {
    throw await normalizeFailure(
      response.status,
      response.data ?? null,
      response.config as InternalSessionAwareConfig,
      response.headers?.['x-request-id'],
      new TypeError('Invalid API envelope'),
    );
  }
  if (parsed.kind === 'success') return parsed.data;

  throw await normalizeFailure(
    response.status,
    parsed.payload,
    response.config as InternalSessionAwareConfig,
    response.headers?.['x-request-id'],
  );
}

async function normalizeAxiosFailure(error: unknown): Promise<never> {
  if (error instanceof ApiError) throw error;
  const candidate = error as {
    response?: { status?: number; data?: unknown; headers?: Record<string, unknown> };
    config?: InternalSessionAwareConfig;
  };
  const apiError = await normalizeFailure(
    Number(candidate.response?.status || 0),
    candidate.response?.data ?? null,
    candidate.config,
    candidate.response?.headers?.['x-request-id'],
    error,
  );
  throw apiError;
}

instance.interceptors.request.use(attachAuthorization, (error) => Promise.reject(error));
rawInstance.interceptors.request.use(attachAuthorization, (error) => Promise.reject(error));
instance.interceptors.response.use(unwrapResponseData, normalizeAxiosFailure);
rawInstance.interceptors.response.use((response: AxiosResponse) => response, normalizeAxiosFailure);

export interface RawResponse<T> {
  data: T | null;
  status: number;
  etag?: string;
}

export async function requestRaw<T>(config: SessionAwareRequestConfig): Promise<RawResponse<T>> {
  const response = await rawInstance.request(config);
  return {
    status: response.status,
    etag: response.headers?.etag,
    data: response.status === 304 ? null : await unwrapResponseData<T>(response),
  };
}

export function get<T>(url: string, params?: Record<string, unknown>, config?: SessionAwareRequestConfig): Promise<T> {
  return instance.get(url, { params, ...config }) as Promise<T>;
}

export function post<T>(url: string, data?: unknown, config?: SessionAwareRequestConfig): Promise<T> {
  return instance.post(url, data, config) as Promise<T>;
}

export function put<T>(url: string, data?: unknown, config?: SessionAwareRequestConfig): Promise<T> {
  return instance.put(url, data, config) as Promise<T>;
}

export function patch<T>(url: string, data?: unknown, config?: SessionAwareRequestConfig): Promise<T> {
  return instance.patch(url, data, config) as Promise<T>;
}

export function del<T>(url: string, config?: SessionAwareRequestConfig): Promise<T> {
  return instance.delete(url, config) as Promise<T>;
}

export default instance;
