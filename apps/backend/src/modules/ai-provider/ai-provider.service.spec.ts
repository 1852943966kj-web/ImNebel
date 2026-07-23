import { ConflictException } from '@nestjs/common';
import type { DataSource } from 'typeorm';
import {
  AiProviderEntity,
  AiProviderHealthLogEntity,
  AiProviderSecretVersionEntity,
  AiProviderUsageLogEntity,
} from '../../database/entities';
import {
  AiProviderHealthStatus,
  AiProviderSecretStatus,
  AiProviderStatus,
} from '../../database/enums/ai-provider.enums';
import { KeyringSecretKeyProvider } from '../security/secret-protection/secret-key.provider';
import { SecretProtectionService } from '../security/secret-protection/secret-protection.service';
import { isSecretEnvelope } from '../security/secret-protection/secret-protection.types';
import { AiProviderService } from './ai-provider.service';

type Row = Record<string, any>;

function matches(row: Row, where?: Row) {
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
      if (order?.versionNo === 'DESC') {
        candidates.sort((left, right) => right.versionNo - left.versionNo);
      }
      return candidates[0] ?? null;
    }),
    find: jest.fn(async ({ where }: { where?: Row } = {}) =>
      repository.items.filter((item) => matches(item, where)),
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
    update: jest.fn(async (where: Row, values: Row) => {
      let affected = 0;
      for (const item of repository.items) {
        if (!matches(item, where)) continue;
        Object.assign(item, values);
        affected += 1;
      }
      return { affected };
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
    [AiProviderEntity, fakeRepository()],
    [AiProviderSecretVersionEntity, fakeRepository()],
    [AiProviderHealthLogEntity, fakeRepository()],
    [AiProviderUsageLogEntity, fakeRepository()],
  ]);
  const manager = {
    query: jest.fn(async () => []),
    getRepository: jest.fn((entity: unknown) => {
      const repository = repositories.get(entity);
      if (!repository)
        throw new Error(`Unexpected repository ${String(entity)}`);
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
  const secretProtection = new SecretProtectionService(
    new KeyringSecretKeyProvider({ v1: Buffer.alloc(32, 7) }, 'v1'),
  );
  return {
    repositories,
    service: new AiProviderService(dataSource, secretProtection),
  };
}

const createInput = (code = 'private_model') => ({
  providerCode: code,
  providerName: `模型 ${code}`,
  providerType: 'openai_compatible' as const,
  baseUrl: 'https://ai.example.com/v1',
  apiPath: '/chat/completions',
  defaultModel: 'model-1',
  authType: 'bearer' as const,
  customHeaders: { 'x-tenant-id': 'tenant-1' },
  apiKey: `plain-key-${code}`,
});

describe('AiProviderService', () => {
  it('creates an inactive untested provider and persists only a bi.secret.v1 envelope', async () => {
    const harness = createHarness();
    const created = await harness.service.createProvider(
      createInput(),
      'admin-1',
    );

    expect(created).toMatchObject({
      providerCode: 'private_model',
      status: AiProviderStatus.INACTIVE,
      healthStatus: AiProviderHealthStatus.UNTESTED,
      hasSecret: true,
      secretVersionNo: 1,
    });
    expect(JSON.stringify(created)).not.toContain('plain-key-private_model');
    expect(JSON.stringify(created)).not.toContain('secretPayload');

    const secrets = harness.repositories.get(
      AiProviderSecretVersionEntity,
    )!.items;
    expect(secrets).toHaveLength(1);
    expect(isSecretEnvelope(secrets[0].secretPayload.apiKey)).toBe(true);
    expect(JSON.stringify(secrets[0])).not.toContain('plain-key-private_model');
  });

  it('requires a healthy provider before enabling and resolving it for calls', async () => {
    const harness = createHarness();
    const created = await harness.service.createProvider(
      createInput(),
      'admin-1',
    );

    await expect(
      harness.service.enableProvider(created.id, 'admin-1'),
    ).rejects.toBeInstanceOf(ConflictException);
    await expect(
      harness.service.resolveForInvocation(created.id),
    ).rejects.toBeInstanceOf(ConflictException);

    const probe = await harness.service.resolveForHealthCheck(created.id);
    await harness.service.recordHealthResult(probe, {
      healthy: true,
      latencyMs: 23,
      checkedBy: 'admin-1',
    });
    await harness.service.enableProvider(created.id, 'admin-1');

    await expect(
      harness.service.resolveForInvocation(created.id),
    ).resolves.toMatchObject({
      providerId: created.id,
      apiKey: 'plain-key-private_model',
      configRevision: '1',
      secretVersionNo: 1,
    });
  });

  it('retires the old key and resets lifecycle state when rotating a secret', async () => {
    const harness = createHarness();
    const created = await harness.service.createProvider(
      createInput(),
      'admin-1',
    );
    const probe = await harness.service.resolveForHealthCheck(created.id);
    await harness.service.recordHealthResult(probe, {
      healthy: true,
      latencyMs: 12,
      checkedBy: 'admin-1',
    });
    await harness.service.enableProvider(created.id, 'admin-1');
    await harness.service.setDefaultProvider(created.id, 'admin-1');

    const rotated = await harness.service.rotateSecret(
      created.id,
      'second-plain-key',
      'admin-2',
    );

    expect(rotated).toMatchObject({
      status: AiProviderStatus.INACTIVE,
      healthStatus: AiProviderHealthStatus.UNTESTED,
      isDefault: false,
      secretVersionNo: 2,
    });
    const secrets = harness.repositories.get(
      AiProviderSecretVersionEntity,
    )!.items;
    expect(secrets.map((item) => item.status)).toEqual([
      AiProviderSecretStatus.RETIRED,
      AiProviderSecretStatus.ACTIVE,
    ]);
    expect(secrets[0].retiredAt).toBeInstanceOf(Date);
    expect(JSON.stringify(secrets)).not.toContain('second-plain-key');
  });

  it('does not apply a stale health result after the configuration changes', async () => {
    const harness = createHarness();
    const created = await harness.service.createProvider(
      createInput(),
      'admin-1',
    );
    const staleProbe = await harness.service.resolveForHealthCheck(created.id);

    const updated = await harness.service.updateProvider(
      created.id,
      { defaultModel: 'model-2' },
      'admin-2',
    );
    expect(updated.configRevision).toBe('2');
    await harness.service.recordHealthResult(staleProbe, {
      healthy: true,
      latencyMs: 15,
      checkedBy: 'admin-1',
      diagnostic: {
        category: 'security',
        retryable: false,
        message: 'plain-key-private_model',
      },
    });

    const provider = harness.repositories.get(AiProviderEntity)!.items[0];
    expect(provider.healthStatus).toBe(AiProviderHealthStatus.UNTESTED);
    const healthLogs = harness.repositories.get(
      AiProviderHealthLogEntity,
    )!.items;
    expect(healthLogs).toHaveLength(1);
    expect(healthLogs[0].diagnosticJson).toEqual({
      category: 'security',
      retryable: false,
    });
    expect(JSON.stringify(healthLogs[0])).not.toContain(
      'plain-key-private_model',
    );
  });

  it('keeps only one healthy active provider as the default', async () => {
    const harness = createHarness();
    const first = await harness.service.createProvider(
      createInput('first'),
      'admin-1',
    );
    const second = await harness.service.createProvider(
      createInput('second'),
      'admin-1',
    );
    for (const provider of [first, second]) {
      const probe = await harness.service.resolveForHealthCheck(provider.id);
      await harness.service.recordHealthResult(probe, {
        healthy: true,
        latencyMs: 10,
        checkedBy: 'admin-1',
      });
      await harness.service.enableProvider(provider.id, 'admin-1');
      await harness.service.setDefaultProvider(provider.id, 'admin-1');
    }

    const providers = harness.repositories.get(AiProviderEntity)!.items;
    expect(providers.filter((provider) => provider.isDefault)).toHaveLength(1);
    expect(providers.find((provider) => provider.isDefault)?.id).toBe(
      second.id,
    );
  });

  it('keeps a healthy active provider callable when only its display metadata changes', async () => {
    const harness = createHarness();
    const created = await harness.service.createProvider(
      createInput(),
      'admin-1',
    );
    const probe = await harness.service.resolveForHealthCheck(created.id);
    await harness.service.recordHealthResult(probe, {
      healthy: true,
      latencyMs: 10,
    });
    await harness.service.enableProvider(created.id, 'admin-1');
    await harness.service.setDefaultProvider(created.id, 'admin-1');

    const updated = await harness.service.updateProvider(
      created.id,
      { providerName: '新的显示名称', description: '只改说明' },
      'admin-2',
    );

    expect(updated).toMatchObject({
      providerName: '新的显示名称',
      status: AiProviderStatus.ACTIVE,
      healthStatus: AiProviderHealthStatus.HEALTHY,
      isDefault: true,
      configRevision: '1',
    });
  });

  it('copies configuration only when a new secret is supplied', async () => {
    const harness = createHarness();
    const source = await harness.service.createProvider(
      createInput(),
      'admin-1',
    );

    const copied = await harness.service.copyProvider(
      source.id,
      {
        providerCode: 'private_copy',
        providerName: '模型副本',
        apiKey: 'copy-new-plain-key',
      },
      'admin-2',
    );

    expect(copied).toMatchObject({
      providerCode: 'private_copy',
      providerName: '模型副本',
      status: AiProviderStatus.INACTIVE,
      healthStatus: AiProviderHealthStatus.UNTESTED,
      secretVersionNo: 1,
    });
    expect(JSON.stringify(copied)).not.toContain('copy-new-plain-key');
    const copiedSecret = harness.repositories
      .get(AiProviderSecretVersionEntity)!
      .items.find((item) => item.providerId === copied.id);
    expect(isSecretEnvelope(copiedSecret.secretPayload.apiKey)).toBe(true);
  });

  it('requires a provider to be inactive before deleting it', async () => {
    const harness = createHarness();
    const created = await harness.service.createProvider(
      createInput(),
      'admin-1',
    );
    const probe = await harness.service.resolveForHealthCheck(created.id);
    await harness.service.recordHealthResult(probe, {
      healthy: true,
      latencyMs: 10,
    });
    await harness.service.enableProvider(created.id, 'admin-1');

    await expect(
      harness.service.deleteProvider(created.id),
    ).rejects.toBeInstanceOf(ConflictException);
    await harness.service.disableProvider(created.id, 'admin-1');
    await expect(harness.service.deleteProvider(created.id)).resolves.toEqual({
      id: created.id,
      providerCode: created.providerCode,
      providerName: created.providerName,
    });
    expect(harness.repositories.get(AiProviderEntity)!.items).toHaveLength(0);
  });
});
