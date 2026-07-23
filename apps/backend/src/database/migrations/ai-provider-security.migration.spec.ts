import { AiProviderSecurity2026071500020 } from './202607150002-ai-provider-security';

describe('AiProviderSecurity2026071500020', () => {
  it('creates provider, secret version, health and usage tables without plaintext key columns', async () => {
    const sql: string[] = [];
    const runner = {
      query: jest.fn(async (statement: string) => sql.push(statement)),
    };

    await new AiProviderSecurity2026071500020().up(runner as never);

    const script = sql.join('\n');
    for (const table of [
      'ai_provider',
      'ai_provider_secret_version',
      'ai_provider_health_log',
      'ai_provider_usage_log',
    ]) {
      expect(script).toContain(`CREATE TABLE IF NOT EXISTS ${table}`);
    }
    expect(script).toContain('secret_payload JSONB NOT NULL');
    expect(script).toContain('ai_provider_active_secret_idx');
    expect(script).toContain('ai_provider_single_default_idx');
    expect(script).toContain('ai_provider_current_secret_fk');
    expect(script).toContain('ai_provider_secret_provider_id_id_uq');
    expect(script).toContain('UNIQUE (provider_id, id)');
    expect(script).toContain('ai_provider_current_secret_guard');
    expect(script).toContain('ai_provider_secret_retirement_guard');
    expect(script).not.toMatch(/api_key\s+(?:TEXT|VARCHAR)/i);
  });

  it('drops dependent logs and secret versions before providers', async () => {
    const sql: string[] = [];
    const runner = {
      query: jest.fn(async (statement: string) => sql.push(statement)),
    };

    await new AiProviderSecurity2026071500020().down(runner as never);

    const script = sql.join('\n');
    expect(
      script.indexOf('DROP TABLE IF EXISTS ai_provider_usage_log'),
    ).toBeLessThan(script.indexOf('DROP TABLE IF EXISTS ai_provider;'));
    expect(
      script.indexOf('DROP TABLE IF EXISTS ai_provider_secret_version'),
    ).toBeLessThan(script.indexOf('DROP TABLE IF EXISTS ai_provider;'));
  });
});
