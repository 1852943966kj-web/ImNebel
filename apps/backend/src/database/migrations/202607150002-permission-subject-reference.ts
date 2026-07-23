import type { MigrationInterface, QueryRunner } from 'typeorm';

export class PermissionSubjectReference2026071500020 implements MigrationInterface {
  name = 'PermissionSubjectReference2026071500020';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE auth_data_rule
        ADD COLUMN IF NOT EXISTS subject_name VARCHAR(256),
        ADD COLUMN IF NOT EXISTS subject_secondary_label VARCHAR(256);

      ALTER TABLE auth_field_rule
        ADD COLUMN IF NOT EXISTS subject_name VARCHAR(256),
        ADD COLUMN IF NOT EXISTS subject_secondary_label VARCHAR(256);

      UPDATE auth_dashboard_access_rule rule
      SET subject_name = COALESCE(CASE
        WHEN rule.subject_type = 'role' THEN (
          SELECT role_name FROM sys_role WHERE id::text = rule.subject_id
        )
        WHEN rule.subject_type IN ('dept', 'department') THEN (
          SELECT dept_name FROM sys_department WHERE id::text = rule.subject_id
        )
        WHEN rule.subject_type = 'user' THEN (
          SELECT username FROM sys_user WHERE id::text = rule.subject_id
        )
      END, rule.subject_name)
      WHERE rule.subject_type IN ('role', 'dept', 'department', 'user');

      UPDATE auth_data_rule rule
      SET
        subject_name = CASE
          WHEN rule.subject_type IN ('all', '*') THEN '所有用户'
          WHEN rule.subject_type = 'role' THEN (
            SELECT role_name FROM sys_role WHERE id::text = rule.subject_id
          )
          WHEN rule.subject_type IN ('dept', 'department') THEN (
            SELECT dept_name FROM sys_department WHERE id::text = rule.subject_id
          )
          WHEN rule.subject_type = 'user' THEN (
            SELECT username FROM sys_user WHERE id::text = rule.subject_id
          )
          ELSE rule.subject_name
        END,
        subject_secondary_label = CASE
          WHEN rule.subject_type IN ('all', '*') THEN '全部'
          WHEN rule.subject_type = 'role' THEN (
            SELECT role_code FROM sys_role WHERE id::text = rule.subject_id
          )
          WHEN rule.subject_type IN ('dept', 'department') THEN (
            SELECT dept_code FROM sys_department WHERE id::text = rule.subject_id
          )
          WHEN rule.subject_type = 'user' THEN (
            SELECT user_code FROM sys_user WHERE id::text = rule.subject_id
          )
          ELSE rule.subject_secondary_label
        END
      WHERE rule.subject_type IN ('all', '*', 'role', 'dept', 'department', 'user');

      UPDATE auth_field_rule rule
      SET
        subject_name = CASE
          WHEN rule.subject_type IN ('all', '*') THEN '所有用户'
          WHEN rule.subject_type = 'role' THEN (
            SELECT role_name FROM sys_role WHERE id::text = rule.subject_id
          )
          WHEN rule.subject_type IN ('dept', 'department') THEN (
            SELECT dept_name FROM sys_department WHERE id::text = rule.subject_id
          )
          WHEN rule.subject_type = 'user' THEN (
            SELECT username FROM sys_user WHERE id::text = rule.subject_id
          )
          ELSE rule.subject_name
        END,
        subject_secondary_label = CASE
          WHEN rule.subject_type IN ('all', '*') THEN '全部'
          WHEN rule.subject_type = 'role' THEN (
            SELECT role_code FROM sys_role WHERE id::text = rule.subject_id
          )
          WHEN rule.subject_type IN ('dept', 'department') THEN (
            SELECT dept_code FROM sys_department WHERE id::text = rule.subject_id
          )
          WHEN rule.subject_type = 'user' THEN (
            SELECT user_code FROM sys_user WHERE id::text = rule.subject_id
          )
          ELSE rule.subject_secondary_label
        END
      WHERE rule.subject_type IN ('all', '*', 'role', 'dept', 'department', 'user');
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE auth_data_rule
        DROP COLUMN IF EXISTS subject_secondary_label,
        DROP COLUMN IF EXISTS subject_name;
      ALTER TABLE auth_field_rule
        DROP COLUMN IF EXISTS subject_secondary_label,
        DROP COLUMN IF EXISTS subject_name;
    `);
  }
}
