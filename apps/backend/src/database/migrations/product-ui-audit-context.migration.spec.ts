import { ProductUiAuditContext2026071500010 } from './202607150001-product-ui-audit-context';

describe('ProductUiAuditContext2026071500010', () => {
  it('adds product audit context columns to all four audit log tables', async () => {
    const sql: string[] = [];
    const runner = { query: jest.fn(async (statement: string) => { sql.push(statement); }) };

    await new ProductUiAuditContext2026071500010().up(runner as never);

    const script = sql.join('\n');
    for (const table of [
      'log_operation',
      'log_permission_change',
      'log_dashboard_publish',
      'log_data_sync',
    ]) {
      expect(script).toContain(table);
      expect(script).toContain('source_ip');
      expect(script).toContain('failure_reason');
      expect(script).toContain('request_id');
    }
    expect(script).toContain('operator_user_name');
    expect(script).toContain('target_name');
    expect(script).toContain('module_name');
    expect(script).toContain('action_name');
    expect(script).toContain('detail_snapshot');
    expect(script).toContain('ADD COLUMN IF NOT EXISTS');
  });

  it('is reversible and only removes columns introduced by this migration', async () => {
    const sql: string[] = [];
    const runner = { query: jest.fn(async (statement: string) => { sql.push(statement); }) };

    await new ProductUiAuditContext2026071500010().down(runner as never);

    const script = sql.join('\n');
    expect(script).toContain('DROP COLUMN IF EXISTS source_ip');
    expect(script).toContain('DROP COLUMN IF EXISTS failure_reason');
    expect(script).toContain('DROP COLUMN IF EXISTS request_id');
    expect(script).toContain('DROP COLUMN IF EXISTS target_name');
    expect(script).toContain('DROP COLUMN IF EXISTS operator_user_name');
    expect(script).not.toContain('DROP TABLE');
    expect(script).not.toContain('DELETE FROM');
  });
});
