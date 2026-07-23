import { apiErrorStatus } from './apiError';

export type PageState =
  | { phase: 'loading'; message: string }
  | { phase: 'ready' }
  | {
      phase: 'empty';
      kind: 'collection' | 'search';
      title: string;
      description: string;
      actionLabel?: string;
    }
  | { phase: 'error'; title: string; description: string; retryable: boolean }
  | { phase: 'unauthorized'; title: string; description: string; loginLabel: string };

export type ResolvePageStateInput = {
  pending: boolean;
  authorized: boolean;
  error?: unknown;
  itemCount?: number;
  hasActiveQuery?: boolean;
  emptyTitle: string;
  emptyDescription: string;
  emptyActionLabel?: string;
};

const FALLBACK_ERROR_MESSAGE = '请求失败，请稍后重试';
const TECHNICAL_ERROR_PATTERN = /(?:cannot read properties|is not (?:a function|defined|iterable)|unexpected token|json\.parse|axios|request failed|status code|queryfailed|syntax error|\b(?:select|insert|update|delete|drop|alter)\b|(?:^|\s)at\s+[\w$.]+\s*\()/i;

function trustedBusinessMessage(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const message = value.trim();
  if (!message || message.length > 120 || !/[\u3400-\u9fff]/u.test(message)) return undefined;
  if (/[\r\n]/.test(message) || TECHNICAL_ERROR_PATTERN.test(message)) return undefined;
  if (/(?:http|状态码|错误码|请求错误)[^\r\n]{0,12}\b[45]\d{2}\b/i.test(message)) return undefined;
  return message;
}

function errorMessage(error: unknown): string {
  if (typeof error === 'string') return trustedBusinessMessage(error) || FALLBACK_ERROR_MESSAGE;
  if (!error || typeof error !== 'object') return FALLBACK_ERROR_MESSAGE;

  const candidate = error as {
    message?: unknown;
    response?: { data?: { message?: unknown; error?: unknown } };
  };
  const values = [candidate.response?.data?.message, candidate.response?.data?.error, candidate.message];
  for (const value of values) {
    const message = trustedBusinessMessage(value);
    if (message) return message;
  }
  return FALLBACK_ERROR_MESSAGE;
}

export function resolvePageState(input: ResolvePageStateInput): PageState {
  if (input.pending) return { phase: 'loading', message: '正在加载...' };

  if (!input.authorized || apiErrorStatus(input.error) === 401) {
    return {
      phase: 'unauthorized',
      title: '登录状态已失效',
      description: '请重新登录后继续',
      loginLabel: '重新登录',
    };
  }

  if (input.error !== undefined && input.error !== null) {
    return {
      phase: 'error',
      title: '加载失败',
      description: errorMessage(input.error),
      retryable: true,
    };
  }

  if (input.itemCount === 0) {
    return {
      phase: 'empty',
      kind: input.hasActiveQuery ? 'search' : 'collection',
      title: input.emptyTitle,
      description: input.emptyDescription,
      ...(input.emptyActionLabel ? { actionLabel: input.emptyActionLabel } : {}),
    };
  }

  return { phase: 'ready' };
}
