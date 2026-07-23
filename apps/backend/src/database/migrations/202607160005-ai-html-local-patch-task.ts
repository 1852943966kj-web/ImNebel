import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AiHtmlLocalPatchTask2026071600050 implements MigrationInterface {
  name = 'AiHtmlLocalPatchTask2026071600050';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS ai_html_local_patch_task (
        id BIGSERIAL PRIMARY KEY,
        asset_id BIGINT NOT NULL,
        asset_version_id BIGINT NOT NULL,
        provider_id BIGINT NOT NULL,
        provider_config_revision BIGINT NOT NULL CHECK (provider_config_revision > 0),
        model_name VARCHAR(128) NOT NULL,
        block_id VARCHAR(128) NOT NULL,
        node_id VARCHAR(384),
        bundle_fingerprint VARCHAR(80) NOT NULL,
        edit_index_fingerprint VARCHAR(80) NOT NULL,
        context_fingerprint VARCHAR(80) NOT NULL,
        context_byte_length INTEGER NOT NULL CHECK (
          context_byte_length > 0 AND context_byte_length <= 262144
        ),
        prompt_fingerprint VARCHAR(80) NOT NULL,
        prompt_length INTEGER NOT NULL CHECK (prompt_length BETWEEN 1 AND 4000),
        template_version VARCHAR(64) NOT NULL,
        status VARCHAR(16) NOT NULL DEFAULT 'queued'
          CHECK (status IN ('queued', 'running', 'succeeded', 'failed', 'cancelled')),
        progress_percent INTEGER NOT NULL DEFAULT 0
          CHECK (progress_percent BETWEEN 0 AND 100),
        total_timeout_ms INTEGER NOT NULL
          CHECK (total_timeout_ms BETWEEN 1000 AND 600000),
        cancel_requested_at TIMESTAMP,
        started_at TIMESTAMP,
        finished_at TIMESTAMP,
        error_code VARCHAR(96),
        error_category VARCHAR(32),
        error_retryable BOOLEAN,
        provider_request_id VARCHAR(64),
        finish_reason VARCHAR(64),
        prompt_tokens INTEGER NOT NULL DEFAULT 0 CHECK (prompt_tokens >= 0),
        completion_tokens INTEGER NOT NULL DEFAULT 0 CHECK (completion_tokens >= 0),
        total_tokens INTEGER NOT NULL DEFAULT 0 CHECK (total_tokens >= 0),
        provider_latency_ms INTEGER CHECK (provider_latency_ms >= 0),
        total_latency_ms INTEGER CHECK (total_latency_ms >= 0),
        patch_proposal JSONB,
        patch_fingerprint VARCHAR(80),
        created_by BIGINT NOT NULL,
        created_at TIMESTAMP NOT NULL DEFAULT now(),
        updated_at TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT ai_html_patch_asset_version_fk
          FOREIGN KEY (asset_id, asset_version_id)
          REFERENCES ai_html_asset_version(asset_id, id) ON DELETE RESTRICT,
        CONSTRAINT ai_html_patch_provider_fk
          FOREIGN KEY (provider_id) REFERENCES ai_provider(id) ON DELETE RESTRICT,
        CONSTRAINT ai_html_patch_safe_identity_ck CHECK (
          block_id ~ '^[A-Za-z][A-Za-z0-9_-]{0,127}$'
          AND (
            node_id IS NULL
            OR node_id ~ '^(block|edit):[A-Za-z][A-Za-z0-9_:-]*$'
          )
          AND bundle_fingerprint ~ '^sha256:[0-9a-f]{64}$'
          AND edit_index_fingerprint ~ '^sha256:[0-9a-f]{64}$'
          AND context_fingerprint ~ '^sha256:[0-9a-f]{64}$'
          AND prompt_fingerprint ~ '^sha256:[0-9a-f]{64}$'
          AND (
            patch_fingerprint IS NULL
            OR patch_fingerprint ~ '^sha256:[0-9a-f]{64}$'
          )
        ),
        CONSTRAINT ai_html_patch_proposal_object_ck CHECK (
          patch_proposal IS NULL
          OR (
            jsonb_typeof(patch_proposal) = 'object'
            AND patch_proposal @> '{"schemaVersion": 1, "mode": "local_patch_proposal", "publishable": false}'::jsonb
            AND octet_length(patch_proposal::text) <= 262144
          )
        ),
        CONSTRAINT ai_html_patch_result_state_ck CHECK (
          (
            status = 'succeeded'
            AND progress_percent = 100
            AND patch_proposal IS NOT NULL
            AND patch_fingerprint IS NOT NULL
            AND error_code IS NULL
            AND error_category IS NULL
            AND error_retryable IS NULL
            AND cancel_requested_at IS NULL
          )
          OR
          (
            status <> 'succeeded'
            AND patch_proposal IS NULL
            AND patch_fingerprint IS NULL
          )
        ),
        CONSTRAINT ai_html_patch_error_state_ck CHECK (
          (
            status = 'failed'
            AND error_code IS NOT NULL
            AND error_category IS NOT NULL
            AND error_retryable IS NOT NULL
          )
          OR
          (status <> 'failed' AND error_code IS NULL AND error_category IS NULL AND error_retryable IS NULL)
        ),
        CONSTRAINT ai_html_patch_execution_state_ck CHECK (
          (status = 'queued' AND progress_percent = 0 AND started_at IS NULL AND finished_at IS NULL)
          OR
          (status = 'running' AND progress_percent BETWEEN 1 AND 99 AND started_at IS NOT NULL AND finished_at IS NULL)
          OR
          (status IN ('succeeded', 'failed', 'cancelled') AND finished_at IS NOT NULL)
        )
      );

      CREATE INDEX IF NOT EXISTS ai_html_patch_asset_created_idx
        ON ai_html_local_patch_task(asset_id, created_at DESC);
      CREATE INDEX IF NOT EXISTS ai_html_patch_creator_created_idx
        ON ai_html_local_patch_task(created_by, created_at DESC);
      CREATE INDEX IF NOT EXISTS ai_html_patch_status_created_idx
        ON ai_html_local_patch_task(status, created_at DESC);

      CREATE OR REPLACE FUNCTION ensure_ai_html_local_patch_source_valid()
      RETURNS TRIGGER AS $$
      DECLARE
        source_asset ai_html_asset%ROWTYPE;
        source_version ai_html_asset_version%ROWTYPE;
      BEGIN
        SELECT * INTO source_asset
        FROM ai_html_asset
        WHERE id = NEW.asset_id
        FOR SHARE;
        SELECT * INTO source_version
        FROM ai_html_asset_version
        WHERE id = NEW.asset_version_id
          AND asset_id = NEW.asset_id
        FOR SHARE;
        IF source_asset.id IS NULL
          OR source_version.id IS NULL
          OR source_asset.status IS DISTINCT FROM 'editable'
          OR source_asset.current_version_id IS DISTINCT FROM NEW.asset_version_id
          OR source_asset.created_by IS DISTINCT FROM NEW.created_by
          OR source_version.created_by IS DISTINCT FROM NEW.created_by
          OR source_version.fingerprints ->> 'bundle' IS DISTINCT FROM NEW.bundle_fingerprint
        THEN
          RAISE EXCEPTION 'AI HTML local patch source is invalid'
            USING ERRCODE = '23514';
        END IF;
        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql;

      DROP TRIGGER IF EXISTS ai_html_local_patch_source_guard
        ON ai_html_local_patch_task;
      CREATE TRIGGER ai_html_local_patch_source_guard
        BEFORE INSERT ON ai_html_local_patch_task
        FOR EACH ROW EXECUTE FUNCTION ensure_ai_html_local_patch_source_valid();
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP TRIGGER IF EXISTS ai_html_local_patch_source_guard
        ON ai_html_local_patch_task;
      DROP FUNCTION IF EXISTS ensure_ai_html_local_patch_source_valid();
      DROP TABLE IF EXISTS ai_html_local_patch_task;
    `);
  }
}
