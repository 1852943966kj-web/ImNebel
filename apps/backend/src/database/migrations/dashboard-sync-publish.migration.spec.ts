import { DashboardSyncPublish2026071100010 } from './202607110001-dashboard-sync-publish';

describe('DashboardSyncPublish2026071100010', () => {
  it('creates unique revision and immutable publish bundle constraints', async () => {
    const sql: string[] = [];
    const runner = { query: jest.fn(async (statement: string) => { sql.push(statement); }) };

    await new DashboardSyncPublish2026071100010().up(runner as never);

    const script = sql.join('\n');
    expect(script).toContain('dashboard_revision_state');
    expect(script).toContain('UNIQUE (dashboard_id, journal_revision)');
    expect(script).toContain('UNIQUE (dashboard_id, component_id)');
    expect(script).toContain('UNIQUE (dashboard_id, publish_revision)');
    expect(script).toContain('active_publish_revision');
    expect(script).toContain("current_schema(), 'pub_dashboard_publish'");
    expect(script).toContain("current_schema(), 'bi_dashboard'");
    expect(script).not.toContain("to_regclass('public.");
  });

  it('drops the active pointer before revision storage', async () => {
    const sql: string[] = [];
    const runner = { query: jest.fn(async (statement: string) => { sql.push(statement); }) };

    await new DashboardSyncPublish2026071100010().down(runner as never);

    expect(sql[0]).toContain('DROP COLUMN IF EXISTS active_publish_revision');
    expect(sql[0]).toContain("current_schema(), 'pub_dashboard_publish'");
    expect(sql[0]).not.toContain("to_regclass('public.");
    expect(sql.at(-1)).toContain('DROP TABLE IF EXISTS dashboard_revision_state');
  });
});
