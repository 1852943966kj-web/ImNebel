import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AiGenerationTask2026071500030 implements MigrationInterface {
  name = 'AiGenerationTask2026071500030';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS ai_generation_task (
        id BIGSERIAL PRIMARY KEY,
        provider_id BIGINT NOT NULL,
        provider_type VARCHAR(32) NOT NULL,
        provider_config_revision BIGINT NOT NULL CHECK (provider_config_revision > 0),
        model_name VARCHAR(128) NOT NULL,
        semantic_model_id BIGINT NOT NULL,
        semantic_model_version_id BIGINT NOT NULL,
        semantic_model_version_no INTEGER NOT NULL CHECK (semantic_model_version_no > 0),
        semantic_content_fingerprint VARCHAR(80) NOT NULL,
        context_fingerprint VARCHAR(80) NOT NULL,
        context_byte_length INTEGER NOT NULL CHECK (context_byte_length > 0),
        prompt_fingerprint VARCHAR(80) NOT NULL,
        prompt_length INTEGER NOT NULL CHECK (prompt_length BETWEEN 1 AND 20000),
        template_version VARCHAR(32) NOT NULL,
        status VARCHAR(16) NOT NULL DEFAULT 'queued'
          CHECK (status IN ('queued', 'running', 'succeeded', 'failed', 'cancelled')),
        progress_percent INTEGER NOT NULL DEFAULT 0 CHECK (progress_percent BETWEEN 0 AND 100),
        attempt_count INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count BETWEEN 0 AND 3),
        max_attempts INTEGER NOT NULL DEFAULT 3 CHECK (max_attempts BETWEEN 1 AND 3),
        total_timeout_ms INTEGER NOT NULL CHECK (total_timeout_ms BETWEEN 1000 AND 600000),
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
        candidate_bundle JSONB,
        candidate_fingerprint VARCHAR(80),
        created_by BIGINT NOT NULL,
        retry_of_task_id BIGINT,
        created_at TIMESTAMP NOT NULL DEFAULT now(),
        updated_at TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT ai_generation_task_provider_fk
          FOREIGN KEY (provider_id) REFERENCES ai_provider(id) ON DELETE RESTRICT,
        CONSTRAINT ai_generation_task_semantic_version_fk
          FOREIGN KEY (semantic_model_id, semantic_model_version_id)
          REFERENCES semantic_model_version(model_id, id) ON DELETE RESTRICT,
        CONSTRAINT ai_generation_task_retry_fk
          FOREIGN KEY (retry_of_task_id) REFERENCES ai_generation_task(id) ON DELETE RESTRICT,
        CONSTRAINT ai_generation_task_fingerprint_ck CHECK (
          semantic_content_fingerprint ~ '^sha256:[0-9a-f]{64}$'
          AND context_fingerprint ~ '^sha256:[0-9a-f]{64}$'
          AND prompt_fingerprint ~ '^sha256:[0-9a-f]{64}$'
          AND (candidate_fingerprint IS NULL OR candidate_fingerprint ~ '^sha256:[0-9a-f]{64}$')
        ),
        CONSTRAINT ai_generation_task_result_state_ck CHECK (
          (
            status = 'succeeded'
            AND candidate_bundle IS NOT NULL
            AND candidate_fingerprint IS NOT NULL
            AND finished_at IS NOT NULL
            AND progress_percent = 100
            AND error_code IS NULL
            AND error_category IS NULL
            AND error_retryable IS NULL
            AND cancel_requested_at IS NULL
          )
          OR
          (
            status <> 'succeeded'
            AND candidate_bundle IS NULL
            AND candidate_fingerprint IS NULL
          )
        ),
        CONSTRAINT ai_generation_task_terminal_state_ck CHECK (
          (
            status IN ('succeeded', 'failed', 'cancelled')
            AND finished_at IS NOT NULL
          )
          OR
          (
            status IN ('queued', 'running')
            AND finished_at IS NULL
          )
        ),
        CONSTRAINT ai_generation_task_execution_state_ck CHECK (
          (status = 'queued' AND started_at IS NULL AND attempt_count = 0 AND progress_percent = 0)
          OR
          (status = 'running' AND started_at IS NOT NULL AND attempt_count > 0 AND progress_percent BETWEEN 1 AND 99)
          OR
          (status = 'succeeded' AND started_at IS NOT NULL AND attempt_count > 0)
          OR
          (status = 'failed' AND attempt_count >= 0 AND error_code IS NOT NULL)
          OR
          (status = 'cancelled')
        ),
        CONSTRAINT ai_generation_task_attempt_budget_ck CHECK (
          attempt_count <= max_attempts
        ),
        CONSTRAINT ai_generation_task_error_state_ck CHECK (
          status <> 'failed'
          OR (error_code IS NOT NULL AND error_category IS NOT NULL AND error_retryable IS NOT NULL)
        ),
        CONSTRAINT ai_generation_task_candidate_object_ck CHECK (
          candidate_bundle IS NULL
          OR (
            jsonb_typeof(candidate_bundle) = 'object'
            AND candidate_bundle @> '{"schemaVersion": 1}'::jsonb
            AND octet_length(candidate_bundle::text) <= 4194304
          )
        )
      );

      CREATE INDEX IF NOT EXISTS ai_generation_task_status_created_idx
        ON ai_generation_task(status, created_at DESC);
      CREATE INDEX IF NOT EXISTS ai_generation_task_semantic_created_idx
        ON ai_generation_task(semantic_model_version_id, created_at DESC);
      CREATE INDEX IF NOT EXISTS ai_generation_task_creator_created_idx
        ON ai_generation_task(created_by, created_at DESC);
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS ai_generation_task;`);
  }
}
