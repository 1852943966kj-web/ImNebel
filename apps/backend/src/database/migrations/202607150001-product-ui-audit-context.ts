import type { MigrationInterface, QueryRunner } from 'typeorm';

export class ProductUiAuditContext2026071500010 implements MigrationInterface {
  name = 'ProductUiAuditContext2026071500010';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE IF EXISTS log_operation
        ADD COLUMN IF NOT EXISTS operator_user_name varchar(128),
        ADD COLUMN IF NOT EXISTS module_name varchar(128),
        ADD COLUMN IF NOT EXISTS action_name varchar(128),
        ADD COLUMN IF NOT EXISTS source_ip varchar(64),
        ADD COLUMN IF NOT EXISTS failure_reason varchar(512),
        ADD COLUMN IF NOT EXISTS request_id varchar(128);

      ALTER TABLE IF EXISTS log_permission_change
        ADD COLUMN IF NOT EXISTS operator_user_name varchar(128),
        ADD COLUMN IF NOT EXISTS action_name varchar(128),
        ADD COLUMN IF NOT EXISTS target_name varchar(256),
        ADD COLUMN IF NOT EXISTS source_ip varchar(64),
        ADD COLUMN IF NOT EXISTS result_status varchar(32) DEFAULT 'success',
        ADD COLUMN IF NOT EXISTS failure_reason varchar(512),
        ADD COLUMN IF NOT EXISTS request_id varchar(128);

      ALTER TABLE IF EXISTS log_dashboard_publish
        ADD COLUMN IF NOT EXISTS operator_user_name varchar(128),
        ADD COLUMN IF NOT EXISTS action_name varchar(128),
        ADD COLUMN IF NOT EXISTS target_name varchar(256),
        ADD COLUMN IF NOT EXISTS source_ip varchar(64),
        ADD COLUMN IF NOT EXISTS failure_reason varchar(512),
        ADD COLUMN IF NOT EXISTS request_id varchar(128);

      ALTER TABLE IF EXISTS log_data_sync
        ADD COLUMN IF NOT EXISTS operator_user_name varchar(128),
        ADD COLUMN IF NOT EXISTS action_code varchar(64) DEFAULT 'sync',
        ADD COLUMN IF NOT EXISTS action_name varchar(128),
        ADD COLUMN IF NOT EXISTS target_name varchar(256),
        ADD COLUMN IF NOT EXISTS source_ip varchar(64),
        ADD COLUMN IF NOT EXISTS failure_reason varchar(512),
        ADD COLUMN IF NOT EXISTS request_id varchar(128),
        ADD COLUMN IF NOT EXISTS detail_snapshot jsonb DEFAULT '{}'::jsonb;
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE IF EXISTS log_data_sync
        DROP COLUMN IF EXISTS detail_snapshot,
        DROP COLUMN IF EXISTS request_id,
        DROP COLUMN IF EXISTS failure_reason,
        DROP COLUMN IF EXISTS source_ip,
        DROP COLUMN IF EXISTS target_name,
        DROP COLUMN IF EXISTS action_name,
        DROP COLUMN IF EXISTS action_code,
        DROP COLUMN IF EXISTS operator_user_name;

      ALTER TABLE IF EXISTS log_dashboard_publish
        DROP COLUMN IF EXISTS request_id,
        DROP COLUMN IF EXISTS failure_reason,
        DROP COLUMN IF EXISTS source_ip,
        DROP COLUMN IF EXISTS target_name,
        DROP COLUMN IF EXISTS action_name,
        DROP COLUMN IF EXISTS operator_user_name;

      ALTER TABLE IF EXISTS log_permission_change
        DROP COLUMN IF EXISTS request_id,
        DROP COLUMN IF EXISTS failure_reason,
        DROP COLUMN IF EXISTS result_status,
        DROP COLUMN IF EXISTS source_ip,
        DROP COLUMN IF EXISTS target_name,
        DROP COLUMN IF EXISTS action_name,
        DROP COLUMN IF EXISTS operator_user_name;

      ALTER TABLE IF EXISTS log_operation
        DROP COLUMN IF EXISTS request_id,
        DROP COLUMN IF EXISTS failure_reason,
        DROP COLUMN IF EXISTS source_ip,
        DROP COLUMN IF EXISTS action_name,
        DROP COLUMN IF EXISTS module_name,
        DROP COLUMN IF EXISTS operator_user_name;
    `);
  }
}
