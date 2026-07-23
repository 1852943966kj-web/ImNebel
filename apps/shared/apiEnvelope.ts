export type ParsedApiEnvelope<T> =
  | { kind: 'success'; code: 0; data: T; payload: Record<string, unknown> }
  | { kind: 'failure'; code: number; payload: Record<string, unknown> }
  | { kind: 'invalid'; payload: unknown };

function parseBusinessCode(value: unknown): number | undefined {
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined;
  if (typeof value !== 'string' || !/^\d{1,9}$/.test(value)) return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

export function parseApiEnvelope<T>(payload: unknown): ParsedApiEnvelope<T> {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return { kind: 'invalid', payload };
  }

  const record = payload as Record<string, unknown>;
  const code = parseBusinessCode(record.code);
  if (code === undefined) return { kind: 'invalid', payload };
  if (code !== 0) return { kind: 'failure', code, payload: record };
  if (!Object.prototype.hasOwnProperty.call(record, 'data')) return { kind: 'invalid', payload };
  return { kind: 'success', code: 0, data: record.data as T, payload: record };
}
