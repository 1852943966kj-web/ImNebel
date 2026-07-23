import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AiHtmlVersionHistory2026071700010
  implements MigrationInterface
{
  name = 'AiHtmlVersionHistory2026071700010';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE ai_html_asset_version
        ADD COLUMN IF NOT EXISTS source_kind VARCHAR(24),
        ADD COLUMN IF NOT EXISTS local_patch_task_id BIGINT,
        ADD COLUMN IF NOT EXISTS parent_version_id BIGINT,
        ADD COLUMN IF NOT EXISTS diff_summary JSONB;

      UPDATE ai_html_asset_version
      SET source_kind = 'generation'
      WHERE source_kind IS NULL;

      UPDATE ai_html_asset_version
      SET diff_summary = '{}'::jsonb
      WHERE diff_summary IS NULL;

      ALTER TABLE ai_html_asset_version
        ALTER COLUMN source_kind SET NOT NULL,
        ALTER COLUMN diff_summary SET NOT NULL,
        ALTER COLUMN diff_summary SET DEFAULT '{}'::jsonb,
        ALTER COLUMN generation_task_id DROP NOT NULL;

      ALTER TABLE ai_html_asset_version
        DROP CONSTRAINT IF EXISTS ai_html_asset_version_generation_task_id_key;
      DROP INDEX IF EXISTS ai_html_asset_version_task_idx;

      CREATE UNIQUE INDEX IF NOT EXISTS ai_html_asset_version_generation_task_uq
        ON ai_html_asset_version(generation_task_id)
        WHERE generation_task_id IS NOT NULL;
      CREATE UNIQUE INDEX IF NOT EXISTS ai_html_asset_version_local_patch_uq
        ON ai_html_asset_version(local_patch_task_id)
        WHERE local_patch_task_id IS NOT NULL;

      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM pg_constraint
          WHERE conname = 'ai_html_asset_version_source_kind_ck'
            AND conrelid = 'ai_html_asset_version'::regclass
        ) THEN
          ALTER TABLE ai_html_asset_version
            ADD CONSTRAINT ai_html_asset_version_source_kind_ck
            CHECK (source_kind IN ('generation', 'local_patch'));
        END IF;

        IF NOT EXISTS (
          SELECT 1 FROM pg_constraint
          WHERE conname = 'ai_html_asset_version_source_ck'
            AND conrelid = 'ai_html_asset_version'::regclass
        ) THEN
          ALTER TABLE ai_html_asset_version
            ADD CONSTRAINT ai_html_asset_version_source_ck
            CHECK (
              (
                source_kind = 'generation'
                AND generation_task_id IS NOT NULL
                AND local_patch_task_id IS NULL
                AND parent_version_id IS NULL
              )
              OR
              (
                source_kind = 'local_patch'
                AND generation_task_id IS NULL
                AND local_patch_task_id IS NOT NULL
                AND parent_version_id IS NOT NULL
              )
            );
        END IF;

        IF NOT EXISTS (
          SELECT 1 FROM pg_constraint
          WHERE conname = 'ai_html_asset_version_diff_summary_ck'
            AND conrelid = 'ai_html_asset_version'::regclass
        ) THEN
          ALTER TABLE ai_html_asset_version
            ADD CONSTRAINT ai_html_asset_version_diff_summary_ck
            CHECK (
              jsonb_typeof(diff_summary) = 'object'
              AND octet_length(diff_summary::text) <= 262144
            );
        END IF;

        IF NOT EXISTS (
          SELECT 1 FROM pg_constraint
          WHERE conname = 'ai_html_asset_version_parent_fk'
            AND conrelid = 'ai_html_asset_version'::regclass
        ) THEN
          ALTER TABLE ai_html_asset_version
            ADD CONSTRAINT ai_html_asset_version_parent_fk
            FOREIGN KEY (asset_id, parent_version_id)
            REFERENCES ai_html_asset_version(asset_id, id)
            ON DELETE RESTRICT;
        END IF;

        IF NOT EXISTS (
          SELECT 1 FROM pg_constraint
          WHERE conname = 'ai_html_asset_version_local_patch_fk'
            AND conrelid = 'ai_html_asset_version'::regclass
        ) THEN
          ALTER TABLE ai_html_asset_version
            ADD CONSTRAINT ai_html_asset_version_local_patch_fk
            FOREIGN KEY (local_patch_task_id)
            REFERENCES ai_html_local_patch_task(id)
            ON DELETE RESTRICT;
        END IF;
      END $$;

      DROP TRIGGER IF EXISTS ai_html_asset_source_task_guard
        ON ai_html_asset_version;
      DROP TRIGGER IF EXISTS ai_html_asset_version_source_guard
        ON ai_html_asset_version;
      DROP FUNCTION IF EXISTS ensure_ai_html_asset_source_task_valid();

      CREATE OR REPLACE FUNCTION ensure_ai_html_asset_version_source_valid()
      RETURNS TRIGGER AS $$
      DECLARE
        source_task ai_generation_task%ROWTYPE;
        patch_task ai_html_local_patch_task%ROWTYPE;
        parent_asset ai_html_asset%ROWTYPE;
        parent_version ai_html_asset_version%ROWTYPE;
      BEGIN
        SELECT * INTO parent_asset
        FROM ai_html_asset
        WHERE id = NEW.asset_id
        FOR UPDATE;

        IF parent_asset.id IS NULL
          OR parent_asset.status IS DISTINCT FROM 'editable'
          OR parent_asset.semantic_model_id IS DISTINCT FROM NEW.semantic_model_id
          OR parent_asset.semantic_model_version_id IS DISTINCT FROM NEW.semantic_model_version_id
          OR parent_asset.created_by IS DISTINCT FROM NEW.created_by
        THEN
          RAISE EXCEPTION 'AI HTML asset version parent asset is invalid'
            USING ERRCODE = '23514';
        END IF;

        IF NEW.source_kind = 'generation' THEN
          SELECT * INTO source_task
          FROM ai_generation_task
          WHERE id = NEW.generation_task_id
          FOR UPDATE;
          IF source_task.id IS NULL
            OR source_task.status IS DISTINCT FROM 'succeeded'
            OR source_task.candidate_bundle IS NULL
            OR source_task.candidate_fingerprint IS DISTINCT FROM (NEW.fingerprints ->> 'candidate')
            OR source_task.semantic_model_id IS DISTINCT FROM NEW.semantic_model_id
            OR source_task.semantic_model_version_id IS DISTINCT FROM NEW.semantic_model_version_id
            OR source_task.semantic_content_fingerprint IS DISTINCT FROM NEW.semantic_content_fingerprint
            OR source_task.context_fingerprint IS DISTINCT FROM NEW.context_fingerprint
            OR source_task.created_by IS DISTINCT FROM NEW.created_by
          THEN
            RAISE EXCEPTION 'AI HTML asset source task is invalid'
              USING ERRCODE = '23514';
          END IF;
          RETURN NEW;
        END IF;

        IF NEW.source_kind = 'local_patch' THEN
          SELECT * INTO patch_task
          FROM ai_html_local_patch_task
          WHERE id = NEW.local_patch_task_id
          FOR UPDATE;
          SELECT * INTO parent_version
          FROM ai_html_asset_version
          WHERE id = NEW.parent_version_id
            AND asset_id = NEW.asset_id
          FOR SHARE;

          IF patch_task.id IS NULL
            OR parent_version.id IS NULL
            OR parent_asset.current_version_id IS DISTINCT FROM NEW.parent_version_id
            OR patch_task.status IS DISTINCT FROM 'succeeded'
            OR patch_task.patch_proposal IS NULL
            OR patch_task.patch_fingerprint IS NULL
            OR patch_task.asset_id IS DISTINCT FROM NEW.asset_id
            OR patch_task.asset_version_id IS DISTINCT FROM NEW.parent_version_id
            OR patch_task.created_by IS DISTINCT FROM NEW.created_by
            OR patch_task.patch_fingerprint IS DISTINCT FROM (NEW.diff_summary ->> 'patchFingerprint')
            OR patch_task.patch_proposal #>> '{impact,applicable}' IS DISTINCT FROM 'true'
            OR parent_version.fingerprints ->> 'bundle' IS DISTINCT FROM patch_task.patch_proposal #>> '{source,bundleFingerprint}'
            OR parent_version.semantic_model_id IS DISTINCT FROM NEW.semantic_model_id
            OR parent_version.semantic_model_version_id IS DISTINCT FROM NEW.semantic_model_version_id
            OR parent_version.semantic_content_fingerprint IS DISTINCT FROM NEW.semantic_content_fingerprint
            OR parent_version.context_fingerprint IS DISTINCT FROM NEW.context_fingerprint
            OR parent_version.created_by IS DISTINCT FROM NEW.created_by
          THEN
            RAISE EXCEPTION 'AI HTML local patch version source is invalid'
              USING ERRCODE = '23514';
          END IF;
          RETURN NEW;
        END IF;

        RAISE EXCEPTION 'AI HTML asset version source kind is invalid'
          USING ERRCODE = '23514';
      END;
      $$ LANGUAGE plpgsql;

      CREATE TRIGGER ai_html_asset_version_source_guard
        BEFORE INSERT ON ai_html_asset_version
        FOR EACH ROW EXECUTE FUNCTION ensure_ai_html_asset_version_source_valid();
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP TRIGGER IF EXISTS ai_html_asset_version_source_guard
        ON ai_html_asset_version;
      DROP FUNCTION IF EXISTS ensure_ai_html_asset_version_source_valid();

      UPDATE ai_html_asset asset
      SET current_version_id = version.parent_version_id
      FROM ai_html_asset_version version
      WHERE asset.current_version_id = version.id
        AND version.source_kind = 'local_patch'
        AND version.parent_version_id IS NOT NULL;

      DELETE FROM ai_html_asset_version
      WHERE source_kind = 'local_patch';

      ALTER TABLE ai_html_asset_version
        DROP CONSTRAINT IF EXISTS ai_html_asset_version_local_patch_fk,
        DROP CONSTRAINT IF EXISTS ai_html_asset_version_parent_fk,
        DROP CONSTRAINT IF EXISTS ai_html_asset_version_diff_summary_ck,
        DROP CONSTRAINT IF EXISTS ai_html_asset_version_source_ck,
        DROP CONSTRAINT IF EXISTS ai_html_asset_version_source_kind_ck;

      DROP INDEX IF EXISTS ai_html_asset_version_local_patch_uq;
      DROP INDEX IF EXISTS ai_html_asset_version_generation_task_uq;

      ALTER TABLE ai_html_asset_version
        ALTER COLUMN generation_task_id SET NOT NULL,
        DROP COLUMN IF EXISTS diff_summary,
        DROP COLUMN IF EXISTS parent_version_id,
        DROP COLUMN IF EXISTS local_patch_task_id,
        DROP COLUMN IF EXISTS source_kind;

      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM pg_constraint
          WHERE conname = 'ai_html_asset_version_generation_task_id_key'
            AND conrelid = 'ai_html_asset_version'::regclass
        ) THEN
          ALTER TABLE ai_html_asset_version
            ADD CONSTRAINT ai_html_asset_version_generation_task_id_key
            UNIQUE (generation_task_id);
        END IF;
      END $$;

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

      CREATE TRIGGER ai_html_asset_source_task_guard
        BEFORE INSERT ON ai_html_asset_version
        FOR EACH ROW EXECUTE FUNCTION ensure_ai_html_asset_source_task_valid();
    `);
  }
}
