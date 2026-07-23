type ErrorLike = {
  status?: unknown;
  statusCode?: unknown;
  code?: unknown;
  message?: unknown;
  response?: {
    status?: unknown;
    data?: {
      code?: unknown;
      statusCode?: unknown;
      message?: unknown;
    };
  };
};

function finiteNumber(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && /^\d+$/.test(value.trim())) return Number(value.trim());
  return undefined;
}

function statusFromError(error: unknown): number | undefined {
  if (!error || typeof error !== 'object') return undefined;
  const candidate = error as ErrorLike;
  const responseStatus = finiteNumber(candidate.response?.status);
  const directStatus = finiteNumber(candidate.status) ?? finiteNumber(candidate.statusCode);
  const businessCode = finiteNumber(candidate.code)
    ?? finiteNumber(candidate.response?.data?.code)
    ?? finiteNumber(candidate.response?.data?.statusCode);
  const status = responseStatus ?? directStatus;
  if (status !== undefined && (status < 200 || status >= 300)) return status;
  return businessCode;
}

function looksLikeNetworkFailure(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const candidate = error as ErrorLike;
  const code = String(candidate.code ?? '').toUpperCase();
  const message = String(candidate.message ?? '').toLowerCase();
  return code === 'ERR_NETWORK'
    || code === 'ECONNABORTED'
    || message.includes('network error')
    || message.includes('failed to fetch');
}

export function authLoginErrorMessage(error: unknown): string {
  const status = statusFromError(error);
  if (status === 400 || status === 401) return '用户名或密码不正确';
  if (status === 403) return '当前账号无权登录此应用';
  if (status === 429) return '登录尝试过于频繁，请稍后再试';
  if (status === 0 || looksLikeNetworkFailure(error)) return '无法连接服务器，请检查网络后重试';
  if (status !== undefined && status >= 500) return '服务暂时不可用，请稍后重试';
  return '登录失败，请重试';
}
