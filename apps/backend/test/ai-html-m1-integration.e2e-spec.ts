import 'reflect-metadata';

import { NotFoundException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { randomBytes } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { config as loadEnv } from 'dotenv';
import { DataSource } from 'typeorm';
import {
  CommonStatus,
  DashboardAccessRuleEntity,
  DataRuleEntity,
  DepartmentEntity,
  FieldRuleEntity,
  PermissionChangeLogEntity,
  PermissionEntity,
  RoleEntity,
  RolePermissionRelEntity,
  SemanticModelEntity,
  SemanticModelFieldEntity,
  SemanticModelMetricEntity,
  SemanticModelRelationshipEntity,
  SemanticModelTableEntity,
  SemanticModelVersionEntity,
  UserEntity,
  UserOwnerRelEntity,
  UserRoleRelEntity,
} from '../src/database';
import { DashboardSyncPublish2026071100010 } from '../src/database/migrations/202607110001-dashboard-sync-publish';
import { SemanticModelVersioning2026071500010 } from '../src/database/migrations/202607150001-semantic-model-versioning';
import { AiProviderSecurity2026071500020 } from '../src/database/migrations/202607150002-ai-provider-security';
import { JwtStrategy } from '../src/modules/auth/jwt.strategy';
import {
  assertFieldReferencesAllowed,
  buildFieldPermissionPolicy,
  type FieldPermissionUsage,
} from '../src/modules/permission/field-permission-policy';
import { PermissionResolverService } from '../src/modules/permission/permission-resolver.service';
import { PermissionService } from '../src/modules/permission/permission.service';
import { PublishedSemanticModelReaderService } from '../src/modules/semantic-model/published-semantic-model-reader.service';
import { SemanticModelService } from '../src/modules/semantic-model/semantic-model.service';
import type {
  SemanticModelDefinition,
  SemanticModelSnapshot,
} from '../src/modules/semantic-model/semantic-model.types';

loadEnv({ path: resolve(__dirname, '../../../.env'), quiet: true });
jest.setTimeout(120_000);

const databaseUrl =
  process.env.DATABASE_URL ??
  'postgresql://postgres:postgres@127.0.0.1:5432/sanqingqi_bi';
const schemaName = `ai_html_m1_${Date.now()}_${randomBytes(4).toString('hex')}`;
const datasetId = '9001';
const artifactRoot = resolve(__dirname, '../../../artifacts/ai-html-m1-07');

const permissionEntities = [
  UserEntity,
  DepartmentEntity,
  RoleEntity,
  UserRoleRelEntity,
  UserOwnerRelEntity,
  PermissionEntity,
  RolePermissionRelEntity,
  DashboardAccessRuleEntity,
  DataRuleEntity,
  FieldRuleEntity,
  PermissionChangeLogEntity,
];
const semanticEntities = [
  SemanticModelEntity,
  SemanticModelVersionEntity,
  SemanticModelTableEntity,
  SemanticModelFieldEntity,
  SemanticModelRelationshipEntity,
  SemanticModelMetricEntity,
];

type GateEvidence = {
  migration?: Record<string, unknown>;
  dualUserRls?: Record<string, unknown>;
  fieldPreflight?: Record<string, unknown>;
  roleRevocation?: Record<string, unknown>;
  semanticSnapshot?: Record<string, unknown>;
};

function quoteIdentifier(value: string) {
  if (!/^[a-z][a-z0-9_]+$/.test(value)) {
    throw new Error(`unsafe schema identifier: ${value}`);
  }
  return `"${value}"`;
}

function scopedOptions() {
  return {
    type: 'postgres' as const,
    url: databaseUrl,
    schema: schemaName,
    logging: false,
    extra: { options: `-c search_path=${schemaName}` },
  };
}

function safeConfigService(): ConfigService {
  return {
    get: (key: string) => {
      if (key === 'NODE_ENV') return 'test';
      if (key === 'JWT_SECRET') return 'ai-html-m1-integration-only-secret';
      return undefined;
    },
  } as ConfigService;
}

function semanticDefinition(): SemanticModelDefinition {
  return {
    tables: [
      {
        tableCode: 'sales',
        tableName: '销售事实',
        sourceId: '1',
        schemaName: 'analytics',
        physicalTableName: 'm1_sales_fact',
        tableAlias: 'sales',
        description: 'M1 集成门禁事实表',
        sortNo: 0,
      },
    ],
    fields: [
      {
        tableCode: 'sales',
        fieldCode: 'region_code',
        fieldName: '区域编码',
        physicalFieldName: 'region_code',
        dataType: 'string',
        semanticRole: 'dimension',
        isVisible: true,
        isNullable: false,
        isPrimaryKey: false,
        isRlsCandidate: true,
        sensitiveTag: null,
        defaultAggregation: null,
        displayFormat: null,
        description: null,
        sortNo: 0,
      },
      {
        tableCode: 'sales',
        fieldCode: 'revenue',
        fieldName: '销售收入',
        physicalFieldName: 'revenue',
        dataType: 'integer',
        semanticRole: 'measure',
        isVisible: true,
        isNullable: false,
        isPrimaryKey: false,
        isRlsCandidate: false,
        sensitiveTag: null,
        defaultAggregation: 'sum',
        displayFormat: '#,##0',
        description: null,
        sortNo: 1,
      },
    ],
    relationships: [],
    metrics: [
      {
        metricCode: 'total_revenue',
        metricName: '销售收入',
        expression: 'SUM(revenue)',
        fieldDependencies: ['revenue'],
        metricDependencies: [],
        displayFormat: '#,##0',
        description: '销售收入权威口径',
        isAuthoritative: true,
        sortNo: 0,
      },
    ],
  };
}

function normalizePublishedSnapshot(snapshot: SemanticModelSnapshot) {
  return {
    model: {
      modelCode: snapshot.model.modelCode,
      modelName: snapshot.model.modelName,
      description: snapshot.model.description,
    },
    version: {
      versionNo: snapshot.version.versionNo,
      status: snapshot.version.status,
      definitionRevision: snapshot.version.definitionRevision,
      contentFingerprint: snapshot.version.contentFingerprint,
      validationSnapshot: snapshot.version.validationSnapshot,
    },
    tables: snapshot.tables,
    fields: snapshot.fields,
    relationships: snapshot.relationships,
    metrics: snapshot.metrics,
  };
}

describe('AI HTML M1 real PostgreSQL integration gate', () => {
  let adminDataSource: DataSource;
  let migrationDataSource: DataSource;
  let bootstrapDataSource: DataSource;
  let dataSource: DataSource;
  let resolver: PermissionResolverService;
  let permissionService: PermissionService;
  let jwtStrategy: JwtStrategy;
  let semanticService: SemanticModelService;
  let publishedReader: PublishedSemanticModelReaderService;
  let northRole: RoleEntity;
  let southRole: RoleEntity;
  let alice: UserEntity;
  let bob: UserEntity;
  let charlie: UserEntity;
  const evidence: GateEvidence = {};

  beforeAll(async () => {
    adminDataSource = new DataSource({
      type: 'postgres',
      url: databaseUrl,
      entities: [],
      synchronize: false,
      logging: false,
    });
    await adminDataSource.initialize();
    await adminDataSource.query(`CREATE SCHEMA ${quoteIdentifier(schemaName)}`);

    migrationDataSource = new DataSource({
      ...scopedOptions(),
      entities: [],
      migrations: [
        DashboardSyncPublish2026071100010,
        SemanticModelVersioning2026071500010,
        AiProviderSecurity2026071500020,
      ],
      migrationsTableName: 'm1_gate_migrations',
      synchronize: false,
    });
    await migrationDataSource.initialize();
    const [{ currentSchema }] = await migrationDataSource.query(
      'SELECT current_schema() AS "currentSchema"',
    );
    expect(currentSchema).toBe(schemaName);

    const firstRun = await migrationDataSource.runMigrations({
      transaction: 'all',
    });
    expect(firstRun.map((migration) => migration.name)).toEqual([
      'DashboardSyncPublish2026071100010',
      'SemanticModelVersioning2026071500010',
      'AiProviderSecurity2026071500020',
    ]);
    const [{ providerBeforeRevert }] = await migrationDataSource.query(
      'SELECT to_regclass(\'ai_provider\')::text AS "providerBeforeRevert"',
    );
    expect(providerBeforeRevert).toBe('ai_provider');

    await migrationDataSource.undoLastMigration({ transaction: 'all' });
    const [{ providerAfterRevert, semanticAfterRevert }] =
      await migrationDataSource.query(
        `SELECT
           to_regclass('ai_provider')::text AS "providerAfterRevert",
           to_regclass('semantic_model')::text AS "semanticAfterRevert"`,
      );
    expect(providerAfterRevert).toBeNull();
    expect(semanticAfterRevert).toBe('semantic_model');
    const secondRun = await migrationDataSource.runMigrations({
      transaction: 'all',
    });
    expect(secondRun.map((migration) => migration.name)).toEqual([
      'AiProviderSecurity2026071500020',
    ]);
    const [{ providerAfterReapply }] = await migrationDataSource.query(
      'SELECT to_regclass(\'ai_provider\')::text AS "providerAfterReapply"',
    );
    expect(providerAfterReapply).toBe('ai_provider');
    expect(await migrationDataSource.showMigrations()).toBe(false);
    evidence.migration = {
      firstRun: firstRun.map((migration) => migration.name),
      reverted: 'AiProviderSecurity2026071500020',
      secondRun: secondRun.map((migration) => migration.name),
      isolatedSchema: true,
    };
    await migrationDataSource.destroy();

    bootstrapDataSource = new DataSource({
      ...scopedOptions(),
      entities: permissionEntities,
      synchronize: true,
    });
    await bootstrapDataSource.initialize();
    await bootstrapDataSource.destroy();

    dataSource = new DataSource({
      ...scopedOptions(),
      entities: [...permissionEntities, ...semanticEntities],
      synchronize: false,
    });
    await dataSource.initialize();
    await dataSource.query(`
      CREATE TABLE m1_sales_fact (
        id BIGSERIAL PRIMARY KEY,
        region_code VARCHAR(32) NOT NULL,
        revenue INTEGER NOT NULL,
        cost INTEGER NOT NULL
      )
    `);
    await dataSource.query(
      `INSERT INTO m1_sales_fact (region_code, revenue, cost)
       VALUES ('NORTH', 120, 70), ('NORTH', 80, 50), ('SOUTH', 210, 140)`,
    );

    const roleRepository = dataSource.getRepository(RoleEntity);
    northRole = await roleRepository.save(
      roleRepository.create({
        roleCode: 'm1_north_analyst',
        roleName: 'M1 北区分析师',
        roleType: 'business',
        description: null,
        status: CommonStatus.ACTIVE,
      }),
    );
    southRole = await roleRepository.save(
      roleRepository.create({
        roleCode: 'm1_south_analyst',
        roleName: 'M1 南区分析师',
        roleType: 'business',
        description: null,
        status: CommonStatus.ACTIVE,
      }),
    );

    const userRepository = dataSource.getRepository(UserEntity);
    const createUser = (userCode: string, username: string) =>
      userRepository.create({
        userCode,
        username,
        mobile: null,
        email: null,
        passwordHash: null,
        initialPassword: null,
        deptId: null,
        adminLevel: 'user',
        status: CommonStatus.ACTIVE,
        lastLoginAt: null,
      });
    [alice, bob, charlie] = await userRepository.save([
      createUser('m1_alice', 'Alice'),
      createUser('m1_bob', 'Bob'),
      createUser('m1_charlie', 'Charlie'),
    ]);

    const userRoleRepository = dataSource.getRepository(UserRoleRelEntity);
    await userRoleRepository.save([
      userRoleRepository.create({ userId: alice.id, roleId: northRole.id }),
      userRoleRepository.create({ userId: bob.id, roleId: southRole.id }),
    ]);

    const permissionRepository = dataSource.getRepository(PermissionEntity);
    const datasetView = await permissionRepository.save(
      permissionRepository.create({
        permissionCode: 'dataset:view',
        permissionName: '查看数据集',
        moduleCode: 'dataset',
        permissionType: 'function',
        parentId: null,
        status: CommonStatus.ACTIVE,
      }),
    );
    const rolePermissionRepository = dataSource.getRepository(
      RolePermissionRelEntity,
    );
    await rolePermissionRepository.save([
      rolePermissionRepository.create({
        roleId: northRole.id,
        permissionId: datasetView.id,
      }),
      rolePermissionRepository.create({
        roleId: southRole.id,
        permissionId: datasetView.id,
      }),
    ]);

    const dataRuleRepository = dataSource.getRepository(DataRuleEntity);
    const createRegionRule = (role: RoleEntity, region: string) =>
      dataRuleRepository.create({
        datasetId,
        subjectType: 'role',
        subjectId: role.id,
        fieldCode: 'region_code',
        operator: 'eq',
        ruleValue: {
          name: `${region} 区域规则`,
          valueSource: 'fixed',
          value: region,
          scope: { type: 'dataset', datasetId },
        },
        priority: 100,
        status: CommonStatus.ACTIVE,
      });
    await dataRuleRepository.save([
      createRegionRule(northRole, 'NORTH'),
      createRegionRule(southRole, 'SOUTH'),
    ]);

    const fieldRuleRepository = dataSource.getRepository(FieldRuleEntity);
    await fieldRuleRepository.save(
      fieldRuleRepository.create({
        datasetId,
        fieldCode: 'cost',
        subjectType: 'role',
        subjectId: northRole.id,
        accessType: 'hidden',
        maskPattern: null,
        status: CommonStatus.ACTIVE,
      }),
    );

    resolver = new PermissionResolverService(
      dataRuleRepository,
      userRepository,
      dataSource.getRepository(DepartmentEntity),
      userRoleRepository,
      roleRepository,
      dataSource.getRepository(UserOwnerRelEntity),
    );
    permissionService = new PermissionService(
      permissionRepository,
      rolePermissionRepository,
      dataSource.getRepository(DashboardAccessRuleEntity),
      dataRuleRepository,
      fieldRuleRepository,
      userRepository,
      userRoleRepository,
      dataSource.getRepository(UserOwnerRelEntity),
      dataSource.getRepository(PermissionChangeLogEntity),
      resolver,
      dataSource,
      undefined,
      roleRepository,
      dataSource.getRepository(DepartmentEntity),
    );
    jwtStrategy = new JwtStrategy(
      userRepository,
      safeConfigService(),
      userRoleRepository,
      roleRepository,
      rolePermissionRepository,
      permissionRepository,
    );
    semanticService = new SemanticModelService(dataSource);
    publishedReader = new PublishedSemanticModelReaderService(dataSource);
  });

  afterAll(async () => {
    for (const candidate of [
      dataSource,
      bootstrapDataSource,
      migrationDataSource,
    ]) {
      if (candidate?.isInitialized) await candidate.destroy();
    }
    if (adminDataSource?.isInitialized) {
      await adminDataSource.query(
        `DROP SCHEMA IF EXISTS ${quoteIdentifier(schemaName)} CASCADE`,
      );
      const remainingSchemas = await adminDataSource.query(
        'SELECT schema_name FROM information_schema.schemata WHERE schema_name = $1',
        [schemaName],
      );
      expect(remainingSchemas).toEqual([]);
      evidence.migration = {
        ...evidence.migration,
        schemaCleaned: true,
      };
      await mkdir(artifactRoot, { recursive: true });
      await writeFile(
        resolve(artifactRoot, 'integration-summary.json'),
        `${JSON.stringify(
          {
            gate: 'AI HTML M1-07',
            database: 'real-postgresql-isolated-schema',
            ...evidence,
          },
          null,
          2,
        )}\n`,
        'utf8',
      );
      await adminDataSource.destroy();
    }
  });

  async function queryRowsFor(userId: string) {
    const permission = await resolver.resolveRowPermission({
      userId,
      datasetId,
      tableAlias: 't0',
      availableFields: ['region_code', 'revenue', 'cost'],
      accessContext: 'aiHtml',
    });
    const rows = await dataSource.query(
      `SELECT region_code, revenue FROM m1_sales_fact t0
       WHERE ${permission.whereSql || 'TRUE'} ORDER BY id`,
      permission.params,
    );
    return { permission, rows };
  }

  it('runs migrations, reverts the provider migration, and reapplies it inside the isolated schema', () => {
    expect(evidence.migration).toEqual({
      firstRun: [
        'DashboardSyncPublish2026071100010',
        'SemanticModelVersioning2026071500010',
        'AiProviderSecurity2026071500020',
      ],
      reverted: 'AiProviderSecurity2026071500020',
      secondRun: ['AiProviderSecurity2026071500020'],
      isolatedSchema: true,
    });
  });

  it('returns different real PostgreSQL rows for two users and denies an unmatched AI user', async () => {
    const aliceResult = await queryRowsFor(alice.id);
    const bobResult = await queryRowsFor(bob.id);
    const charlieResult = await queryRowsFor(charlie.id);

    expect(aliceResult.permission.denied).toBe(false);
    expect(aliceResult.rows.map((row) => row.region_code)).toEqual([
      'NORTH',
      'NORTH',
    ]);
    expect(bobResult.permission.denied).toBe(false);
    expect(bobResult.rows.map((row) => row.region_code)).toEqual(['SOUTH']);
    expect(charlieResult.permission).toMatchObject({
      denied: true,
      whereSql: '1 = 0',
    });
    expect(charlieResult.rows).toEqual([]);

    const aliceFields = await permissionService.resolveFieldPermissions({
      datasetId,
      userId: alice.id,
    });
    const bobFields = await permissionService.resolveFieldPermissions({
      datasetId,
      userId: bob.id,
    });
    expect(aliceFields.hiddenFields).toEqual(['cost']);
    expect(bobFields.hiddenFields).toEqual([]);

    const policy = buildFieldPermissionPolicy(aliceFields.hiddenFields, [
      {
        physicalFieldName: 'region_code',
        businessFieldCode: 'region_code',
        businessFieldName: '区域编码',
        sourceTableName: 'm1_sales_fact',
        status: 'active',
      },
      {
        physicalFieldName: 'revenue',
        businessFieldCode: 'revenue',
        businessFieldName: '销售收入',
        sourceTableName: 'm1_sales_fact',
        status: 'active',
      },
      {
        physicalFieldName: 'cost',
        businessFieldCode: 'cost',
        businessFieldName: '成本',
        sourceTableName: 'm1_sales_fact',
        status: 'active',
      },
    ]);
    const usages: FieldPermissionUsage[] = [
      'select',
      'aggregate',
      'filter',
      'sort',
      'derived',
      'join',
    ];
    for (const usage of usages) {
      expect(() =>
        assertFieldReferencesAllowed(policy, [{ field: '成本', usage }]),
      ).toThrow('字段权限拒绝');
    }

    const aliceAuth = await jwtStrategy.validate({
      sub: alice.id,
      username: alice.userCode,
      adminLevel: alice.adminLevel,
    });
    const bobAuth = await jwtStrategy.validate({
      sub: bob.id,
      username: bob.userCode,
      adminLevel: bob.adminLevel,
    });
    expect(aliceAuth.permissionCodes).toEqual(['dataset:view']);
    expect(bobAuth.permissionCodes).toEqual(['dataset:view']);

    evidence.dualUserRls = {
      aliceRegions: aliceResult.rows.map((row) => row.region_code),
      bobRegions: bobResult.rows.map((row) => row.region_code),
      unmatchedAiUserRows: charlieResult.rows.length,
    };
    evidence.fieldPreflight = {
      hiddenFields: aliceFields.hiddenFields,
      blockedUsages: usages,
      checkedBeforeQuery: true,
    };
  });

  it('revokes role-based function and row access without deleting the user-role relation', async () => {
    northRole.status = CommonStatus.INACTIVE;
    await dataSource.getRepository(RoleEntity).save(northRole);

    const aliceResult = await queryRowsFor(alice.id);
    expect(aliceResult.permission).toMatchObject({
      denied: true,
      whereSql: '1 = 0',
    });
    expect(aliceResult.rows).toEqual([]);
    expect(
      await dataSource.getRepository(UserRoleRelEntity).count({
        where: { userId: alice.id, roleId: northRole.id },
      }),
    ).toBe(1);

    const auth = await jwtStrategy.validate({
      sub: alice.id,
      username: alice.userCode,
      adminLevel: alice.adminLevel,
    });
    expect(auth.permissionCodes).toEqual([]);
    const fields = await permissionService.resolveFieldPermissions({
      datasetId,
      userId: alice.id,
    });
    expect(fields.matchedRules).toEqual([]);

    evidence.roleRevocation = {
      userRoleRelationRetained: true,
      functionPermissionCodes: auth.permissionCodes,
      rowCount: aliceResult.rows.length,
      activeFieldSubjects: fields.matchedRules.length,
    };
  });

  it('exposes only immutable published semantic snapshots to the AI boundary', async () => {
    const created = await semanticService.createModel(
      {
        modelCode: 'm1_sales_model',
        modelName: 'M1 销售模型',
        description: 'M1 发布快照门禁',
      },
      alice.id,
    );
    await expect(
      publishedReader.getPublishedVersion(created.version.id),
    ).rejects.toBeInstanceOf(NotFoundException);

    const saved = await semanticService.replaceDraftDefinition(
      created.version.id,
      semanticDefinition(),
      alice.id,
      '0',
    );
    const published = await semanticService.publishVersion(
      created.version.id,
      alice.id,
      saved.version.definitionRevision,
    );
    const aiSnapshot = await publishedReader.getCurrentPublishedVersion(
      published.model.id,
    );
    expect(aiSnapshot.version.status).toBe('published');
    expect(aiSnapshot.version.contentFingerprint).toMatch(
      /^sha256:[0-9a-f]{64}$/,
    );

    const clone = await semanticService.createDraftVersion(
      published.model.id,
      { sourceVersionId: published.version.id },
      alice.id,
    );
    const changedDefinition: SemanticModelDefinition = {
      tables: clone.tables,
      fields: clone.fields.map((field) =>
        field.fieldCode === 'revenue'
          ? { ...field, fieldName: '草稿销售收入' }
          : field,
      ),
      relationships: clone.relationships,
      metrics: clone.metrics,
    };
    await semanticService.replaceDraftDefinition(
      clone.version.id,
      changedDefinition,
      alice.id,
      clone.version.definitionRevision,
    );
    await expect(
      publishedReader.getPublishedVersion(clone.version.id),
    ).rejects.toBeInstanceOf(NotFoundException);
    const publishedAgain = await publishedReader.getPublishedVersion(
      published.version.id,
    );
    expect(
      publishedAgain.fields.find((field) => field.fieldCode === 'revenue')
        ?.fieldName,
    ).toBe('销售收入');

    let immutableErrorCode = '';
    try {
      await dataSource.query(
        `UPDATE semantic_model_metric SET metric_name = '被篡改'
         WHERE version_id = $1`,
        [published.version.id],
      );
    } catch (error) {
      const candidate = error as {
        code?: string;
        driverError?: { code?: string };
      };
      immutableErrorCode = candidate.driverError?.code ?? candidate.code ?? '';
    }
    expect(immutableErrorCode).toBe('55000');

    const normalized = normalizePublishedSnapshot(aiSnapshot);
    const serialized = JSON.stringify(normalized).toLowerCase();
    for (const forbidden of [
      'password',
      'authorization',
      'bearer',
      'token',
      'database_url',
      'connection_string',
      'raw_sql',
      'sample_rows',
    ]) {
      expect(serialized).not.toContain(forbidden);
    }
    evidence.semanticSnapshot = {
      status: normalized.version.status,
      versionNo: normalized.version.versionNo,
      contentFingerprint: normalized.version.contentFingerprint,
      draftReadDenied: true,
      immutableErrorCode,
      forbiddenMetadataKeys: 0,
    };

    await mkdir(artifactRoot, { recursive: true });
    await writeFile(
      resolve(artifactRoot, 'published-semantic-snapshot.json'),
      `${JSON.stringify(normalized, null, 2)}\n`,
      'utf8',
    );
  });
});
