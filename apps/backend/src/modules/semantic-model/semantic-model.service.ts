import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import {
  SemanticModelEntity,
  SemanticModelFieldEntity,
  SemanticModelMetricEntity,
  SemanticModelRelationshipEntity,
  SemanticModelTableEntity,
  SemanticModelVersionEntity,
} from '../../database/entities';
import { CommonStatus } from '../../database/enums/common.enums';
import type {
  CreateSemanticModelDto,
  CreateSemanticModelVersionDto,
} from './dto/semantic-model.dto';
import { loadSemanticModelSnapshot } from './semantic-model-snapshot.loader';
import type {
  SemanticModelDefinition,
  SemanticModelSnapshot,
} from './semantic-model.types';
import { SemanticModelVersionStatus } from './semantic-model.types';
import {
  semanticModelContentFingerprint,
  validateSemanticModelDefinition,
} from './semantic-model.validator';

const DRAFT_PERSISTENCE_BLOCKING_ISSUES = new Set([
  'TABLE_CODE_DUPLICATE',
  'TABLE_ALIAS_DUPLICATE',
  'FIELD_CODE_DUPLICATE',
  'FIELD_PHYSICAL_NAME_DUPLICATE',
  'FIELD_TABLE_NOT_FOUND',
  'RELATIONSHIP_CODE_DUPLICATE',
  'RELATIONSHIP_LEFT_TABLE_NOT_FOUND',
  'RELATIONSHIP_RIGHT_TABLE_NOT_FOUND',
  'RELATIONSHIP_SELF_JOIN',
  'RELATIONSHIP_JOIN_TYPE_INVALID',
  'RELATIONSHIP_CARDINALITY_INVALID',
  'METRIC_CODE_DUPLICATE',
]);

@Injectable()
export class SemanticModelService {
  constructor(private readonly dataSource: DataSource) {}

  private increment(value: string) {
    return (BigInt(value) + 1n).toString();
  }

  private async lockModel(manager: EntityManager, modelId: string) {
    await manager.query('SELECT pg_advisory_xact_lock(hashtext($1))', [
      `semantic-model:${modelId}`,
    ]);
  }

  private async requireModel(manager: EntityManager, modelId: string) {
    const model = await manager.getRepository(SemanticModelEntity).findOne({
      where: { id: modelId },
    });
    if (!model) throw new NotFoundException('SEMANTIC_MODEL_NOT_FOUND');
    return model;
  }

  private async requireVersion(manager: EntityManager, versionId: string) {
    const version = await manager
      .getRepository(SemanticModelVersionEntity)
      .findOne({
        where: { id: versionId },
      });
    if (!version)
      throw new NotFoundException('SEMANTIC_MODEL_VERSION_NOT_FOUND');
    return version;
  }

  private assertDraft(version: SemanticModelVersionEntity) {
    if (version.status !== SemanticModelVersionStatus.DRAFT) {
      throw new ConflictException({
        code: 'SEMANTIC_MODEL_VERSION_IMMUTABLE',
        versionId: version.id,
      });
    }
  }

  private assertDraftCanBePersisted(definition: SemanticModelDefinition) {
    const validation = validateSemanticModelDefinition(definition);
    const issues = validation.issues.filter((issue) =>
      DRAFT_PERSISTENCE_BLOCKING_ISSUES.has(issue.code),
    );
    if (issues.length) {
      throw new BadRequestException({
        message: '语义模型草稿结构无效',
        data: {
          code: 'SEMANTIC_MODEL_DRAFT_STRUCTURE_INVALID',
          issues,
        },
      });
    }
    return validation;
  }

  private async persistDefinition(
    manager: EntityManager,
    versionId: string,
    definition: SemanticModelDefinition,
    replace: boolean,
  ) {
    const relationshipRepository = manager.getRepository(
      SemanticModelRelationshipEntity,
    );
    const metricRepository = manager.getRepository(SemanticModelMetricEntity);
    const fieldRepository = manager.getRepository(SemanticModelFieldEntity);
    const tableRepository = manager.getRepository(SemanticModelTableEntity);

    if (replace) {
      await relationshipRepository.delete({ versionId });
      await metricRepository.delete({ versionId });
      await fieldRepository.delete({ versionId });
      await tableRepository.delete({ versionId });
    }

    const tableEntities = definition.tables.map((table) =>
      tableRepository.create({
        versionId,
        tableCode: table.tableCode,
        tableName: table.tableName,
        sourceId: table.sourceId,
        schemaName: table.schemaName,
        physicalTableName: table.physicalTableName,
        tableAlias: table.tableAlias,
        description: table.description,
        sortNo: table.sortNo,
      }),
    );
    const savedTables = tableEntities.length
      ? await tableRepository.save(tableEntities)
      : [];
    const tableByCode = new Map(
      savedTables.map((table) => [table.tableCode, table]),
    );

    const fieldEntities = definition.fields.map((field) =>
      fieldRepository.create({
        versionId,
        tableId: tableByCode.get(field.tableCode)!.id,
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
      }),
    );
    if (fieldEntities.length) await fieldRepository.save(fieldEntities);

    const relationshipEntities = definition.relationships.map((relationship) =>
      relationshipRepository.create({
        versionId,
        relationshipCode: relationship.relationshipCode,
        relationshipName: relationship.relationshipName,
        leftTableId: tableByCode.get(relationship.leftTableCode)!.id,
        rightTableId: tableByCode.get(relationship.rightTableCode)!.id,
        joinType: relationship.joinType,
        cardinality: relationship.cardinality,
        joinConditions: relationship.joinConditions.map((condition) => ({
          ...condition,
        })),
        description: relationship.description,
        sortNo: relationship.sortNo,
      }),
    );
    if (relationshipEntities.length)
      await relationshipRepository.save(relationshipEntities);

    const metricEntities = definition.metrics.map((metric) =>
      metricRepository.create({
        versionId,
        metricCode: metric.metricCode,
        metricName: metric.metricName,
        expression: metric.expression,
        fieldDependencies: [...metric.fieldDependencies],
        metricDependencies: [...metric.metricDependencies],
        displayFormat: metric.displayFormat,
        description: metric.description,
        isAuthoritative: metric.isAuthoritative,
        sortNo: metric.sortNo,
      }),
    );
    if (metricEntities.length) await metricRepository.save(metricEntities);
  }

  async getModels() {
    return this.dataSource.getRepository(SemanticModelEntity).find({
      order: { updatedAt: 'DESC', id: 'DESC' },
    });
  }

  async getModel(modelId: string) {
    const model = await this.dataSource
      .getRepository(SemanticModelEntity)
      .findOne({
        where: { id: modelId },
      });
    if (!model) throw new NotFoundException('SEMANTIC_MODEL_NOT_FOUND');
    const versions = await this.dataSource
      .getRepository(SemanticModelVersionEntity)
      .find({
        where: { modelId },
        order: { versionNo: 'DESC' },
      });
    return { model, versions };
  }

  async getVersion(versionId: string) {
    const snapshot = await loadSemanticModelSnapshot(
      this.dataSource.manager,
      versionId,
    );
    if (!snapshot)
      throw new NotFoundException('SEMANTIC_MODEL_VERSION_NOT_FOUND');
    return snapshot;
  }

  async createModel(payload: CreateSemanticModelDto, userId: string) {
    return this.dataSource.transaction(async (manager) => {
      const modelRepository = manager.getRepository(SemanticModelEntity);
      if (
        await modelRepository.exist({ where: { modelCode: payload.modelCode } })
      ) {
        throw new ConflictException('SEMANTIC_MODEL_CODE_ALREADY_EXISTS');
      }
      const model = await modelRepository.save(
        modelRepository.create({
          modelCode: payload.modelCode,
          modelName: payload.modelName,
          description: payload.description ?? null,
          status: CommonStatus.ACTIVE,
          currentPublishedVersionId: null,
          createdBy: userId,
          updatedBy: userId,
        }),
      );
      const versionRepository = manager.getRepository(
        SemanticModelVersionEntity,
      );
      const version = await versionRepository.save(
        versionRepository.create({
          modelId: model.id,
          versionNo: 1,
          status: SemanticModelVersionStatus.DRAFT,
          sourceVersionId: null,
          definitionRevision: '0',
          contentFingerprint: null,
          validationSnapshot: [],
          createdBy: userId,
          updatedBy: userId,
          publishedBy: null,
          publishedAt: null,
        }),
      );
      const snapshot = await loadSemanticModelSnapshot(manager, version.id);
      if (!snapshot)
        throw new NotFoundException('SEMANTIC_MODEL_VERSION_NOT_FOUND');
      return snapshot;
    });
  }

  async createDraftVersion(
    modelId: string,
    payload: CreateSemanticModelVersionDto,
    userId: string,
  ) {
    return this.dataSource.transaction(async (manager) => {
      await this.lockModel(manager, modelId);
      const model = await this.requireModel(manager, modelId);
      const versionRepository = manager.getRepository(
        SemanticModelVersionEntity,
      );
      const latestVersion = await versionRepository.findOne({
        where: { modelId },
        order: { versionNo: 'DESC' },
      });
      const sourceVersionId =
        payload.sourceVersionId ?? model.currentPublishedVersionId;
      let source: SemanticModelSnapshot | null = null;
      if (sourceVersionId) {
        source = await loadSemanticModelSnapshot(manager, sourceVersionId);
        if (
          !source ||
          source.version.id !== sourceVersionId ||
          source.model.id !== modelId
        ) {
          throw new BadRequestException(
            'SEMANTIC_MODEL_SOURCE_VERSION_INVALID',
          );
        }
      }
      const version = await versionRepository.save(
        versionRepository.create({
          modelId,
          versionNo: (latestVersion?.versionNo ?? 0) + 1,
          status: SemanticModelVersionStatus.DRAFT,
          sourceVersionId: sourceVersionId ?? null,
          definitionRevision: '0',
          contentFingerprint: null,
          validationSnapshot: [],
          createdBy: userId,
          updatedBy: userId,
          publishedBy: null,
          publishedAt: null,
        }),
      );
      if (source) {
        const definition: SemanticModelDefinition = {
          tables: source.tables,
          fields: source.fields,
          relationships: source.relationships,
          metrics: source.metrics,
        };
        await this.persistDefinition(manager, version.id, definition, false);
        version.definitionRevision = '1';
        await versionRepository.save(version);
      }
      const snapshot = await loadSemanticModelSnapshot(manager, version.id);
      if (!snapshot)
        throw new NotFoundException('SEMANTIC_MODEL_VERSION_NOT_FOUND');
      return snapshot;
    });
  }

  async replaceDraftDefinition(
    versionId: string,
    definition: SemanticModelDefinition,
    userId: string,
    expectedRevision?: string,
  ) {
    const validation = this.assertDraftCanBePersisted(definition);
    return this.dataSource.transaction(async (manager) => {
      const initialVersion = await this.requireVersion(manager, versionId);
      await this.lockModel(manager, initialVersion.modelId);
      const version = await this.requireVersion(manager, versionId);
      this.assertDraft(version);
      if (
        expectedRevision !== undefined &&
        version.definitionRevision !== expectedRevision
      ) {
        throw new ConflictException({
          code: 'SEMANTIC_MODEL_REVISION_CONFLICT',
          currentRevision: version.definitionRevision,
        });
      }
      await this.persistDefinition(manager, version.id, definition, true);
      version.definitionRevision = this.increment(version.definitionRevision);
      version.updatedBy = userId;
      version.validationSnapshot = validation.issues;
      await manager.getRepository(SemanticModelVersionEntity).save(version);
      const snapshot = await loadSemanticModelSnapshot(manager, version.id);
      if (!snapshot)
        throw new NotFoundException('SEMANTIC_MODEL_VERSION_NOT_FOUND');
      return { ...snapshot, validation };
    });
  }

  async validateDraftDefinition(
    versionId: string,
    definition: SemanticModelDefinition,
    expectedRevision?: string,
  ) {
    const version = await this.requireVersion(
      this.dataSource.manager,
      versionId,
    );
    this.assertDraft(version);
    if (
      expectedRevision !== undefined &&
      version.definitionRevision !== expectedRevision
    ) {
      throw new ConflictException({
        code: 'SEMANTIC_MODEL_REVISION_CONFLICT',
        currentRevision: version.definitionRevision,
      });
    }
    return {
      versionId: version.id,
      definitionRevision: version.definitionRevision,
      ...validateSemanticModelDefinition(definition),
    };
  }

  async publishVersion(
    versionId: string,
    userId: string,
    expectedRevision?: string,
  ) {
    return this.dataSource.transaction(async (manager) => {
      const initialVersion = await this.requireVersion(manager, versionId);
      await this.lockModel(manager, initialVersion.modelId);
      const version = await this.requireVersion(manager, versionId);
      this.assertDraft(version);
      if (
        expectedRevision !== undefined &&
        version.definitionRevision !== expectedRevision
      ) {
        throw new ConflictException({
          code: 'SEMANTIC_MODEL_REVISION_CONFLICT',
          currentRevision: version.definitionRevision,
        });
      }
      const snapshot = await loadSemanticModelSnapshot(manager, version.id);
      if (!snapshot)
        throw new NotFoundException('SEMANTIC_MODEL_VERSION_NOT_FOUND');
      const definition: SemanticModelDefinition = {
        tables: snapshot.tables,
        fields: snapshot.fields,
        relationships: snapshot.relationships,
        metrics: snapshot.metrics,
      };
      const validation = validateSemanticModelDefinition(definition);
      if (!validation.valid) {
        throw new BadRequestException({
          message: '语义模型校验未通过',
          data: {
            code: 'SEMANTIC_MODEL_VALIDATION_FAILED',
            issues: validation.issues,
          },
        });
      }

      version.status = SemanticModelVersionStatus.PUBLISHED;
      version.contentFingerprint = semanticModelContentFingerprint(definition);
      version.validationSnapshot = [
        {
          code: 'VALIDATION_PASSED',
          tableCount: definition.tables.length,
          fieldCount: definition.fields.length,
          relationshipCount: definition.relationships.length,
          metricCount: definition.metrics.length,
        },
      ];
      version.updatedBy = userId;
      version.publishedBy = userId;
      version.publishedAt = new Date();
      await manager.getRepository(SemanticModelVersionEntity).save(version);

      const model = await this.requireModel(manager, version.modelId);
      model.currentPublishedVersionId = version.id;
      model.updatedBy = userId;
      await manager.getRepository(SemanticModelEntity).save(model);

      const published = await loadSemanticModelSnapshot(manager, version.id);
      if (!published)
        throw new NotFoundException('SEMANTIC_MODEL_VERSION_NOT_FOUND');
      return published;
    });
  }
}
