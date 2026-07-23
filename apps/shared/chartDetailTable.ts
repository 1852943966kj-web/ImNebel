export type ChartDetailField = {
  field: string;
  displayName?: string;
};

export type ChartDetailColumn = {
  key: string;
  title: string;
  dataIndex: string;
};

export type ChartDetailTable = {
  columns: ChartDetailColumn[];
  rows: Array<Record<string, unknown>>;
  filterSummary: string[];
  conclusion: string;
  dataUpdatedAt?: string;
  qualityWarnings: string[];
};

export type ChartDetailTableInput = {
  rows: Array<Record<string, unknown>>;
  fields: ChartDetailField[];
  filters?: Record<string, unknown>;
  title?: string;
  dataUpdatedAt?: string;
  qualityWarnings?: string[];
};

function text(value: unknown): string {
  return String(value ?? '').trim();
}

function formatDateTime(value: string): string {
  const isoWallTime = value.match(/^(\d{4}-\d{2}-\d{2})[T\s](\d{2}):(\d{2})/);
  if (isoWallTime) return `${isoWallTime[1]} ${isoWallTime[2]}:${isoWallTime[3]}`;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  const pad = (part: number) => String(part).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function summarizeValue(value: unknown): string {
  if (Array.isArray(value)) {
    const parts = value.map((item) => text(item)).filter(Boolean);
    if (parts.length === 2) return `${parts[0]} 至 ${parts[1]}`;
    return parts.join('、') || '未选择';
  }
  if (value && typeof value === 'object') {
    return Object.entries(value as Record<string, unknown>)
      .map(([key, nested]) => `${key}=${summarizeValue(nested)}`)
      .join('，') || '未选择';
  }
  return text(value) || '未选择';
}

function normalizeFields(rows: Array<Record<string, unknown>>, fields: ChartDetailField[]): ChartDetailField[] {
  const explicit = fields
    .map((field) => ({ field: text(field.field), displayName: text(field.displayName) || undefined }))
    .filter((field) => field.field);
  if (explicit.length > 0) return explicit;
  return Object.keys(rows[0] || {}).map((field) => ({ field }));
}

export function buildChartDetailTable(input: ChartDetailTableInput): ChartDetailTable {
  const rows = Array.isArray(input.rows) ? input.rows : [];
  const fields = normalizeFields(rows, Array.isArray(input.fields) ? input.fields : []);
  const columns = fields.map((field) => ({
    key: field.field,
    title: text(field.displayName) || field.field,
    dataIndex: field.field,
  }));
  const filters = input.filters && typeof input.filters === 'object' && !Array.isArray(input.filters)
    ? input.filters
    : {};
  const filterSummary = Object.entries(filters)
    .filter(([, value]) => value !== undefined && value !== null && text(value) !== '')
    .map(([key, value]) => `${key}：${summarizeValue(value)}`);
  const qualityWarnings = Array.isArray(input.qualityWarnings)
    ? input.qualityWarnings.map((item) => text(item)).filter(Boolean)
    : [];
  const title = text(input.title) || '图表';
  const dataUpdatedAt = text(input.dataUpdatedAt);
  const filterText = filterSummary.length ? `，当前筛选：${filterSummary.join('；')}` : '';
  const updatedText = dataUpdatedAt ? `，数据更新于 ${formatDateTime(dataUpdatedAt)}` : '';
  const warningText = qualityWarnings.length ? `。${qualityWarnings.join('；')}` : '';
  const conclusion = rows.length > 0
    ? `${title}包含 ${rows.length} 行明细${filterText}${updatedText}${warningText}`
    : `${title}在当前条件下无结果${filterText}${updatedText}${warningText}`;

  return {
    columns,
    rows,
    filterSummary,
    conclusion,
    dataUpdatedAt: dataUpdatedAt || undefined,
    qualityWarnings,
  };
}
