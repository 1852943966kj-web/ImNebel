import { KeyringSecretKeyProvider } from './secret-key.provider';
import { SecretProtectionService } from './secret-protection.service';
import { migrateDataSourceSecrets } from './data-source-secret-migration';

describe('migrateDataSourceSecrets', () => {
  const context = { scope: 'data-source:old_source' };
  const v1 = Buffer.alloc(32, 1);
  const v2 = Buffer.alloc(32, 2);

  async function createFixture() {
    const oldService = new SecretProtectionService(
      new KeyringSecretKeyProvider({ v1 }, 'v1'),
    );
    const oldProtected = await oldService.protectSensitiveValues(
      { apiKey: 'old-provider-key' },
      context,
    );
    const rows: any[] = [
      {
        id: '1',
        sourceCode: 'plain_source',
        configJson: { host: 'db.local', password: 'legacy-password' },
      },
      {
        id: '2',
        sourceCode: 'old_source',
        configJson: oldProtected,
      },
      {
        id: '3',
        sourceCode: 'file_source',
        configJson: { filePath: '/uploads/data.xlsx' },
      },
    ];
    const repository = {
      find: jest.fn().mockResolvedValue(rows),
      save: jest.fn(async (updates: any[]) => {
        for (const update of updates) {
          const index = rows.findIndex((row) => row.id === update.id);
          rows[index] = update;
        }
        return updates;
      }),
    };
    const service = new SecretProtectionService(
      new KeyringSecretKeyProvider({ v1, v2 }, 'v2'),
    );
    return { rows, repository, service };
  }

  it('reports plaintext and old-version changes without writing during dry-run', async () => {
    const { rows, repository, service } = await createFixture();

    const result = await migrateDataSourceSecrets(repository as any, service, {
      apply: false,
    });

    expect(result).toEqual({
      scanned: 3,
      changed: 2,
      plaintextEncrypted: 1,
      rotated: 1,
      applied: false,
    });
    expect(repository.save).not.toHaveBeenCalled();
    expect(rows[0].configJson.password).toBe('legacy-password');
  });

  it('writes encrypted values on apply and becomes idempotent', async () => {
    const { rows, repository, service } = await createFixture();

    const applied = await migrateDataSourceSecrets(repository as any, service, {
      apply: true,
    });

    expect(applied).toMatchObject({ changed: 2, applied: true });
    expect(repository.save).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(rows)).not.toContain('legacy-password');
    expect(JSON.stringify(rows)).not.toContain('old-provider-key');
    await expect(
      service.revealSensitiveValues(rows[0].configJson, {
        scope: 'data-source:plain_source',
      }),
    ).resolves.toEqual({ host: 'db.local', password: 'legacy-password' });
    await expect(
      service.revealSensitiveValues(rows[1].configJson, context),
    ).resolves.toEqual({ apiKey: 'old-provider-key' });

    const secondPass = await migrateDataSourceSecrets(
      repository as any,
      service,
      { apply: true },
    );
    expect(secondPass).toMatchObject({
      changed: 0,
      plaintextEncrypted: 0,
      rotated: 0,
      applied: true,
    });
  });
});
