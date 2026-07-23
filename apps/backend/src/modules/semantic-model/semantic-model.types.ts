import { SemanticModelVersionStatus } from '../../database/enums/semantic-model.enums';

export { SemanticModelVersionStatus };

export type SemanticFieldRole = 'dimension' | 'measure' | 'attribute';
export type SemanticJoinType = 'inner' | 'left' | 'right' | 'full';
export type SemanticRelationshipCardinality =
  | 'one_to_one'
  | 'one_to_many'
  | 'many_to_one'
  | 'many_to_many';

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

export interface SemanticModelValidationIssue {
  code: string;
  path: string;
  message: string;
}

export interface SemanticModelValidationResult {
  valid: boolean;
  issues: SemanticModelValidationIssue[];
}

export interface SemanticModelSnapshot extends SemanticModelDefinition {
  model: {
    id: string;
    modelCode: string;
    modelName: string;
    description: string | null;
    currentPublishedVersionId: string | null;
  };
  version: {
    id: string;
    versionNo: number;
    status: SemanticModelVersionStatus;
    sourceVersionId: string | null;
    definitionRevision: string;
    contentFingerprint: string | null;
    validationSnapshot: unknown[];
    createdBy: string;
    updatedBy: string;
    publishedBy: string | null;
    publishedAt: Date | null;
  };
}
