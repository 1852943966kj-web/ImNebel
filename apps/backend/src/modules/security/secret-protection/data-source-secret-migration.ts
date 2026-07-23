import type { Repository } from 'typeorm';
import { DataSourceEntity } from '../../../database';
import { SecretProtectionService } from './secret-protection.service';

export type DataSourceSecretMigrationSummary = {
  scanned: number;
  changed: number;
  plaintextEncrypted: number;
  rotated: number;
  applied: boolean;
};

type DataSourceSecretRepository = Pick<
  Repository<DataSourceEntity>,
  'find' | 'save'
>;

export async function migrateDataSourceSecrets(
  repository: DataSourceSecretRepository,
  secretProtectionService: SecretProtectionService,
  options: { apply: boolean },
): Promise<DataSourceSecretMigrationSummary> {
  const sources = await repository.find({ order: { id: 'ASC' } });
  const updates: DataSourceEntity[] = [];
  let plaintextEncrypted = 0;
  let rotated = 0;

  for (const source of sources) {
    const identity = String(source.sourceCode || source.id || '').trim();
    if (!identity) throw new Error('数据源密钥作用域不可用');
    const result = await secretProtectionService.migrateSensitiveValues(
      source.configJson || {},
      {
        scope: `data-source:${identity}`,
      },
    );
    plaintextEncrypted += result.encryptedCount;
    rotated += result.rotatedCount;
    if (result.changed) updates.push({ ...source, configJson: result.value });
  }

  if (options.apply && updates.length > 0) await repository.save(updates);
  return {
    scanned: sources.length,
    changed: updates.length,
    plaintextEncrypted,
    rotated,
    applied: options.apply,
  };
}
