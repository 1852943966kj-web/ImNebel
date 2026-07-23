import { AiHtmlSecureAsset2026071500040 } from './202607150004-ai-html-secure-asset';

describe('AiHtmlSecureAsset2026071500040', () => {
  it('creates immutable asset versions with task uniqueness and fingerprints', async () => {
    const sql: string[] = [];
    const runner = {
      query: jest.fn(async (statement: string) => sql.push(statement)),
    };

    await new AiHtmlSecureAsset2026071500040().up(runner as never);

    const script = sql.join('\n');
    expect(script).toContain('CREATE TABLE IF NOT EXISTS ai_html_asset');
    expect(script).toContain(
      'CREATE TABLE IF NOT EXISTS ai_html_asset_version',
    );
    expect(script).toContain('generation_task_id BIGINT NOT NULL UNIQUE');
    expect(script).toContain('ai_html_asset_version_fingerprint_ck');
    expect(script).toContain('ai_html_asset_version_policy_ck');
    expect(script).toContain(') IS TRUE)');
    expect(script).toContain("compiler_version = 'ai-html-runtime.v1'");
    expect(script).toContain("jsonb_array_length(manifest -> 'libraries') = 0");
    expect(script).toContain('ai_html_asset_version_immutable_guard');
    expect(script).toContain('ai_html_asset_current_version_fk');
    expect(script).toContain('ai_html_asset_version_asset_id_id_uq');
    expect(script).toContain('UNIQUE (asset_id, id)');
    expect(script).toContain('ai_html_asset_source_task_guard');
    expect(script).toContain(
      'WHERE id = NEW.generation_task_id\n        FOR UPDATE',
    );
    expect(script).toContain('ai_html_asset_identity_immutable_guard');
    expect(script).toContain("parent_asset.status IS DISTINCT FROM 'editable'");
    expect(script).toContain(
      'parent_asset.semantic_model_id IS DISTINCT FROM NEW.semantic_model_id',
    );
    expect(script).toContain(
      'parent_asset.created_by IS DISTINCT FROM NEW.created_by',
    );
    expect(script).toContain('ai_html_asset_current_version_guard');
    expect(script).toContain('ai_generation_task_promoted_guard');
  });
});
