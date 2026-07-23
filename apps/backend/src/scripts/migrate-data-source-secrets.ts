import 'reflect-metadata';
import { EnvironmentSecretKeyProvider } from '../modules/security/secret-protection/secret-key.provider';
import { SecretProtectionService } from '../modules/security/secret-protection/secret-protection.service';
import { migrateDataSourceSecrets } from '../modules/security/secret-protection/data-source-secret-migration';
import { redactSensitiveText } from '../modules/security/secret-protection/secret-protection.types';
import { DataSourceEntity } from '../database';
import appDataSource from '../database/typeorm.datasource';

async function main() {
  const apply = process.argv.includes('--apply');
  const provider = new EnvironmentSecretKeyProvider();
  provider.assertConfigured();
  const secretProtectionService = new SecretProtectionService(provider);
  await appDataSource.initialize();
  try {
    const summary = apply
      ? await appDataSource.transaction((manager) =>
          migrateDataSourceSecrets(
            manager.getRepository(DataSourceEntity),
            secretProtectionService,
            { apply: true },
          ),
        )
      : await migrateDataSourceSecrets(
          appDataSource.getRepository(DataSourceEntity),
          secretProtectionService,
          { apply: false },
        );
    const mode = apply ? 'apply' : 'dry-run';
    console.log(
      `[SecretMigration] mode=${mode} scanned=${summary.scanned} changed=${summary.changed} ` +
        `encrypted=${summary.plaintextEncrypted} rotated=${summary.rotated}`,
    );
  } finally {
    await appDataSource.destroy();
  }
}

main().catch((error: unknown) => {
  const message =
    error instanceof Error
      ? error.message
      : typeof error === 'string'
        ? error
        : 'unknown';
  console.error(`[SecretMigration] failed: ${redactSensitiveText(message)}`);
  process.exitCode = 1;
});
