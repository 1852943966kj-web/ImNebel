export type SemanticFieldRole = 'dimension' | 'measure' | 'attribute';
export type SemanticJoinType = 'inner' | 'left' | 'right' | 'full';
export type SemanticRelationshipCardinality =
  | 'one_to_one'
  | 'one_to_many'
  | 'many_to_one'
  | 'many_to_many';
export type SemanticModelVersionStatus = 'draft' | 'published';

export interface SemanticModelTableDefinition {
  tableCode: string;
  tableName: string;
  sourceId: string;
  schemaName: string | null;
  physicalTableName: string;
  tableAlias: string;
  description: string | null;
  sortNo: number;
}

export interface SemanticModelFieldDefinition {
  tableCode: string;
  fieldCode: string;
  fieldName: string;
  physicalFieldName: string;
  dataType: string;
  semanticRole: SemanticFieldRole;
  isVisible: boolean;
  isNullable: boolean;
  isPrimaryKey: boolean;
  isRlsCandidate: boolean;
  sensitiveTag: string | null;
  defaultAggregation: string | null;
  displayFormat: string | null;
  description: string | null;
  sortNo: number;
}

export interface SemanticJoinCondition {
  leftFieldCode: string;
  rightFieldCode: string;
  operator: 'eq';
}

export interface SemanticModelRelationshipDefinition {
  relationshipCode: string;
  relationshipName: string;
  leftTableCode: string;
  rightTableCode: string;
  joinType: SemanticJoinType;
  cardinality: SemanticRelationshipCardinality;
  joinConditions: SemanticJoinCondition[];
  description: string | null;
  sortNo: number;
}

export interface SemanticModelMetricDefinition {
  metricCode: string;
  metricName: string;
  expression: string;
  fieldDependencies: string[];
  metricDependencies: string[];
  displayFormat: string | null;
  description: string | null;
  isAuthoritative: boolean;
  sortNo: number;
}

export interface SemanticModelDefinition {
  tables: SemanticModelTableDefinition[];
  fields: SemanticModelFieldDefinition[];
  relationships: SemanticModelRelationshipDefinition[];
  metrics: SemanticModelMetricDefinition[];
}

export interface SemanticModelRecord {
  id: string;
  modelCode: string;
  modelName: string;
  description: string | null;
  status: string;
  currentPublishedVersionId: string | null;
  createdBy: string;
  updatedBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface SemanticModelVersionRecord {
  id: string;
  modelId: string;
  versionNo: number;
  status: SemanticModelVersionStatus;
  sourceVersionId: string | null;
  definitionRevision: string;
  contentFingerprint: string | null;
  validationSnapshot: unknown[];
  createdBy: string;
  updatedBy: string;
  publishedBy: string | null;
  publishedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SemanticModelSnapshot extends SemanticModelDefinition {
  model: Pick<
    SemanticModelRecord,
    | 'id'
    | 'modelCode'
    | 'modelName'
    | 'description'
    | 'currentPublishedVersionId'
  >;
  version: Omit<SemanticModelVersionRecord, 'modelId' | 'createdAt' | 'updatedAt'>;
}

export interface SemanticModelDetail {
  model: SemanticModelRecord;
  versions: SemanticModelVersionRecord[];
}

export interface SemanticModelValidationIssue {
  code: string;
  path: string;
  message: string;
}

export interface SemanticModelValidationResult {
  valid: boolean;
  issues: SemanticModelValidationIssue[];
}

export interface SemanticModelValidationResponse
  extends SemanticModelValidationResult {
  versionId: string;
  definitionRevision: string;
}

export interface DiscoveredColumn {
  physicalColumnName: string;
  displayName: string;
  ordinalPosition: number;
  nativeType: string;
  normalizedType: string;
  nullable: boolean;
  characterMaximumLength: number | null;
  numericPrecision: number | null;
  numericScale: number | null;
  isPrimaryKey: boolean;
}

export interface DiscoveredForeignKey {
  name: string;
  columnNames: string[];
  referencedSchemaName: string | null;
  referencedTableName: string;
  referencedColumnNames: string[];
  updateRule?: string | null;
  deleteRule?: string | null;
}

export interface DiscoveredTable {
  schemaName: string | null;
  physicalTableName: string;
  displayName: string;
  kind: 'table' | 'view' | 'sheet' | 'file';
  columns: DiscoveredColumn[];
  primaryKey: { name: string | null; columnNames: string[] } | null;
  foreignKeys: DiscoveredForeignKey[];
  tableKey: string;
  selected: boolean;
}

export interface SchemaDiscoveryResponse {
  source: {
    sourceId: string;
    sourceType: 'postgresql' | 'mysql' | 'excel' | 'csv';
  };
  discoveredAt: string;
  fingerprint: string;
  tables: DiscoveredTable[];
  selection: {
    requestedTableKeys: string[];
    selectedTableKeys: string[];
    missingTableKeys: string[];
  };
  semanticDraft: SemanticModelDefinition;
  warnings: Array<{ code: string; message: string; tableKey?: string }>;
}
