export function sanitizeReturnPath(value: unknown, fallback: string): string {
  const input = typeof value === 'string' ? value : '';
  if (/[\u0000-\u001f\u007f]/.test(input)) return fallback;
  const raw = input.trim();
  if (!raw.startsWith('/') || raw.startsWith('//') || raw.includes('\\')) return fallback;
  try {
    const url = new URL(raw, 'http://local.invalid');
    const decodedPath = decodeURIComponent(url.pathname);
    const normalizedPath = decodedPath.replace(/\/+$/, '') || '/';
    if (
      url.origin !== 'http://local.invalid'
      || url.pathname.startsWith('//')
      || decodedPath.startsWith('//')
      || normalizedPath.toLowerCase() === '/login'
      || /[\\\u0000-\u001f\u007f]/.test(decodedPath)
    ) return fallback;
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return fallback;
  }
}

export function prepareLoginSubmission(
  loading: boolean,
  value: unknown,
  fallback: string,
): string | null {
  return loading ? null : sanitizeReturnPath(value, fallback);
}
