import { AiHtmlLocalPatchTask2026071600050 } from './202607160005-ai-html-local-patch-task';

describe('AiHtmlLocalPatchTask2026071600050', () => {
  it('is idempotent against a synchronize-created local patch table', async () => {
    const sql: string[] = [];
    const runner = { query: jest.fn(async (statement: string) => sql.push(statement)) };

    await new AiHtmlLocalPatchTask2026071600050().up(runner as never);

    const script = sql.join('\n');
    expect(script).toContain('CREATE TABLE IF NOT EXISTS ai_html_local_patch_task');
    expect(script).toContain('CREATE INDEX IF NOT EXISTS ai_html_patch_asset_created_idx');
    expect(script).toContain('CREATE INDEX IF NOT EXISTS ai_html_patch_creator_created_idx');
    expect(script).toContain('CREATE INDEX IF NOT EXISTS ai_html_patch_status_created_idx');
    expect(script.indexOf('DROP TRIGGER IF EXISTS ai_html_local_patch_source_guard'))
      .toBeLessThan(script.indexOf('CREATE TRIGGER ai_html_local_patch_source_guard'));
  });
});
