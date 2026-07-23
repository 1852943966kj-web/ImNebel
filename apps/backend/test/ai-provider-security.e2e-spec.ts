import 'reflect-metadata';

import { ConflictException } from '@nestjs/common';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { config as loadEnv } from 'dotenv';
import { DataSource } from 'typeorm';
import {
  AiProviderEntity,
  AiProviderHealthLogEntity,
  AiProviderSecretVersionEntity,
  AiProviderUsageLogEntity,
} from '../src/database/entities';
import {
  AiProviderHealthStatus,
  AiProviderRequestStatus,
  AiProviderSecretStatus,
  AiProviderStatus,
} from '../src/database/enums/ai-provider.enums';
import { AiProviderSecurity2026071500020 } from '../src/database/migrations/202607150002-ai-provider-security';
import { AiProviderService } from '../src/modules/ai-provider/ai-provider.service';
import { KeyringSecretKeyProvider } from '../src/modules/security/secret-protection/secret-key.provider';
import { SecretProtectionService } from '../src/modules/security/secret-protection/secret-protection.service';
import { isSecretEnvelope } from '../src/modules/security/secret-protection/secret-protection.types';

loadEnv({ path: resolve(__dirname, '../../../.env'), quiet: true });
jest.setTimeout(120_000);

const databaseUrl =
  process.env.DATABASE_URL ??
  'postgresql://postgres:postgres@127.0.0.1:5432/sanqingqi_bi';
const schemaName = `ai_provider_m2_${Date.now()}_${randomBytes(4).toString('hex')}`;
const artifactRoot = resolve(__dirname, '../../../artifacts/ai-html-m2-01');

type ProviderEvidence = {
  schemaName: string;
  migration: string[];
  encryptedSecret: boolean;
  lifecycle: string[];
  rejectedConstraints: Record<string, string>;
  cleanup?: { migrationReverted: boolean; schemaDropped: boolean };
};

function quoteIdentifier(value: string): string {
  if (!/^[a-z][a-z0-9_]+$/.test(value)) {
    throw new Error(`unsafe schema identifier: ${value}`);
  }
  return `"${value}"`;
}

function scopedOptions() {
  return {
    type: 'postgres' as const,
    url: databaseUrl,
    extra: {
      options: `-c search_path=${schemaName},pg_catalog`,
    },
    logging: false,
  };
}

async function expectPostgresCode(
  operation: Promise<unknown>,
  expected: string[],
): Promise<string> {
  try {
    await operation;
  } catch (error) {
    const code = (error as { code?: unknown }).code;
    expect(expected).toContain(code);
    return String(code);
  }
  throw new Error(`expected PostgreSQL error ${expected.join(' or ')}`);
}

describe('AI Provider M2-01 real PostgreSQL gate', () => {
  let adminDataSource: DataSource;
  let dataSource: DataSource;
  let service: AiProviderService;
  const evidence: ProviderEvidence = {
    schemaName,
    migration: [],
    encryptedSecret: false,
    lifecycle: [],
    rejectedConstraints: {},
  };

  beforeAll(async () => {
    adminDataSource = new DataSource({
      type: 'postgres',
      url: databaseUrl,
      synchronize: false,
      logging: false,
    });
    await adminDataSource.initialize();
    await adminDataSource.query(`CREATE SCHEMA ${quoteIdentifier(schemaName)}`);

    dataSource = new DataSource({
      ...scopedOptions(),
      entities: [
        AiProviderEntity,
        AiProviderSecretVersionEntity,
        AiProviderHealthLogEntity,
        AiProviderUsageLogEntity,
      ],
      migrations: [AiProviderSecurity2026071500020],
      migrationsTableName: 'm2_provider_gate_migrations',
      synchronize: false,
    });
    await dataSource.initialize();
    const migrations = await dataSource.runMigrations({ transaction: 'all' });
    evidence.migration = migrations.map((migration) => migration.name);
    const [{ currentSchema }] = await dataSource.query(
      'SELECT current_schema() AS "currentSchema"',
    );
    expect(currentSchema).toBe(schemaName);

    service = new AiProviderService(
      dataSource,
      new SecretProtectionService(
        new KeyringSecretKeyProvider({ v1: Buffer.alloc(32, 11) }, 'v1'),
      ),
    );
  });

  afterAll(async () => {
    let migrationReverted = false;
    if (dataSource?.isInitialized) {
      await dataSource.undoLastMigration({ transaction: 'all' });
      const [{ providerTable }] = await dataSource.query(
        'SELECT to_regclass(\'ai_provider\')::text AS "providerTable"',
      );
      expect(providerTable).toBeNull();
      migrationReverted = true;
      await dataSource.destroy();
    }
    let schemaDropped = false;
    if (adminDataSource?.isInitialized) {
      await adminDataSource.query(
        `DROP SCHEMA IF EXISTS ${quoteIdentifier(schemaName)} CASCADE`,
      );
      const [{ remaining }] = await adminDataSource.query(
        'SELECT COUNT(*)::int AS remaining FROM pg_namespace WHERE nspname = $1',
        [schemaName],
      );
      expect(remaining).toBe(0);
      schemaDropped = true;
      await adminDataSource.destroy();
    }
    evidence.cleanup = { migrationReverted, schemaDropped };
    await mkdir(artifactRoot, { recursive: true });
    await writeFile(
      resolve(artifactRoot, 'integration-summary.json'),
      `${JSON.stringify(evidence, null, 2)}\n`,
      'utf8',
    );
  });

  it('runs the explicit migration in an isolated schema', async () => {
    expect(evidence.migration).toEqual(['AiProviderSecurity2026071500020']);
    const [{ tableCount }] = await dataSource.query(
      `SELECT COUNT(*)::int AS "tableCount"
       FROM information_schema.tables
       WHERE table_schema = current_schema()
         AND table_name IN (
           'ai_provider',
           'ai_provider_secret_version',
           'ai_provider_health_log',
           'ai_provider_usage_log'
         )`,
    );
    expect(tableCount).toBe(4);
  });

  it('persists encrypted secrets and enforces the healthy-enable-call lifecycle', async () => {
    const created = await service.createProvider(
      {
        providerCode: 'primary',
        providerName: 'Primary Provider',
        baseUrl: 'https://api.example.com/v1',
        apiPath: '/chat/completions',
        defaultModel: 'model-primary',
        apiKey: 'primary-plaintext-api-key',
      },
      '1001',
    );
    expect(created).toMatchObject({
      status: AiProviderStatus.INACTIVE,
      healthStatus: AiProviderHealthStatus.UNTESTED,
      hasSecret: true,
      secretVersionNo: 1,
    });
    await expect(
      service.enableProvider(created.id, '1001'),
    ).rejects.toBeInstanceOf(ConflictException);

    const [{ secretPayload, serializedSecret }] = await dataSource.query(
      `SELECT
         secret_payload AS "secretPayload",
         secret_payload::text AS "serializedSecret"
       FROM ai_provider_secret_version
       WHERE provider_id = $1`,
      [created.id],
    );
    expect(isSecretEnvelope(secretPayload.apiKey)).toBe(true);
    expect(serializedSecret).not.toContain('primary-plaintext-api-key');
    evidence.encryptedSecret = true;

    const probe = await service.resolveForHealthCheck(created.id);
    expect(probe.apiKey).toBe('primary-plaintext-api-key');
    await service.recordHealthResult(probe, {
      healthy: true,
      latencyMs: 18,
      checkedBy: '1001',
    });
    await service.enableProvider(created.id, '1001');
    await service.setDefaultProvider(created.id, '1001');
    await expect(service.resolveForInvocation()).resolves.toMatchObject({
      providerId: created.id,
      secretVersionNo: 1,
      configRevision: '1',
    });
    const providers = await service.getProviders();
    const options = await service.getCallableOptions();
    expect(providers).toEqual([
      expect.objectContaining({
        id: created.id,
        hasSecret: true,
        secretVersionNo: 1,
      }),
    ]);
    expect(options).toEqual([
      expect.objectContaining({
        id: created.id,
        isDefault: true,
      }),
    ]);
    expect(JSON.stringify({ providers, options })).not.toContain(
      'secretPayload',
    );
    expect(JSON.stringify({ providers, options })).not.toContain(
      'primary-plaintext-api-key',
    );
    evidence.lifecycle.push('created_inactive', 'health_passed', 'enabled');
  });

  it('rejects direct database attempts that break provider and secret invariants', async () => {
    const primary = await dataSource
      .getRepository(AiProviderEntity)
      .findOneByOrFail({
        providerCode: 'primary',
      });
    const second = await service.createProvider(
      {
        providerCode: 'secondary',
        providerName: 'Secondary Provider',
        baseUrl: 'https://secondary.example.com/v1',
        defaultModel: 'model-secondary',
        apiKey: 'secondary-plaintext-api-key',
      },
      '1001',
    );
    const secondProbe = await service.resolveForHealthCheck(second.id);
    await service.recordHealthResult(secondProbe, {
      healthy: true,
      latencyMs: 20,
      checkedBy: '1001',
    });
    await service.enableProvider(second.id, '1001');
    await service.setDefaultProvider(second.id, '1001');

    evidence.rejectedConstraints.singleDefault = await expectPostgresCode(
      dataSource.query(
        'UPDATE ai_provider SET is_default = true WHERE id = $1',
        [primary.id],
      ),
      ['23505'],
    );

    const primarySecret = await dataSource
      .getRepository(AiProviderSecretVersionEntity)
      .findOneByOrFail({ id: primary.currentSecretVersionId! });
    evidence.rejectedConstraints.singleActiveSecret = await expectPostgresCode(
      dataSource.query(
        `INSERT INTO ai_provider_secret_version (
           provider_id, version_no, secret_payload, status, created_by,
           activated_at, retired_at
         ) VALUES ($1, 99, $2::jsonb, 'active', $3, now(), NULL)`,
        [primary.id, JSON.stringify(primarySecret.secretPayload), '1001'],
      ),
      ['23505'],
    );

    evidence.rejectedConstraints.encryptedEnvelope = await expectPostgresCode(
      dataSource.query(
        `INSERT INTO ai_provider_secret_version (
           provider_id, version_no, secret_payload, status, created_by,
           activated_at, retired_at
         ) VALUES (
           $1, 98, '{"apiKey":"plaintext"}'::jsonb, 'retired', $2,
           now(), now()
         )`,
        [primary.id, '1001'],
      ),
      ['23514'],
    );

    evidence.rejectedConstraints.crossProviderSecret = await expectPostgresCode(
      dataSource.query(
        'UPDATE ai_provider SET current_secret_version_id = $1 WHERE id = $2',
        [secondProbe.secretVersionId, primary.id],
      ),
      ['23503', '23514'],
    );

    evidence.rejectedConstraints.retireCurrentSecret = await expectPostgresCode(
      dataSource.query(
        `UPDATE ai_provider_secret_version
         SET status = 'retired', retired_at = now()
         WHERE id = $1`,
        [secondProbe.secretVersionId],
      ),
      ['23514'],
    );

    const [{ defaultCount, activeSecondarySecretCount }] =
      await dataSource.query(
        `SELECT
           COUNT(*) FILTER (WHERE p.is_default)::int AS "defaultCount",
           COUNT(*) FILTER (
             WHERE s.provider_id = $1 AND s.status = 'active'
           )::int AS "activeSecondarySecretCount"
         FROM ai_provider p
         LEFT JOIN ai_provider_secret_version s ON s.provider_id = p.id`,
        [second.id],
      );
    expect(defaultCount).toBe(1);
    expect(activeSecondarySecretCount).toBe(1);
  });

  it('rotates atomically, writes metadata-only usage, and cascades provider deletion', async () => {
    const primary = await dataSource
      .getRepository(AiProviderEntity)
      .findOneByOrFail({
        providerCode: 'primary',
      });
    const rotated = await service.rotateSecret(
      primary.id,
      'rotated-plaintext-api-key',
      '1002',
    );
    expect(rotated).toMatchObject({
      status: AiProviderStatus.INACTIVE,
      healthStatus: AiProviderHealthStatus.UNTESTED,
      isDefault: false,
      configRevision: '2',
      secretVersionNo: 2,
    });
    const secrets = await dataSource
      .getRepository(AiProviderSecretVersionEntity)
      .find({ where: { providerId: primary.id }, order: { versionNo: 'ASC' } });
    expect(secrets.map((item) => item.status)).toEqual([
      AiProviderSecretStatus.RETIRED,
      AiProviderSecretStatus.ACTIVE,
    ]);
    expect(JSON.stringify(secrets)).not.toContain('rotated-plaintext-api-key');
    const rotatedProbe = await service.resolveForHealthCheck(primary.id);
    expect(rotatedProbe.apiKey).toBe('rotated-plaintext-api-key');

    await service.recordUsage({
      providerId: primary.id,
      secretVersionId: rotatedProbe.secretVersionId,
      configRevision: rotatedProbe.configRevision,
      requestId: randomUUID(),
      operation: 'integration_gate',
      modelName: rotatedProbe.defaultModel,
      requestStatus: AiProviderRequestStatus.SUCCESS,
      httpStatus: 200,
      promptTokens: 10,
      completionTokens: 5,
      totalTokens: 15,
      latencyMs: 25,
      actorId: '1002',
    });
    const [{ usageColumns }] = await dataSource.query(
      `SELECT jsonb_object_keys(to_jsonb(log)) AS "usageColumns"
       FROM ai_provider_usage_log log
       ORDER BY "usageColumns"`,
    );
    expect(usageColumns).toBeTruthy();
    const [{ forbiddenUsageColumns }] = await dataSource.query(
      `SELECT COUNT(*)::int AS "forbiddenUsageColumns"
       FROM information_schema.columns
       WHERE table_schema = current_schema()
         AND table_name = 'ai_provider_usage_log'
         AND column_name IN ('prompt', 'response', 'api_key', 'secret_payload')`,
    );
    expect(forbiddenUsageColumns).toBe(0);

    await dataSource.query('DELETE FROM ai_provider WHERE id = $1', [
      primary.id,
    ]);
    const [{ providerCount, secretCount, usageCount }] = await dataSource.query(
      `SELECT
         (SELECT COUNT(*)::int FROM ai_provider WHERE id = $1) AS "providerCount",
         (SELECT COUNT(*)::int FROM ai_provider_secret_version WHERE provider_id = $1) AS "secretCount",
         (SELECT COUNT(*)::int FROM ai_provider_usage_log WHERE provider_id = $1) AS "usageCount"`,
      [primary.id],
    );
    expect({ providerCount, secretCount, usageCount }).toEqual({
      providerCount: 0,
      secretCount: 0,
      usageCount: 0,
    });
    evidence.lifecycle.push('rotated_atomically', 'usage_recorded', 'deleted');
  });
});
