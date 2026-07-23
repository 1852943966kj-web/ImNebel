import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import type {
  SemanticFieldRole,
  SemanticJoinCondition,
  SemanticJoinType,
  SemanticModelDefinition,
  SemanticModelFieldDefinition,
  SemanticModelMetricDefinition,
  SemanticModelRelationshipDefinition,
  SemanticModelTableDefinition,
  SemanticRelationshipCardinality,
} from '../semantic-model.types';

const CODE_PATTERN = /^[A-Za-z][A-Za-z0-9_]*$/;

export class CreateSemanticModelDto {
  @IsString()
  @Matches(CODE_PATTERN)
  @MaxLength(64)
  modelCode!: string;

  @IsString()
  @MaxLength(128)
  modelName!: string;

  @IsOptional()
  @IsString()
  @MaxLength(512)
  description?: string | null;
}

export class CreateSemanticModelVersionDto {
  @IsOptional()
  @IsString()
  sourceVersionId?: string;
}

export class SemanticModelTableDto implements SemanticModelTableDefinition {
  @IsString()
  @Matches(CODE_PATTERN)
  @MaxLength(64)
  tableCode!: string;

  @IsString()
  @MaxLength(128)
  tableName!: string;

  @IsString()
  @Matches(/^\d+$/)
  sourceId!: string;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  schemaName!: string | null;

  @IsString()
  @MaxLength(128)
  physicalTableName!: string;

  @IsString()
  @Matches(CODE_PATTERN)
  @MaxLength(64)
  tableAlias!: string;

  @IsOptional()
  @IsString()
  @MaxLength(512)
  description!: string | null;

  @IsInt()
  @Min(0)
  sortNo!: number;
}

export class SemanticModelFieldDto implements SemanticModelFieldDefinition {
  @IsString()
  @Matches(CODE_PATTERN)
  @MaxLength(64)
  tableCode!: string;

  @IsString()
  @Matches(CODE_PATTERN)
  @MaxLength(128)
  fieldCode!: string;

  @IsString()
  @MaxLength(128)
  fieldName!: string;

  @IsString()
  @MaxLength(128)
  physicalFieldName!: string;

  @IsString()
  @MaxLength(64)
  dataType!: string;

  @IsIn(['dimension', 'measure', 'attribute'])
  semanticRole!: SemanticFieldRole;

  @IsBoolean()
  isVisible!: boolean;

  @IsBoolean()
  isNullable!: boolean;

  @IsBoolean()
  isPrimaryKey!: boolean;

  @IsBoolean()
  isRlsCandidate!: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  sensitiveTag!: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  defaultAggregation!: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  displayFormat!: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(512)
  description!: string | null;

  @IsInt()
  @Min(0)
  sortNo!: number;
}

export class SemanticJoinConditionDto implements SemanticJoinCondition {
  @IsString()
  @Matches(CODE_PATTERN)
  @MaxLength(128)
  leftFieldCode!: string;

  @IsString()
  @Matches(CODE_PATTERN)
  @MaxLength(128)
  rightFieldCode!: string;

  @IsIn(['eq'])
  operator!: 'eq';
}

export class SemanticModelRelationshipDto implements SemanticModelRelationshipDefinition {
  @IsString()
  @Matches(CODE_PATTERN)
  @MaxLength(64)
  relationshipCode!: string;

  @IsString()
  @MaxLength(128)
  relationshipName!: string;

  @IsString()
  @Matches(CODE_PATTERN)
  @MaxLength(64)
  leftTableCode!: string;

  @IsString()
  @Matches(CODE_PATTERN)
  @MaxLength(64)
  rightTableCode!: string;

  @IsIn(['inner', 'left', 'right', 'full'])
  joinType!: SemanticJoinType;

  @IsIn(['one_to_one', 'one_to_many', 'many_to_one', 'many_to_many'])
  cardinality!: SemanticRelationshipCardinality;

  @IsArray()
  @ArrayMaxSize(16)
  @ValidateNested({ each: true })
  @Type(() => SemanticJoinConditionDto)
  joinConditions!: SemanticJoinConditionDto[];

  @IsOptional()
  @IsString()
  @MaxLength(512)
  description!: string | null;

  @IsInt()
  @Min(0)
  sortNo!: number;
}

export class SemanticModelMetricDto implements SemanticModelMetricDefinition {
  @IsString()
  @Matches(CODE_PATTERN)
  @MaxLength(128)
  metricCode!: string;

  @IsString()
  @MaxLength(128)
  metricName!: string;

  @IsString()
  @MaxLength(4096)
  expression!: string;

  @IsArray()
  @ArrayMaxSize(256)
  @ArrayUnique()
  @IsString({ each: true })
  fieldDependencies!: string[];

  @IsArray()
  @ArrayMaxSize(256)
  @ArrayUnique()
  @IsString({ each: true })
  metricDependencies!: string[];

  @IsOptional()
  @IsString()
  @MaxLength(64)
  displayFormat!: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(512)
  description!: string | null;

  @IsBoolean()
  isAuthoritative!: boolean;

  @IsInt()
  @Min(0)
  sortNo!: number;
}

export class ReplaceSemanticModelDefinitionDto implements SemanticModelDefinition {
  @IsOptional()
  @IsString()
  expectedRevision?: string;

  @IsArray()
  @ArrayMaxSize(256)
  @ValidateNested({ each: true })
  @Type(() => SemanticModelTableDto)
  tables!: SemanticModelTableDto[];

  @IsArray()
  @ArrayMaxSize(10000)
  @ValidateNested({ each: true })
  @Type(() => SemanticModelFieldDto)
  fields!: SemanticModelFieldDto[];

  @IsArray()
  @ArrayMaxSize(1024)
  @ValidateNested({ each: true })
  @Type(() => SemanticModelRelationshipDto)
  relationships!: SemanticModelRelationshipDto[];

  @IsArray()
  @ArrayMaxSize(2048)
  @ValidateNested({ each: true })
  @Type(() => SemanticModelMetricDto)
  metrics!: SemanticModelMetricDto[];
}
