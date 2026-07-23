import { AiHtmlVersionHistory2026071700010 } from './202607170001-ai-html-version-history';

describe('AiHtmlVersionHistory2026071700010', () => {
  it('adds local patch version provenance and source guards idempotently', async () => {
    const sql: string[] = [];
    const runner = {
      query: jest.fn(async (statement: string) => sql.push(statement)),
    };

    await new AiHtmlVersionHistory2026071700010().up(runner as never);

    const script = sql.join('\n');
    expect(script).toContain('ADD COLUMN IF NOT EXISTS source_kind');
    expect(script).toContain('ALTER COLUMN generation_task_id DROP NOT NULL');
    expect(script).toContain('ai_html_asset_version_generation_task_uq');
    expect(script).toContain('ai_html_asset_version_local_patch_uq');
    expect(script).toContain('ai_html_asset_version_source_ck');
    expect(script).toContain('ai_html_asset_version_parent_fk');
    expect(script).toContain('ai_html_asset_version_local_patch_fk');
    expect(script).toContain('ensure_ai_html_asset_version_source_valid');
    expect(script).toContain("NEW.source_kind = 'local_patch'");
    expect(script).toContain(
      "patch_task.patch_proposal #>> '{impact,applicable}' IS DISTINCT FROM 'true'",
    );
  });

  it('restores generation-only source semantics on down', async () => {
    const sql: string[] = [];
    const runner = {
      query: jest.fn(async (statement: string) => sql.push(statement)),
    };

    await new AiHtmlVersionHistory2026071700010().down(runner as never);

    const script = sql.join('\n');
    expect(script).toContain("WHERE source_kind = 'local_patch'");
    expect(script).toContain('ALTER COLUMN generation_task_id SET NOT NULL');
    expect(script).toContain('DROP COLUMN IF EXISTS source_kind');
    expect(script).toContain('ensure_ai_html_asset_source_task_valid');
    expect(script).toContain('ai_html_asset_source_task_guard');
  });
});
