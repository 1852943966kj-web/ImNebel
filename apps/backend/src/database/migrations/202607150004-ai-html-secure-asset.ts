import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AiHtmlSecureAsset2026071500040 implements MigrationInterface {
  name = 'AiHtmlSecureAsset2026071500040';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS ai_html_asset (
        id BIGSERIAL PRIMARY KEY,
        asset_name VARCHAR(128) NOT NULL,
        semantic_model_id BIGINT NOT NULL,
        semantic_model_version_id BIGINT NOT NULL,
        status VARCHAR(16) NOT NULL DEFAULT 'editable'
          CHECK (status IN ('editable', 'archived')),
        current_version_id BIGINT,
        created_by BIGINT NOT NULL,
        updated_by BIGINT NOT NULL,
        created_at TIMESTAMP NOT NULL DEFAULT now(),
        updated_at TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT ai_html_asset_semantic_version_fk
          FOREIGN KEY (semantic_model_id, semantic_model_version_id)
          REFERENCES semantic_model_version(model_id, id) ON DELETE RESTRICT
      );

      CREATE TABLE IF NOT EXISTS ai_html_asset_version (
        id BIGSERIAL PRIMARY KEY,
        asset_id BIGINT NOT NULL,
        version_no INTEGER NOT NULL CHECK (version_no > 0),
        generation_task_id BIGINT NOT NULL UNIQUE,
        semantic_model_id BIGINT NOT NULL,
        semantic_model_version_id BIGINT NOT NULL,
        semantic_content_fingerprint VARCHAR(80) NOT NULL,
        context_fingerprint VARCHAR(80) NOT NULL,
        schema_version INTEGER NOT NULL CHECK (schema_version = 1),
        security_policy_version VARCHAR(64) NOT NULL,
        compiler_version VARCHAR(64) NOT NULL,
        html_content TEXT NOT NULL,
        styles_content TEXT NOT NULL,
        interaction_plan JSONB NOT NULL,
        trusted_runtime TEXT NOT NULL,
        manifest JSONB NOT NULL,
        csp_manifest JSONB NOT NULL,
        fingerprints JSONB NOT NULL,
        validation_summary JSONB NOT NULL,
        created_by BIGINT NOT NULL,
        created_at TIMESTAMP NOT NULL DEFAULT now(),
        UNIQUE (asset_id, version_no),
        UNIQUE (asset_id, id),
        CONSTRAINT ai_html_asset_version_asset_fk
          FOREIGN KEY (asset_id) REFERENCES ai_html_asset(id) ON DELETE CASCADE,
        CONSTRAINT ai_html_asset_version_task_fk
          FOREIGN KEY (generation_task_id) REFERENCES ai_generation_task(id) ON DELETE RESTRICT,
        CONSTRAINT ai_html_asset_version_semantic_fk
          FOREIGN KEY (semantic_model_id, semantic_model_version_id)
          REFERENCES semantic_model_version(model_id, id) ON DELETE RESTRICT,
        CONSTRAINT ai_html_asset_version_json_ck CHECK (
          jsonb_typeof(interaction_plan) = 'object'
          AND jsonb_typeof(manifest) = 'object'
          AND jsonb_typeof(csp_manifest) = 'object'
          AND jsonb_typeof(fingerprints) = 'object'
          AND jsonb_typeof(validation_summary) = 'object'
        ),
        CONSTRAINT ai_html_asset_version_size_ck CHECK (
          octet_length(html_content) <= 2097152
          AND octet_length(styles_content) <= 1048576
          AND octet_length(trusted_runtime) <= 524288
          AND octet_length(interaction_plan::text) <= 524288
          AND octet_length(manifest::text) <= 1048576
          AND octet_length(csp_manifest::text) <= 16384
          AND octet_length(fingerprints::text) <= 16384
          AND octet_length(validation_summary::text) <= 65536
        ),
        CONSTRAINT ai_html_asset_version_policy_ck CHECK ((
          security_policy_version = 'ai-html-security.v1'
          AND compiler_version = 'ai-html-runtime.v1'
          AND manifest #>> '{runtime,mode}' = 'platform_compiled'
          AND manifest #>> '{runtime,compilerVersion}' = compiler_version
          AND jsonb_typeof(manifest -> 'libraries') = 'array'
          AND jsonb_array_length(manifest -> 'libraries') = 0
          AND csp_manifest ->> 'defaultSrc' = 'none'
          AND csp_manifest ->> 'scriptSrc' = 'nonce'
          AND csp_manifest ->> 'scriptSrcAttr' = 'none'
          AND csp_manifest ->> 'styleSrc' = 'inline'
          AND csp_manifest -> 'imageSrc' = '["data", "blob"]'::jsonb
          AND csp_manifest -> 'fontSrc' = '["data"]'::jsonb
          AND csp_manifest -> 'mediaSrc' = '["data", "blob"]'::jsonb
          AND csp_manifest ->> 'connectSrc' = 'none'
          AND csp_manifest ->> 'objectSrc' = 'none'
          AND csp_manifest ->> 'baseUri' = 'none'
          AND csp_manifest ->> 'formAction' = 'none'
          AND csp_manifest ->> 'frameSrc' = 'none'
          AND csp_manifest ->> 'workerSrc' = 'none'
        ) IS TRUE),
        CONSTRAINT ai_html_asset_version_fingerprint_ck CHECK ((
          semantic_content_fingerprint ~ '^sha256:[0-9a-f]{64}$'
          AND context_fingerprint ~ '^sha256:[0-9a-f]{64}$'
          AND
          fingerprints ->> 'candidate' ~ '^sha256:[0-9a-f]{64}$'
          AND fingerprints ->> 'html' ~ '^sha256:[0-9a-f]{64}$'
          AND fingerprints ->> 'styles' ~ '^sha256:[0-9a-f]{64}$'
          AND fingerprints ->> 'interactionPlan' ~ '^sha256:[0-9a-f]{64}$'
          AND fingerprints ->> 'trustedRuntime' ~ '^sha256:[0-9a-f]{64}$'
          AND fingerprints ->> 'manifest' ~ '^sha256:[0-9a-f]{64}$'
          AND fingerprints ->> 'csp' ~ '^sha256:[0-9a-f]{64}$'
          AND fingerprints ->> 'bundle' ~ '^sha256:[0-9a-f]{64}$'
        ) IS TRUE)
      );

      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM pg_constraint
          WHERE conname = 'ai_html_asset_version_asset_id_id_uq'
            AND conrelid = 'ai_html_asset_version'::regclass
        ) THEN
          ALTER TABLE ai_html_asset_version
            ADD CONSTRAINT ai_html_asset_version_asset_id_id_uq UNIQUE (asset_id, id);
        END IF;
      END $$;

      ALTER TABLE ai_html_asset
        ADD CONSTRAINT ai_html_asset_current_version_fk
        FOREIGN KEY (id, current_version_id)
        REFERENCES ai_html_asset_version(asset_id, id)
        ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

      CREATE INDEX IF NOT EXISTS ai_html_asset_semantic_created_idx
        ON ai_html_asset(semantic_model_version_id, created_at DESC);
      CREATE INDEX IF NOT EXISTS ai_html_asset_version_asset_created_idx
        ON ai_html_asset_version(asset_id, created_at DESC);

      CREATE OR REPLACE FUNCTION prevent_ai_html_asset_version_mutation()
      RETURNS TRIGGER AS $$
      BEGIN
        RAISE EXCEPTION 'AI HTML asset versions are immutable'
          USING ERRCODE = '55000';
      END;
      $$ LANGUAGE plpgsql;

      DROP TRIGGER IF EXISTS ai_html_asset_version_immutable_guard
        ON ai_html_asset_version;
      CREATE TRIGGER ai_html_asset_version_immutable_guard
        BEFORE UPDATE OR DELETE ON ai_html_asset_version
        FOR EACH ROW EXECUTE FUNCTION prevent_ai_html_asset_version_mutation();

      CREATE OR REPLACE FUNCTION ensure_ai_html_asset_source_task_valid()
      RETURNS TRIGGER AS $$
      DECLARE
        source_task ai_generation_task%ROWTYPE;
        parent_asset ai_html_asset%ROWTYPE;
      BEGIN
        SELECT * INTO source_task
        FROM ai_generation_task
        WHERE id = NEW.generation_task_id
        FOR UPDATE;
        SELECT * INTO parent_asset
        FROM ai_html_asset
        WHERE id = NEW.asset_id
        FOR UPDATE;
        IF source_task.id IS NULL
          OR parent_asset.id IS NULL
          OR source_task.status IS DISTINCT FROM 'succeeded'
          OR source_task.candidate_bundle IS NULL
          OR source_task.candidate_fingerprint IS DISTINCT FROM (NEW.fingerprints ->> 'candidate')
          OR source_task.semantic_model_id IS DISTINCT FROM NEW.semantic_model_id
          OR source_task.semantic_model_version_id IS DISTINCT FROM NEW.semantic_model_version_id
          OR source_task.semantic_content_fingerprint IS DISTINCT FROM NEW.semantic_content_fingerprint
          OR source_task.context_fingerprint IS DISTINCT FROM NEW.context_fingerprint
          OR source_task.created_by IS DISTINCT FROM NEW.created_by
          OR parent_asset.status IS DISTINCT FROM 'editable'
          OR parent_asset.semantic_model_id IS DISTINCT FROM NEW.semantic_model_id
          OR parent_asset.semantic_model_version_id IS DISTINCT FROM NEW.semantic_model_version_id
          OR parent_asset.created_by IS DISTINCT FROM NEW.created_by
        THEN
          RAISE EXCEPTION 'AI HTML asset source task is invalid'
            USING ERRCODE = '23514';
        END IF;
        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql;

      DROP TRIGGER IF EXISTS ai_html_asset_source_task_guard
        ON ai_html_asset_version;
      CREATE TRIGGER ai_html_asset_source_task_guard
        BEFORE INSERT ON ai_html_asset_version
        FOR EACH ROW EXECUTE FUNCTION ensure_ai_html_asset_source_task_valid();

      CREATE OR REPLACE FUNCTION prevent_ai_html_asset_identity_mutation()
      RETURNS TRIGGER AS $$
      BEGIN
        IF OLD.semantic_model_id IS DISTINCT FROM NEW.semantic_model_id
          OR OLD.semantic_model_version_id IS DISTINCT FROM NEW.semantic_model_version_id
          OR OLD.created_by IS DISTINCT FROM NEW.created_by
        THEN
          RAISE EXCEPTION 'AI HTML asset identity is immutable'
            USING ERRCODE = '55000';
        END IF;
        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql;

      DROP TRIGGER IF EXISTS ai_html_asset_identity_immutable_guard
        ON ai_html_asset;
      CREATE TRIGGER ai_html_asset_identity_immutable_guard
        BEFORE UPDATE OF semantic_model_id, semantic_model_version_id, created_by
        ON ai_html_asset
        FOR EACH ROW EXECUTE FUNCTION prevent_ai_html_asset_identity_mutation();

      CREATE OR REPLACE FUNCTION ensure_ai_html_asset_current_version()
      RETURNS TRIGGER AS $$
      BEGIN
        IF EXISTS (
          SELECT 1
          FROM ai_html_asset
          WHERE id = NEW.id
            AND current_version_id IS NULL
        ) THEN
          RAISE EXCEPTION 'AI HTML asset must have a current version'
            USING ERRCODE = '23514';
        END IF;
        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql;

      DROP TRIGGER IF EXISTS ai_html_asset_current_version_guard
        ON ai_html_asset;
      CREATE CONSTRAINT TRIGGER ai_html_asset_current_version_guard
        AFTER INSERT OR UPDATE OF status, current_version_id ON ai_html_asset
        DEFERRABLE INITIALLY DEFERRED
        FOR EACH ROW EXECUTE FUNCTION ensure_ai_html_asset_current_version();

      CREATE OR REPLACE FUNCTION prevent_promoted_generation_task_mutation()
      RETURNS TRIGGER AS $$
      BEGIN
        IF EXISTS (
          SELECT 1 FROM ai_html_asset_version
          WHERE generation_task_id = OLD.id
        ) THEN
          RAISE EXCEPTION 'Promoted AI generation tasks are immutable'
            USING ERRCODE = '55000';
        END IF;
        RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
      END;
      $$ LANGUAGE plpgsql;

      DROP TRIGGER IF EXISTS ai_generation_task_promoted_guard
        ON ai_generation_task;
      CREATE TRIGGER ai_generation_task_promoted_guard
        BEFORE UPDATE OR DELETE ON ai_generation_task
        FOR EACH ROW EXECUTE FUNCTION prevent_promoted_generation_task_mutation();
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP TRIGGER IF EXISTS ai_html_asset_version_immutable_guard
        ON ai_html_asset_version;
      DROP TRIGGER IF EXISTS ai_html_asset_source_task_guard
        ON ai_html_asset_version;
      DROP TRIGGER IF EXISTS ai_html_asset_identity_immutable_guard
        ON ai_html_asset;
      DROP TRIGGER IF EXISTS ai_html_asset_current_version_guard
        ON ai_html_asset;
      DROP TRIGGER IF EXISTS ai_generation_task_promoted_guard
        ON ai_generation_task;
      DROP FUNCTION IF EXISTS prevent_promoted_generation_task_mutation();
      DROP FUNCTION IF EXISTS ensure_ai_html_asset_current_version();
      DROP FUNCTION IF EXISTS ensure_ai_html_asset_source_task_valid();
      DROP FUNCTION IF EXISTS prevent_ai_html_asset_identity_mutation();
      DROP FUNCTION IF EXISTS prevent_ai_html_asset_version_mutation();
      ALTER TABLE IF EXISTS ai_html_asset
        DROP CONSTRAINT IF EXISTS ai_html_asset_current_version_fk;
      DROP TABLE IF EXISTS ai_html_asset_version;
      DROP TABLE IF EXISTS ai_html_asset;
    `);
  }
}
