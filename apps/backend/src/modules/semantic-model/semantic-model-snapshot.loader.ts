import { InternalServerErrorException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import {
  SemanticModelEntity,
  SemanticModelFieldEntity,
  SemanticModelMetricEntity,
  SemanticModelRelationshipEntity,
  SemanticModelTableEntity,
  SemanticModelVersionEntity,
} from '../../database/entities';
import type { SemanticModelSnapshot } from './semantic-model.types';

export async function loadSemanticModelSnapshot(
  manager: Pick<EntityManager, 'getRepository'>,
  versionId: string,
): Promise<SemanticModelSnapshot | null> {
  const version = await manager
    .getRepository(SemanticModelVersionEntity)
    .findOne({
      where: { id: versionId },
    });
  if (!version) return null;
  const model = await manager.getRepository(SemanticModelEntity).findOne({
    where: { id: version.modelId },
  });
  if (!model) {
    throw new InternalServerErrorException(
      'SEMANTIC_MODEL_VERSION_OWNER_MISSING',
    );
  }
  const tables = await manager.getRepository(SemanticModelTableEntity).find({
    where: { versionId },
    order: { sortNo: 'ASC', id: 'ASC' },
  });
  const fields = await manager.getRepository(SemanticModelFieldEntity).find({
    where: { versionId },
    order: { sortNo: 'ASC', id: 'ASC' },
  });
  const relationships = await manager
    .getRepository(SemanticModelRelationshipEntity)
    .find({
      where: { versionId },
      order: { sortNo: 'ASC', id: 'ASC' },
    });
  const metrics = await manager.getRepository(SemanticModelMetricEntity).find({
    where: { versionId },
    order: { sortNo: 'ASC', id: 'ASC' },
  });
  const tableCodeById = new Map(
    tables.map((table) => [table.id, table.tableCode]),
  );
  const tableCode = (tableId: string) => {
    const code = tableCodeById.get(tableId);
    if (!code)
      throw new InternalServerErrorException(
        'SEMANTIC_MODEL_RELATIONSHIP_ENDPOINT_MISSING',
      );
    return code;
  };

  return {
    model: {
      id: model.id,
      modelCode: model.modelCode,
      modelName: model.modelName,
      description: model.description,
      currentPublishedVersionId: model.currentPublishedVersionId,
    },
    version: {
      id: version.id,
      versionNo: version.versionNo,
      status: version.status,
      sourceVersionId: version.sourceVersionId,
      definitionRevision: version.definitionRevision,
      contentFingerprint: version.contentFingerprint,
      validationSnapshot: version.validationSnapshot,
      createdBy: version.createdBy,
      updatedBy: version.updatedBy,
      publishedBy: version.publishedBy,
      publishedAt: version.publishedAt,
    },
    tables: tables.map((table) => ({
      tableCode: table.tableCode,
      tableName: table.tableName,
      sourceId: table.sourceId,
      schemaName: table.schemaName,
      physicalTableName: table.physicalTableName,
      tableAlias: table.tableAlias,
      description: table.description,
      sortNo: table.sortNo,
    })),
    fields: fields.map((field) => ({
      tableCode: tableCode(field.tableId),
      fieldCode: field.fieldCode,
      fieldName: field.fieldName,
      physicalFieldName: field.physicalFieldName,
      dataType: field.dataType,
      semanticRole: field.semanticRole,
      isVisible: field.isVisible,
      isNullable: field.isNullable,
      isPrimaryKey: field.isPrimaryKey,
      isRlsCandidate: field.isRlsCandidate,
      sensitiveTag: field.sensitiveTag,
      defaultAggregation: field.defaultAggregation,
      displayFormat: field.displayFormat,
      description: field.description,
      sortNo: field.sortNo,
    })),
    relationships: relationships.map((relationship) => ({
      relationshipCode: relationship.relationshipCode,
      relationshipName: relationship.relationshipName,
      leftTableCode: tableCode(relationship.leftTableId),
      rightTableCode: tableCode(relationship.rightTableId),
      joinType: relationship.joinType,
      cardinality: relationship.cardinality,
      joinConditions: relationship.joinConditions.map((condition) => ({
        ...condition,
      })),
      description: relationship.description,
      sortNo: relationship.sortNo,
    })),
    metrics: metrics.map((metric) => ({
      metricCode: metric.metricCode,
      metricName: metric.metricName,
      expression: metric.expression,
      fieldDependencies: [...metric.fieldDependencies],
      metricDependencies: [...metric.metricDependencies],
      displayFormat: metric.displayFormat,
      description: metric.description,
      isAuthoritative: metric.isAuthoritative,
      sortNo: metric.sortNo,
    })),
  };
}
