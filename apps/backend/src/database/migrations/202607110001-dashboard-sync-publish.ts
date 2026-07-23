import type { MigrationInterface, QueryRunner } from 'typeorm';

export class DashboardSyncPublish2026071100010 implements MigrationInterface {
  name = 'DashboardSyncPublish2026071100010';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS dashboard_revision_state (
        id BIGSERIAL PRIMARY KEY, dashboard_id BIGINT NOT NULL UNIQUE,
        config_revision BIGINT NOT NULL DEFAULT 1, journal_revision BIGINT NOT NULL DEFAULT 0,
        journal_floor_revision BIGINT NOT NULL DEFAULT 0, analysis_set_fingerprint VARCHAR(128) NOT NULL DEFAULT '',
        data_revision BIGINT NOT NULL DEFAULT 0, created_at TIMESTAMP NOT NULL DEFAULT now(), updated_at TIMESTAMP NOT NULL DEFAULT now()
      );
      CREATE TABLE IF NOT EXISTS dashboard_component_revision (
        id BIGSERIAL PRIMARY KEY, dashboard_id BIGINT NOT NULL, component_id VARCHAR(128) NOT NULL,
        definition_revision BIGINT NOT NULL DEFAULT 0, data_dependency_revision BIGINT NOT NULL DEFAULT 0,
        definition_fingerprint VARCHAR(128) NOT NULL DEFAULT '', created_at TIMESTAMP NOT NULL DEFAULT now(), updated_at TIMESTAMP NOT NULL DEFAULT now(),
        UNIQUE (dashboard_id, component_id)
      );
      CREATE TABLE IF NOT EXISTS dashboard_component_dependency (
        id BIGSERIAL PRIMARY KEY, dashboard_id BIGINT NOT NULL, component_id VARCHAR(128) NOT NULL,
        analysis_table_id BIGINT, input_node_id VARCHAR(128), dataset_id BIGINT,
        upstream_node_ids JSONB NOT NULL DEFAULT '[]', upstream_fingerprints JSONB NOT NULL DEFAULT '{}',
        created_at TIMESTAMP NOT NULL DEFAULT now(), updated_at TIMESTAMP NOT NULL DEFAULT now(),
        UNIQUE NULLS NOT DISTINCT (dashboard_id, component_id, analysis_table_id, input_node_id, dataset_id)
      );
      CREATE TABLE IF NOT EXISTS dashboard_change_journal (
        id BIGSERIAL PRIMARY KEY, dashboard_id BIGINT NOT NULL, journal_revision BIGINT NOT NULL,
        component_id VARCHAR(128), kind VARCHAR(64) NOT NULL, definition_changed BOOLEAN NOT NULL DEFAULT false,
        data_changed BOOLEAN NOT NULL DEFAULT false, removed BOOLEAN NOT NULL DEFAULT false,
        requires_config_reload BOOLEAN NOT NULL DEFAULT false, payload JSONB NOT NULL DEFAULT '{}',
        created_at TIMESTAMP NOT NULL DEFAULT now(), updated_at TIMESTAMP NOT NULL DEFAULT now(),
        UNIQUE (dashboard_id, journal_revision)
      );
      CREATE TABLE IF NOT EXISTS dashboard_definition_resolution (
        id BIGSERIAL PRIMARY KEY, dashboard_id BIGINT NOT NULL, component_id VARCHAR(128) NOT NULL,
        resolved_definition JSONB, last_good_definition JSONB, source_revision BIGINT NOT NULL DEFAULT 0,
        source_fingerprint VARCHAR(128) NOT NULL DEFAULT '', status VARCHAR(32) NOT NULL DEFAULT 'unresolved',
        issues JSONB NOT NULL DEFAULT '[]', available_filter_fields JSONB NOT NULL DEFAULT '[]', last_success_at TIMESTAMP,
        created_at TIMESTAMP NOT NULL DEFAULT now(), updated_at TIMESTAMP NOT NULL DEFAULT now(),
        UNIQUE (dashboard_id, component_id)
      );
      CREATE TABLE IF NOT EXISTS dataset_revision (
        id BIGSERIAL PRIMARY KEY, dataset_id BIGINT NOT NULL UNIQUE, data_revision BIGINT NOT NULL DEFAULT 0,
        created_at TIMESTAMP NOT NULL DEFAULT now(), updated_at TIMESTAMP NOT NULL DEFAULT now()
      );
      CREATE TABLE IF NOT EXISTS permission_revision (
        id BIGSERIAL PRIMARY KEY, scope_key VARCHAR(128) NOT NULL UNIQUE DEFAULT 'global', permission_revision BIGINT NOT NULL DEFAULT 0,
        created_at TIMESTAMP NOT NULL DEFAULT now(), updated_at TIMESTAMP NOT NULL DEFAULT now()
      );
      CREATE TABLE IF NOT EXISTS dashboard_publish_bundle (
        id BIGSERIAL PRIMARY KEY, dashboard_id BIGINT NOT NULL, publish_revision BIGINT NOT NULL,
        bundle_json JSONB NOT NULL, theme_fingerprint VARCHAR(128) NOT NULL,
        created_at TIMESTAMP NOT NULL DEFAULT now(), updated_at TIMESTAMP NOT NULL DEFAULT now(),
        UNIQUE (dashboard_id, publish_revision)
      );
      DO $$
      BEGIN
        IF to_regclass(format('%I.%I', current_schema(), 'pub_dashboard_publish')) IS NOT NULL THEN
          ALTER TABLE pub_dashboard_publish ADD COLUMN IF NOT EXISTS active_publish_revision BIGINT;
        END IF;
        IF to_regclass(format('%I.%I', current_schema(), 'bi_dashboard')) IS NOT NULL THEN
          INSERT INTO dashboard_revision_state (dashboard_id, config_revision)
          SELECT id, 1 FROM bi_dashboard ON CONFLICT (dashboard_id) DO NOTHING;
        END IF;
      END $$;
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DO $$
      BEGIN
        IF to_regclass(format('%I.%I', current_schema(), 'pub_dashboard_publish')) IS NOT NULL THEN
          ALTER TABLE pub_dashboard_publish DROP COLUMN IF EXISTS active_publish_revision;
        END IF;
      END $$;
    `);
    for (const table of [
      'dashboard_publish_bundle', 'permission_revision', 'dataset_revision', 'dashboard_definition_resolution',
      'dashboard_change_journal', 'dashboard_component_dependency', 'dashboard_component_revision', 'dashboard_revision_state',
    ]) await queryRunner.query(`DROP TABLE IF EXISTS ${table}`);
  }
}
