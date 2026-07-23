import { PublishStatusAuthority2026071500000 } from './202607150000-publish-status-authority';

describe('PublishStatusAuthority2026071500000', () => {
  it('calibrates publish status from active publish revision and immutable bundle', async () => {
    const sql: string[] = [];
    const runner = { query: jest.fn(async (statement: string) => { sql.push(statement); }) };

    await new PublishStatusAuthority2026071500000().up(runner as never);

    const script = sql.join('\n');
    expect(script).toContain('pub_dashboard_publish');
    expect(script).toContain('dashboard_publish_bundle');
    expect(script).toContain('active_publish_revision');
    expect(script).toContain('publish_status');
    expect(script).toContain("'published'");
    expect(script).toContain("'draft'");
    expect(script).not.toContain('bi_dashboard.status');
  });

  it('is reversible without trusting dashboard status', async () => {
    const sql: string[] = [];
    const runner = { query: jest.fn(async (statement: string) => { sql.push(statement); }) };

    await new PublishStatusAuthority2026071500000().down(runner as never);

    const script = sql.join('\n');
    expect(script).toContain('pub_dashboard_publish');
    expect(script).toContain('publish_status');
    expect(script).not.toContain('bi_dashboard.status');
  });
});
