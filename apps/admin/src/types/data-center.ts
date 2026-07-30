export interface PagedResult<T> {
  list: T[];
  total: number;
  pageNo: number;
  pageSize: number;
}

export interface DataSource {
  id: string;
  sourceCode: string;
  sourceName: string;
  sourceType: string;
  connectionMode: string;
  syncMode: string;
  status: string;
  lastSyncAt: string | null;
  configJson: Record<string, unknown>;
  createdAt: string;
}

export interface Dataset {
  id: string;
  datasetCode: string;
  datasetName: string;
  sourceId: string;
  description: string | null;
  status: string;
  latestDataAt: string | null;
  createdAt: string;
}

export interface DatasetField {
  id: string;
  datasetId: string;
  physicalFieldName: string;
  businessFieldCode: string;
  businessFieldName: string;
  fieldType: string;
  sourceTableName: string | null;
  isFilterable: boolean;
  isGroupable: boolean;
  isAggregatable: boolean;
  defaultAggType: string | null;
  displayFormat: string | null;
  numberFormat: string | null;
  isHidden: boolean;
  sortNo: number;
  status: string;
  createdAt: string;
}

export interface FieldMapping {
  id: string;
  datasetId: string;
  physicalFieldName: string;
  standardFieldCode: string;
  standardFieldName: string;
  mappingNote: string | null;
  createdAt: string;
}

export interface ComputedField {
  id: string;
  datasetId: string;
  fieldCode: string;
  fieldName: string;
  formulaExpr: string;
  returnType: string;
  description: string | null;
  status: string;
  createdAt: string;
}

export interface DatasetPreview {
  datasetId: string;
  datasetName: string;
  fields: DatasetField[];
  rows: Array<Record<string, string | number | boolean | null>>;
  tables?: string[];
  tableRowCounts?: Record<string, number>;
  total?: number;
  pageNo?: number;
  pageSize?: number;
  previewDate?: { field: string; value: string } | null;
  warning?: string | null;
}

export interface DatasetQueryMeasure {
  field: string;
  aggregation: 'SUM' | 'COUNT' | 'AVG' | 'MAX' | 'MIN' | 'RATIO';
  alias?: string;
  metricKind?: 'value' | 'ratio';
  numeratorField?: string;
  denominatorField?: string;
  numeratorAggregation?: 'SUM' | 'COUNT' | 'AVG' | 'MAX' | 'MIN';
  denominatorAggregation?: 'SUM' | 'COUNT' | 'AVG' | 'MAX' | 'MIN';
  ratioMultiplier?: number;
  unit?: string;
  unitSuffix?: string;
}

export interface DatasetQueryPayload {
  tableName?: string;
  dimensions?: string[];
  measures?: DatasetQueryMeasure[];
  fields?: string[];
  limit?: number;
  filters?: Array<{ field: string; operator: string; value: unknown }>;
  orderBy?: Array<{ field: string; direction: 'asc' | 'desc' }>;
  inputNodeId?: string;
  chartInputNodeId?: string;
}

export interface DatasetQueryResult {
  datasetId: string;
  tableName?: string;
  rows: Array<Record<string, string | number | boolean | null>>;
  total: number;
}

// Form types
export interface DataSourceForm {
  sourceCode: string;
  sourceName: string;
  sourceType: string;
  connectionMode: string;
  syncMode: string;
  config: Record<string, unknown>;
}

export interface DataSourceUpdateForm {
  sourceName?: string;
  sourceType?: string;
  connectionMode?: string;
  syncMode?: string;
  config?: Record<string, unknown>;
}

export interface DatasetForm {
  datasetCode: string;
  datasetName: string;
  sourceId: string;
  description?: string;
}

export interface DatasetFieldUpdatePayload {
  fieldId: string;
  businessFieldCode?: string;
  businessFieldName?: string;
  fieldType?: string;
  isFilterable?: boolean;
  isGroupable?: boolean;
  isAggregatable?: boolean;
  defaultAggType?: string | null;
  displayFormat?: string | null;
  numberFormat?: string | null;
  isHidden?: boolean;
}

export interface FieldMappingUpdatePayload {
  physicalFieldName: string;
  standardFieldCode: string;
  standardFieldName: string;
  mappingNote?: string;
}

export interface ComputedFieldForm {
  fieldCode: string;
  fieldName: string;
  formulaExpr: string;
  returnType: string;
  description?: string;
}

export interface Department {
  id: string;
  deptCode: string;
  deptName: string;
  parentId: string | null;
  deptPath: string | null;
  status: string;
  sortNo?: number;
  createdAt?: string;
}
