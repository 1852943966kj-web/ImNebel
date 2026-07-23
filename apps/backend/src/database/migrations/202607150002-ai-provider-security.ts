import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AiProviderSecurity2026071500020 implements MigrationInterface {
  name = 'AiProviderSecurity2026071500020';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS ai_provider (
        id BIGSERIAL PRIMARY KEY,
        provider_code VARCHAR(64) NOT NULL UNIQUE,
        provider_name VARCHAR(128) NOT NULL,
        description VARCHAR(512),
        provider_type VARCHAR(32) NOT NULL DEFAULT 'openai_compatible'
          CHECK (provider_type IN ('openai_compatible')),
        base_url VARCHAR(2048) NOT NULL,
        api_path VARCHAR(512) NOT NULL DEFAULT '/chat/completions',
        default_model VARCHAR(128) NOT NULL,
        auth_type VARCHAR(32) NOT NULL DEFAULT 'bearer'
          CHECK (auth_type IN ('bearer', 'api_key_header')),
        auth_header_name VARCHAR(64),
        custom_headers JSONB NOT NULL DEFAULT '{}'::jsonb,
        status VARCHAR(16) NOT NULL DEFAULT 'inactive'
          CHECK (status IN ('active', 'inactive')),
        health_status VARCHAR(16) NOT NULL DEFAULT 'untested'
          CHECK (health_status IN ('untested', 'healthy', 'unhealthy')),
        is_default BOOLEAN NOT NULL DEFAULT false,
        current_secret_version_id BIGINT,
        config_revision BIGINT NOT NULL DEFAULT 1 CHECK (config_revision > 0),
        request_timeout_ms INTEGER NOT NULL DEFAULT 30000
          CHECK (request_timeout_ms BETWEEN 1000 AND 120000),
        max_response_bytes INTEGER NOT NULL DEFAULT 8388608
          CHECK (max_response_bytes BETWEEN 1024 AND 16777216),
        requests_per_minute INTEGER NOT NULL DEFAULT 60
          CHECK (requests_per_minute BETWEEN 1 AND 10000),
        max_concurrency INTEGER NOT NULL DEFAULT 4
          CHECK (max_concurrency BETWEEN 1 AND 100),
        temperature DOUBLE PRECISION NOT NULL DEFAULT 0.2
          CHECK (temperature BETWEEN 0 AND 2),
        max_output_tokens INTEGER NOT NULL DEFAULT 8192
          CHECK (max_output_tokens BETWEEN 1 AND 65536),
        last_health_checked_at TIMESTAMP,
        last_health_latency_ms INTEGER CHECK (last_health_latency_ms >= 0),
        created_by BIGINT NOT NULL,
        updated_by BIGINT NOT NULL,
        created_at TIMESTAMP NOT NULL DEFAULT now(),
        updated_at TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT ai_provider_custom_headers_object_ck
          CHECK (jsonb_typeof(custom_headers) = 'object'),
        CONSTRAINT ai_provider_callable_state_ck CHECK (
          status <> 'active'
          OR (health_status = 'healthy' AND current_secret_version_id IS NOT NULL)
        ),
        CONSTRAINT ai_provider_default_state_ck CHECK (
          NOT is_default OR status = 'active'
        ),
        CONSTRAINT ai_provider_auth_header_ck CHECK (
          (auth_type = 'bearer' AND auth_header_name IS NULL)
          OR
          (auth_type = 'api_key_header' AND auth_header_name IN ('api-key', 'x-api-key'))
        )
      );

      CREATE TABLE IF NOT EXISTS ai_provider_secret_version (
        id BIGSERIAL PRIMARY KEY,
        provider_id BIGINT NOT NULL,
        version_no INTEGER NOT NULL CHECK (version_no > 0),
        secret_payload JSONB NOT NULL,
        status VARCHAR(16) NOT NULL DEFAULT 'active'
          CHECK (status IN ('active', 'retired')),
        created_by BIGINT NOT NULL,
        activated_at TIMESTAMP NOT NULL DEFAULT now(),
        retired_at TIMESTAMP,
        created_at TIMESTAMP NOT NULL DEFAULT now(),
        updated_at TIMESTAMP NOT NULL DEFAULT now(),
        UNIQUE (provider_id, version_no),
        UNIQUE (provider_id, id),
        CONSTRAINT ai_provider_secret_provider_fk
          FOREIGN KEY (provider_id) REFERENCES ai_provider(id) ON DELETE CASCADE,
        CONSTRAINT ai_provider_secret_state_ck CHECK (
          (status = 'active' AND retired_at IS NULL)
          OR (status = 'retired' AND retired_at IS NOT NULL)
        ),
        CONSTRAINT ai_provider_secret_envelope_ck CHECK (
          jsonb_typeof(secret_payload) = 'object'
          AND jsonb_typeof(secret_payload -> 'apiKey') = 'object'
          AND secret_payload -> 'apiKey' -> '__biSecret' ->> 'format' = 'bi.secret.v1'
        )
      );

      CREATE TABLE IF NOT EXISTS ai_provider_health_log (
        id BIGSERIAL PRIMARY KEY,
        provider_id BIGINT NOT NULL,
        secret_version_id BIGINT NOT NULL,
        config_revision BIGINT NOT NULL CHECK (config_revision > 0),
        health_status VARCHAR(16) NOT NULL
          CHECK (health_status IN ('healthy', 'unhealthy')),
        error_code VARCHAR(64),
        http_status INTEGER,
        latency_ms INTEGER NOT NULL CHECK (latency_ms >= 0),
        diagnostic_json JSONB NOT NULL DEFAULT '{}'::jsonb,
        checked_by BIGINT,
        created_at TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT ai_provider_health_provider_fk
          FOREIGN KEY (provider_id) REFERENCES ai_provider(id) ON DELETE CASCADE,
        CONSTRAINT ai_provider_health_secret_fk
          FOREIGN KEY (provider_id, secret_version_id)
          REFERENCES ai_provider_secret_version(provider_id, id) ON DELETE RESTRICT
      );

      CREATE TABLE IF NOT EXISTS ai_provider_usage_log (
        id BIGSERIAL PRIMARY KEY,
        provider_id BIGINT NOT NULL,
        secret_version_id BIGINT NOT NULL,
        config_revision BIGINT NOT NULL CHECK (config_revision > 0),
        request_id VARCHAR(64) NOT NULL,
        operation VARCHAR(32) NOT NULL,
        model_name VARCHAR(128) NOT NULL,
        request_status VARCHAR(16) NOT NULL
          CHECK (request_status IN ('success', 'error')),
        http_status INTEGER,
        error_code VARCHAR(64),
        prompt_tokens INTEGER NOT NULL DEFAULT 0 CHECK (prompt_tokens >= 0),
        completion_tokens INTEGER NOT NULL DEFAULT 0 CHECK (completion_tokens >= 0),
        total_tokens INTEGER NOT NULL DEFAULT 0 CHECK (total_tokens >= 0),
        latency_ms INTEGER NOT NULL CHECK (latency_ms >= 0),
        actor_id BIGINT,
        created_at TIMESTAMP NOT NULL DEFAULT now(),
        UNIQUE (request_id),
        CONSTRAINT ai_provider_usage_provider_fk
          FOREIGN KEY (provider_id) REFERENCES ai_provider(id) ON DELETE CASCADE,
        CONSTRAINT ai_provider_usage_secret_fk
          FOREIGN KEY (provider_id, secret_version_id)
          REFERENCES ai_provider_secret_version(provider_id, id) ON DELETE RESTRICT
      );

      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM pg_constraint
          WHERE conname = 'ai_provider_secret_provider_id_id_uq'
            AND conrelid = 'ai_provider_secret_version'::regclass
        ) THEN
          ALTER TABLE ai_provider_secret_version
            ADD CONSTRAINT ai_provider_secret_provider_id_id_uq UNIQUE (provider_id, id);
        END IF;
      END $$;

      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1
          FROM pg_constraint
          WHERE conname = 'ai_provider_current_secret_fk'
            AND conrelid = 'ai_provider'::regclass
        ) THEN
          ALTER TABLE ai_provider
            ADD CONSTRAINT ai_provider_current_secret_fk
            FOREIGN KEY (id, current_secret_version_id)
            REFERENCES ai_provider_secret_version(provider_id, id)
            ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED;
        END IF;
      END $$;

      CREATE UNIQUE INDEX IF NOT EXISTS ai_provider_active_secret_idx
        ON ai_provider_secret_version(provider_id) WHERE status = 'active';
      CREATE UNIQUE INDEX IF NOT EXISTS ai_provider_single_default_idx
        ON ai_provider(is_default) WHERE is_default = true;
      CREATE INDEX IF NOT EXISTS ai_provider_health_created_idx
        ON ai_provider_health_log(provider_id, created_at DESC);
      CREATE INDEX IF NOT EXISTS ai_provider_usage_created_idx
        ON ai_provider_usage_log(provider_id, created_at DESC);

      CREATE OR REPLACE FUNCTION ensure_ai_provider_current_secret_active()
      RETURNS TRIGGER AS $$
      BEGIN
        IF NEW.current_secret_version_id IS NOT NULL AND NOT EXISTS (
          SELECT 1
          FROM ai_provider_secret_version
          WHERE id = NEW.current_secret_version_id
            AND provider_id = NEW.id
            AND status = 'active'
        ) THEN
          RAISE EXCEPTION 'AI Provider current secret must be active'
            USING ERRCODE = '23514';
        END IF;
        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql;

      DROP TRIGGER IF EXISTS ai_provider_current_secret_guard ON ai_provider;
      CREATE CONSTRAINT TRIGGER ai_provider_current_secret_guard
        AFTER INSERT OR UPDATE OF current_secret_version_id ON ai_provider
        DEFERRABLE INITIALLY DEFERRED
        FOR EACH ROW EXECUTE FUNCTION ensure_ai_provider_current_secret_active();

      CREATE OR REPLACE FUNCTION prevent_ai_provider_current_secret_retirement()
      RETURNS TRIGGER AS $$
      DECLARE
        affected_secret_id BIGINT;
        affected_provider_id BIGINT;
      BEGIN
        affected_secret_id := OLD.id;
        affected_provider_id := OLD.provider_id;
        IF EXISTS (
          SELECT 1
          FROM ai_provider
          WHERE id = affected_provider_id
            AND current_secret_version_id = affected_secret_id
        ) AND NOT EXISTS (
          SELECT 1
          FROM ai_provider_secret_version
          WHERE id = affected_secret_id
            AND provider_id = affected_provider_id
            AND status = 'active'
        ) THEN
          RAISE EXCEPTION 'AI Provider current secret cannot be retired'
            USING ERRCODE = '23514';
        END IF;
        RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
      END;
      $$ LANGUAGE plpgsql;

      DROP TRIGGER IF EXISTS ai_provider_secret_retirement_guard
        ON ai_provider_secret_version;
      CREATE CONSTRAINT TRIGGER ai_provider_secret_retirement_guard
        AFTER UPDATE OF status OR DELETE ON ai_provider_secret_version
        DEFERRABLE INITIALLY DEFERRED
        FOR EACH ROW
        EXECUTE FUNCTION prevent_ai_provider_current_secret_retirement();
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP TRIGGER IF EXISTS ai_provider_secret_retirement_guard
        ON ai_provider_secret_version;
      DROP TRIGGER IF EXISTS ai_provider_current_secret_guard ON ai_provider;
      DROP FUNCTION IF EXISTS prevent_ai_provider_current_secret_retirement();
      DROP FUNCTION IF EXISTS ensure_ai_provider_current_secret_active();
      ALTER TABLE IF EXISTS ai_provider
        DROP CONSTRAINT IF EXISTS ai_provider_current_secret_fk;
      DROP TABLE IF EXISTS ai_provider_usage_log;
      DROP TABLE IF EXISTS ai_provider_health_log;
      DROP TABLE IF EXISTS ai_provider_secret_version;
      DROP TABLE IF EXISTS ai_provider;
    `);
  }
}
