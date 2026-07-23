import dayjs from 'dayjs';

type FieldFormatMeta = {
  fieldType?: string | null;
  type?: string | null;
  displayFormat?: string | null;
  numberFormat?: string | null;
};

function normalizeType(meta?: FieldFormatMeta | string | null): string {
  const raw = typeof meta === 'string' ? meta : meta?.fieldType || meta?.type || '';
  const t = raw.toUpperCase();
  if (['INTEGER', 'INT', 'BIGINT', 'SMALLINT', 'DECIMAL', 'NUMERIC', 'FLOAT', 'DOUBLE', 'REAL', 'NUMBER'].includes(t)) return 'number';
  if (['DATE', 'DATETIME', 'TIMESTAMP', 'TIME'].includes(t)) return 'date';
  if (['BOOLEAN', 'BOOL'].includes(t)) return 'boolean';
  return 'string';
}

function decimalsFromPattern(pattern: string): number {
  const decimalPart = pattern.split('.')[1] || '';
  return decimalPart.replace(/[^0]/g, '').length;
}

function formatNumber(value: number, pattern?: string | null): string {
  if (!Number.isFinite(value)) return '';
  if (!pattern) return String(value);
  if (pattern.includes('%')) {
    return (value * 100).toFixed(decimalsFromPattern(pattern)) + '%';
  }
  const fixed = value.toFixed(decimalsFromPattern(pattern));
  if (!pattern.includes(',')) return fixed;
  const [intPart, decimalPart] = fixed.split('.');
  const withComma = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return decimalPart !== undefined ? `${withComma}.${decimalPart}` : withComma;
}

export function formatFieldValue(value: unknown, meta?: FieldFormatMeta | string | null, overrideFormat?: string | null): string {
  if (value === null || value === undefined || value === '') return '-';
  const kind = normalizeType(meta);
  if (kind === 'number') {
    const numeric = typeof value === 'number' ? value : Number(value);
    return Number.isFinite(numeric) ? formatNumber(numeric, overrideFormat || (typeof meta === 'string' ? null : meta?.numberFormat)) : String(value);
  }
  if (kind === 'date') {
    const format = overrideFormat || (typeof meta === 'string' ? null : meta?.displayFormat) || 'YYYY-MM-DD';
    const parsed = dayjs(value as string | number | Date);
    return parsed.isValid() ? parsed.format(format) : String(value);
  }
  return String(value);
}

export function defaultFieldFormat(fieldType?: string | null): string | null {
  return normalizeType(fieldType) === 'date' ? 'YYYY-MM-DD' : null;
}

export function defaultNumberFormat(fieldType?: string | null): string | null {
  return normalizeType(fieldType) === 'number' ? '0,0.00' : null;
}

export function formatLocalDateTime(value?: string | number | Date | null): string {
  if (!value) return '-';
  const parsed = dayjs(value);
  return parsed.isValid() ? parsed.format('YYYY-MM-DD HH:mm:ss') : String(value);
}
