import {
  BadRequestException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { CommonStatus } from '../../database/enums/common.enums';
import { KeyringSecretKeyProvider } from '../security/secret-protection/secret-key.provider';
import { SecretProtectionService } from '../security/secret-protection/secret-protection.service';
import { validateSemanticModelDefinition } from '../semantic-model/semantic-model.validator';
import type { DiscoveredSchema } from './schema-discovery.types';
import { schemaTableKey } from './schema-discovery.mapper';
import { SchemaDiscoveryService } from './schema-discovery.service';

function discoveredSchema(): DiscoveredSchema {
  return {
    tables: [
      {
        schemaName: 'public',
        physicalTableName: 'customers',
        displayName: '客户',
        kind: 'table',
        columns: [
          {
            physicalColumnName: 'id',
            displayName: '客户编号',
            ordinalPosition: 1,
            nativeType: 'int8',
            normalizedType: 'integer',
            nullable: false,
            characterMaximumLength: null,
            numericPrecision: 64,
            numericScale: 0,
            isPrimaryKey: true,
          },
        ],
        primaryKey: { name: 'customers_pkey', columnNames: ['id'] },
        foreignKeys: [],
      },
      {
        schemaName: 'public',
        physicalTableName: 'orders',
        displayName: '订单',
        kind: 'table',
        columns: [
          {
            physicalColumnName: 'customer_id',
            displayName: '客户编号',
            ordinalPosition: 1,
            nativeType: 'int8',
            normalizedType: 'integer',
            nullable: false,
            characterMaximumLength: null,
            numericPrecision: 64,
            numericScale: 0,
            isPrimaryKey: false,
          },
          {
            physicalColumnName: 'amount',
            displayName: '金额',
            ordinalPosition: 2,
            nativeType: 'numeric',
            normalizedType: 'decimal',
            nullable: true,
            characterMaximumLength: null,
            numericPrecision: 18,
            numericScale: 2,
            isPrimaryKey: false,
          },
        ],
        primaryKey: null,
        foreignKeys: [
          {
            name: 'orders_customer_fk',
            columnNames: ['customer_id'],
            referencedSchemaName: 'public',
            referencedTableName: 'customers',
            referencedColumnNames: ['id'],
          },
        ],
      },
    ],
    warnings: [],
  };
}

function createHarness() {
  const source = {
    id: '1',
    sourceCode: 'pg_source',
    sourceName: 'PostgreSQL',
    sourceType: 'PostgreSQL',
    status: CommonStatus.ACTIVE,
    configJson: {},
  };
  const repository = {
    findOne: jest.fn(async ({ where }: { where: { id: string } }) =>
      where.id === source.id ? source : null,
    ),
  };
  const postgresAdapter = { discover: jest.fn(async () => discoveredSchema()) };
  const mysqlAdapter = { discover: jest.fn(async () => discoveredSchema()) };
  const fileAdapter = { discover: jest.fn(async () => discoveredSchema()) };
  const secretProtection = new SecretProtectionService(
    new KeyringSecretKeyProvider({ v1: Buffer.alloc(32, 9) }, 'v1'),
  );
  const service = new SchemaDiscoveryService(
    repository as never,
    secretProtection,
    postgresAdapter as never,
    mysqlAdapter as never,
    fileAdapter as never,
  );
  return {
    source,
    repository,
    postgresAdapter,
    mysqlAdapter,
    fileAdapter,
    secretProtection,
    service,
  };
}

describe('SchemaDiscoveryService', () => {
  it('keeps null-schema table keys distinct from valid PostgreSQL schema names', () => {
    expect(schemaTableKey(null, 'orders')).not.toBe(
      schemaTableKey('_default', 'orders'),
    );
  });

  it('decrypts only at the adapter boundary and never returns connection config or credentials', async () => {
    const harness = createHarness();
    harness.source.configJson =
      await harness.secretProtection.protectSensitiveValues(
        {
          host: 'db.internal',
          port: 5432,
          database: 'sales',
          username: 'reader',
          password: 'secret-password',
        },
        { scope: 'data-source:pg_source' },
      );

    const result = await harness.service.discover('1', {});

    expect(harness.postgresAdapter.discover).toHaveBeenCalledWith({
      host: 'db.internal',
      port: 5432,
      database: 'sales',
      user: 'reader',
      password: 'secret-password',
    });
    const serialized = JSON.stringify(result);
    for (const forbidden of [
      'secret-password',
      'db.internal',
      'reader',
      'configJson',
      'filePath',
    ]) {
      expect(serialized).not.toContain(forbidden);
    }
    expect(result).toEqual(
      expect.objectContaining({
        source: { sourceId: '1', sourceType: 'postgresql' },
        fingerprint: expect.stringMatching(/^sha256:[0-9a-f]{64}$/),
      }),
    );
  });

  it('creates an M1-04-compatible draft definition from selected tables and foreign keys', async () => {
    const harness = createHarness();
    harness.source.configJson =
      await harness.secretProtection.protectSensitiveValues(
        {
          host: 'db.internal',
          port: 5432,
          database: 'sales',
          username: 'reader',
          password: 'secret-password',
        },
        { scope: 'data-source:pg_source' },
      );

    const result = await harness.service.discover('1', {
      selectedTableKeys: [
        schemaTableKey('public', 'customers'),
        schemaTableKey('public', 'orders'),
      ],
    });

    expect(result.semanticDraft.tables).toHaveLength(2);
    expect(result.semanticDraft.fields).toHaveLength(3);
    expect(result.semanticDraft.relationships).toEqual([
      expect.objectContaining({
        leftTableCode: expect.any(String),
        rightTableCode: expect.any(String),
        cardinality: 'many_to_one',
        joinConditions: [expect.objectContaining({ operator: 'eq' })],
      }),
    ]);
    expect(validateSemanticModelDefinition(result.semanticDraft)).toEqual({
      valid: true,
      issues: [],
    });
  });

  it('reports missing selections and excludes unselected relationships', async () => {
    const harness = createHarness();
    harness.source.configJson =
      await harness.secretProtection.protectSensitiveValues(
        {
          host: 'db.internal',
          port: 5432,
          database: 'sales',
          username: 'reader',
          password: 'secret-password',
        },
        { scope: 'data-source:pg_source' },
      );
    const missingKey = schemaTableKey('public', 'missing');

    const result = await harness.service.discover('1', {
      selectedTableKeys: [schemaTableKey('public', 'orders'), missingKey],
    });

    expect(result.selection).toEqual({
      requestedTableKeys: [schemaTableKey('public', 'orders'), missingKey],
      selectedTableKeys: [schemaTableKey('public', 'orders')],
      missingTableKeys: [missingKey],
    });
    expect(result.semanticDraft.tables).toHaveLength(1);
    expect(result.semanticDraft.relationships).toEqual([]);
  });

  it('fails closed for legacy plaintext passwords before a driver is opened', async () => {
    const harness = createHarness();
    harness.source.configJson = {
      host: 'db.internal',
      port: 5432,
      database: 'sales',
      username: 'reader',
      password: 'legacy-password',
    };

    await expect(harness.service.discover('1', {})).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
    expect(harness.postgresAdapter.discover).not.toHaveBeenCalled();
  });

  it('redacts adapter failures and rejects inactive sources', async () => {
    const harness = createHarness();
    harness.source.configJson =
      await harness.secretProtection.protectSensitiveValues(
        {
          host: 'db.internal',
          port: 5432,
          database: 'sales',
          username: 'reader',
          password: 'secret-password',
        },
        { scope: 'data-source:pg_source' },
      );
    harness.postgresAdapter.discover.mockRejectedValueOnce(
      new Error('postgresql://reader:secret-password@db.internal/sales failed'),
    );

    let response: unknown;
    try {
      await harness.service.discover('1', {});
    } catch (error) {
      expect(error).toBeInstanceOf(ServiceUnavailableException);
      response = (error as ServiceUnavailableException).getResponse();
    }
    expect(JSON.stringify(response)).not.toContain('secret-password');

    harness.source.status = CommonStatus.INACTIVE;
    await expect(harness.service.discover('1', {})).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });
});
