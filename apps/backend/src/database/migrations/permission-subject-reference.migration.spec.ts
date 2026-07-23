import { PermissionSubjectReference2026071500020 } from './202607150002-permission-subject-reference';

describe('PermissionSubjectReference2026071500020', () => {
  it('adds subject snapshots and backfills business names from current objects', async () => {
    const sql: string[] = [];
    const runner = { query: jest.fn(async (statement: string) => { sql.push(statement); }) };

    await new PermissionSubjectReference2026071500020().up(runner as never);

    const script = sql.join('\n');
    expect(script).toContain('auth_data_rule');
    expect(script).toContain('auth_field_rule');
    expect(script).toContain('auth_dashboard_access_rule');
    expect(script).toContain('subject_name');
    expect(script).toContain('subject_secondary_label');
    expect(script).toContain('sys_role');
    expect(script).toContain('sys_department');
    expect(script).toContain('sys_user');
    expect(script).toContain('ADD COLUMN IF NOT EXISTS');
  });

  it('only removes the snapshot columns introduced by this migration', async () => {
    const sql: string[] = [];
    const runner = { query: jest.fn(async (statement: string) => { sql.push(statement); }) };

    await new PermissionSubjectReference2026071500020().down(runner as never);

    const script = sql.join('\n');
    expect(script).toContain('ALTER TABLE auth_data_rule');
    expect(script).toContain('ALTER TABLE auth_field_rule');
    expect(script).toContain('DROP COLUMN IF EXISTS subject_name');
    expect(script).toContain('DROP COLUMN IF EXISTS subject_secondary_label');
    expect(script).not.toContain('ALTER TABLE auth_dashboard_access_rule');
    expect(script).not.toContain('DROP TABLE');
  });
});
