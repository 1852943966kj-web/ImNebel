import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import type { DataSource } from 'typeorm';
import {
  SemanticModelEntity,
  SemanticModelFieldEntity,
  SemanticModelMetricEntity,
  SemanticModelRelationshipEntity,
  SemanticModelTableEntity,
  SemanticModelVersionEntity,
} from '../../database/entities';
import { PublishedSemanticModelReaderService } from './published-semantic-model-reader.service';
import { SemanticModelService } from './semantic-model.service';
import type { SemanticModelDefinition } from './semantic-model.types';
import { SemanticModelVersionStatus } from './semantic-model.types';

type Row = Record<string, any>;

function matches(row: Row, where: Row | undefined) {
  if (!where) return true;
  return Object.entries(where).every(([key, value]) => row[key] === value);
}

function fakeRepository(initial: Row[] = []) {
  let sequence =
    initial.reduce((max, item) => Math.max(max, Number(item.id) || 0), 0) + 1;
  const repository = {
    items: initial,
    create: jest.fn((value: Row) => ({ ...value })),
    exist: jest.fn(async ({ where }: { where: Row }) =>
      repository.items.some((item) => matches(item, where)),
    ),
    findOne: jest.fn(async ({ where, order }: { where?: Row; order?: Row }) => {
      const candidates = repository.items.filter((item) =>
        matches(item, where),
      );
      if (order?.versionNo === 'DESC')
        candidates.sort((a, b) => Number(b.versionNo) - Number(a.versionNo));
      return candidates[0] ?? null;
    }),
    find: jest.fn(
      async ({ where, order }: { where?: Row; order?: Row } = {}) => {
        const candidates = repository.items.filter((item) =>
          matches(item, where),
        );
        if (order?.sortNo === 'ASC') {
          candidates.sort(
            (a, b) =>
              Number(a.sortNo) - Number(b.sortNo) ||
              Number(a.id) - Number(b.id),
          );
        }
        if (order?.versionNo === 'DESC')
          candidates.sort((a, b) => Number(b.versionNo) - Number(a.versionNo));
        return candidates;
      },
    ),
    save: jest.fn(async (value: Row | Row[]) => {
      const saveOne = (item: Row) => {
        if (!item.id) item.id = String(sequence++);
        const index = repository.items.findIndex(
          (candidate) => candidate.id === item.id,
        );
        if (index >= 0) repository.items[index] = item;
        else repository.items.push(item);
        return item;
      };
      return Array.isArray(value) ? value.map(saveOne) : saveOne(value);
    }),
    delete: jest.fn(async (where: Row) => {
      const before = repository.items.length;
      repository.items.splice(
        0,
        repository.items.length,
        ...repository.items.filter((item) => !matches(item, where)),
      );
      return { affected: before - repository.items.length };
    }),
  };
  return repository;
}

function createHarness() {
  const repositories = new Map<unknown, ReturnType<typeof fakeRepository>>([
    [SemanticModelEntity, fakeRepository()],
    [SemanticModelVersionEntity, fakeRepository()],
    [SemanticModelTableEntity, fakeRepository()],
    [SemanticModelFieldEntity, fakeRepository()],
    [SemanticModelRelationshipEntity, fakeRepository()],
    [SemanticModelMetricEntity, fakeRepository()],
  ]);
  const manager = {
    query: jest.fn(async () => []),
    getRepository: jest.fn((entity: unknown) => {
      const repository = repositories.get(entity);
      if (!repository)
        throw new Error(
          `Unexpected repository ${(entity as { name?: string })?.name}`,
        );
      return repository;
    }),
  };
  const dataSource = {
    manager,
    getRepository: manager.getRepository,
    transaction: jest.fn(
      async (work: (active: typeof manager) => Promise<unknown>) => {
        const snapshots = [...repositories.values()].map((repository) => ({
          repository,
          items: repository.items.map((item) => ({ ...item })),
        }));
        try {
          return await work(manager);
        } catch (error) {
          for (const snapshot of snapshots) {
            snapshot.repository.items.splice(
              0,
              snapshot.repository.items.length,
              ...snapshot.items,
            );
          }
          throw error;
        }
      },
    ),
  } as unknown as DataSource;
  return {
    dataSource,
    manager,
    repositories,
    service: new SemanticModelService(dataSource),
    reader: new PublishedSemanticModelReaderService(dataSource),
  };
}

function definition(): SemanticModelDefinition {
  return {
    tables: [
      {
        tableCode: 'orders',
        tableName: '订单',
        sourceId: 'source-1',
        schemaName: 'public',
        physicalTableName: 'orders',
        tableAlias: 'o',
        description: null,
        sortNo: 1,
      },
      {
        tableCode: 'customers',
        tableName: '客户',
        sourceId: 'source-1',
        schemaName: 'public',
        physicalTableName: 'customers',
        tableAlias: 'c',
        description: null,
        sortNo: 2,
      },
    ],
    fields: [
      {
        tableCode: 'orders',
        fieldCode: 'customer_fk',
        fieldName: '客户编号',
        physicalFieldName: 'customer_id',
        dataType: 'bigint',
        semanticRole: 'dimension',
        isVisible: true,
        isNullable: false,
        isPrimaryKey: false,
        isRlsCandidate: true,
        sensitiveTag: null,
        defaultAggregation: null,
        displayFormat: null,
        description: null,
        sortNo: 1,
      },
      {
        tableCode: 'orders',
        fieldCode: 'amount',
        fieldName: '金额',
        physicalFieldName: 'amount',
        dataType: 'decimal',
        semanticRole: 'measure',
        isVisible: true,
        isNullable: false,
        isPrimaryKey: false,
        isRlsCandidate: false,
        sensitiveTag: null,
        defaultAggregation: 'sum',
        displayFormat: '#,##0.00',
        description: null,
        sortNo: 2,
      },
      {
        tableCode: 'customers',
        fieldCode: 'customer_id',
        fieldName: '客户编号',
        physicalFieldName: 'id',
        dataType: 'bigint',
        semanticRole: 'dimension',
        isVisible: true,
        isNullable: false,
        isPrimaryKey: true,
        isRlsCandidate: false,
        sensitiveTag: null,
        defaultAggregation: null,
        displayFormat: null,
        description: null,
        sortNo: 1,
      },
    ],
    relationships: [
      {
        relationshipCode: 'orders_customer',
        relationshipName: '订单客户',
        leftTableCode: 'orders',
        rightTableCode: 'customers',
        joinType: 'left',
        cardinality: 'many_to_one',
        joinConditions: [
          {
            leftFieldCode: 'customer_fk',
            rightFieldCode: 'customer_id',
            operator: 'eq',
          },
        ],
        description: null,
        sortNo: 1,
      },
    ],
    metrics: [
      {
        metricCode: 'revenue',
        metricName: '销售收入',
        expression: 'SUM(amount)',
        fieldDependencies: ['amount'],
        metricDependencies: [],
        displayFormat: '#,##0.00',
        description: null,
        isAuthoritative: true,
        sortNo: 1,
      },
    ],
  };
}

async function createDraft(harness: ReturnType<typeof createHarness>) {
  return harness.service.createModel(
    { modelCode: 'sales', modelName: '销售模型', description: null },
    'admin-1',
  );
}

describe('SemanticModelService', () => {
  it('persists a draft and publishes only after validation with a stable fingerprint', async () => {
    const harness = createHarness();
    const created = await createDraft(harness);

    const saved = await harness.service.replaceDraftDefinition(
      created.version.id,
      definition(),
      'admin-1',
    );
    expect(saved.version.status).toBe(SemanticModelVersionStatus.DRAFT);

    const published = await harness.service.publishVersion(
      created.version.id,
      'admin-1',
    );

    expect(published.version.status).toBe(SemanticModelVersionStatus.PUBLISHED);
    expect(published.version.contentFingerprint).toMatch(
      /^sha256:[0-9a-f]{64}$/,
    );
    expect(published.model.currentPublishedVersionId).toBe(created.version.id);
    expect(harness.manager.query).toHaveBeenCalledWith(
      'SELECT pg_advisory_xact_lock(hashtext($1))',
      [`semantic-model:${created.model.id}`],
    );
    await expect(
      harness.reader.getPublishedVersion(created.version.id),
    ).resolves.toEqual(
      expect.objectContaining({
        version: expect.objectContaining({ status: 'published' }),
      }),
    );
  });

  it('rejects publication when metric dependencies form a cycle', async () => {
    const harness = createHarness();
    const created = await createDraft(harness);
    const invalid = definition();
    invalid.metrics.push({
      metricCode: 'net_revenue',
      metricName: '净收入',
      expression: 'revenue',
      fieldDependencies: [],
      metricDependencies: ['revenue'],
      displayFormat: null,
      description: null,
      isAuthoritative: false,
      sortNo: 2,
    });
    invalid.metrics[0].metricDependencies = ['net_revenue'];
    await harness.service.replaceDraftDefinition(
      created.version.id,
      invalid,
      'admin-1',
    );

    await expect(
      harness.service.publishVersion(created.version.id, 'admin-1'),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(created.version.status).toBe(SemanticModelVersionStatus.DRAFT);
  });

  it('validates an unsaved draft without mutating its persisted definition', async () => {
    const harness = createHarness();
    const created = await createDraft(harness);
    const invalid = definition();
    invalid.relationships[0].joinConditions = [];

    const validation = await harness.service.validateDraftDefinition(
      created.version.id,
      invalid,
      '0',
    );

    expect(validation).toEqual(
      expect.objectContaining({
        versionId: created.version.id,
        definitionRevision: '0',
        valid: false,
        issues: expect.arrayContaining([
          expect.objectContaining({
            code: 'RELATIONSHIP_JOIN_CONDITION_REQUIRED',
          }),
        ]),
      }),
    );
    expect(
      harness.repositories.get(SemanticModelTableEntity)?.delete,
    ).not.toHaveBeenCalled();
  });

  it('rejects validation when the workbench revision is stale', async () => {
    const harness = createHarness();
    const created = await createDraft(harness);

    await expect(
      harness.service.validateDraftDefinition(
        created.version.id,
        definition(),
        '9',
      ),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('does not allow a published version to be edited in place', async () => {
    const harness = createHarness();
    const created = await createDraft(harness);
    await harness.service.replaceDraftDefinition(
      created.version.id,
      definition(),
      'admin-1',
    );
    await harness.service.publishVersion(created.version.id, 'admin-1');

    await expect(
      harness.service.replaceDraftDefinition(
        created.version.id,
        definition(),
        'admin-2',
      ),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(
      harness.repositories.get(SemanticModelTableEntity)?.delete,
    ).toHaveBeenCalledTimes(1);
  });

  it('rejects publication when the workbench revision is stale', async () => {
    const harness = createHarness();
    const created = await createDraft(harness);
    await harness.service.replaceDraftDefinition(
      created.version.id,
      definition(),
      'admin-1',
    );

    await expect(
      harness.service.publishVersion(created.version.id, 'admin-1', '0'),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(created.version.status).toBe(SemanticModelVersionStatus.DRAFT);
  });

  it('clones a published version into a new draft and retains source lineage', async () => {
    const harness = createHarness();
    const created = await createDraft(harness);
    await harness.service.replaceDraftDefinition(
      created.version.id,
      definition(),
      'admin-1',
    );
    await harness.service.publishVersion(created.version.id, 'admin-1');

    const cloned = await harness.service.createDraftVersion(
      created.model.id,
      {},
      'admin-2',
    );

    expect(cloned.version).toEqual(
      expect.objectContaining({
        versionNo: 2,
        status: SemanticModelVersionStatus.DRAFT,
        sourceVersionId: created.version.id,
      }),
    );
    expect(cloned.tables).toHaveLength(2);
    expect(cloned.fields).toHaveLength(3);
    expect(cloned.relationships).toHaveLength(1);
    expect(cloned.metrics).toHaveLength(1);
  });

  it('fails closed when the published reader is given a draft version', async () => {
    const harness = createHarness();
    const created = await createDraft(harness);

    await expect(
      harness.reader.getPublishedVersion(created.version.id),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});
