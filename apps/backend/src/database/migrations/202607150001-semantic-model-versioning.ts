import type { MigrationInterface, QueryRunner } from 'typeorm';

export class SemanticModelVersioning2026071500010 implements MigrationInterface {
  name = 'SemanticModelVersioning2026071500010';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS semantic_model (
        id BIGSERIAL PRIMARY KEY,
        model_code VARCHAR(64) NOT NULL UNIQUE,
        model_name VARCHAR(128) NOT NULL,
        description VARCHAR(512),
        status VARCHAR(16) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
        current_published_version_id BIGINT,
        created_by BIGINT NOT NULL,
        updated_by BIGINT NOT NULL,
        created_at TIMESTAMP NOT NULL DEFAULT now(),
        updated_at TIMESTAMP NOT NULL DEFAULT now()
      );

      CREATE TABLE IF NOT EXISTS semantic_model_version (
        id BIGSERIAL PRIMARY KEY,
        model_id BIGINT NOT NULL,
        version_no INTEGER NOT NULL CHECK (version_no > 0),
        status VARCHAR(16) NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published')),
        source_version_id BIGINT,
        definition_revision BIGINT NOT NULL DEFAULT 0 CHECK (definition_revision >= 0),
        content_fingerprint VARCHAR(80),
        validation_snapshot JSONB NOT NULL DEFAULT '[]'::jsonb,
        created_by BIGINT NOT NULL,
        updated_by BIGINT NOT NULL,
        published_by BIGINT,
        published_at TIMESTAMP,
        created_at TIMESTAMP NOT NULL DEFAULT now(),
        updated_at TIMESTAMP NOT NULL DEFAULT now(),
        UNIQUE (model_id, version_no),
        UNIQUE (model_id, id),
        CONSTRAINT semantic_model_version_model_fk
          FOREIGN KEY (model_id) REFERENCES semantic_model(id) ON DELETE CASCADE,
        CONSTRAINT semantic_model_version_source_fk
          FOREIGN KEY (model_id, source_version_id)
          REFERENCES semantic_model_version(model_id, id) ON DELETE RESTRICT,
        CONSTRAINT semantic_model_version_publish_state_ck CHECK (
          (status = 'draft' AND published_by IS NULL AND published_at IS NULL)
          OR
          (status = 'published' AND published_by IS NOT NULL AND published_at IS NOT NULL AND content_fingerprint IS NOT NULL)
        )
      );

      CREATE TABLE IF NOT EXISTS semantic_model_table (
        id BIGSERIAL PRIMARY KEY,
        version_id BIGINT NOT NULL,
        table_code VARCHAR(64) NOT NULL,
        table_name VARCHAR(128) NOT NULL,
        source_id BIGINT NOT NULL,
        schema_name VARCHAR(128),
        physical_table_name VARCHAR(128) NOT NULL,
        table_alias VARCHAR(64) NOT NULL,
        description VARCHAR(512),
        sort_no INTEGER NOT NULL DEFAULT 0,
        created_at TIMESTAMP NOT NULL DEFAULT now(),
        updated_at TIMESTAMP NOT NULL DEFAULT now(),
        UNIQUE (version_id, table_code),
        UNIQUE (version_id, table_alias),
        UNIQUE (version_id, id),
        CONSTRAINT semantic_model_table_version_fk
          FOREIGN KEY (version_id) REFERENCES semantic_model_version(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS semantic_model_field (
        id BIGSERIAL PRIMARY KEY,
        version_id BIGINT NOT NULL,
        table_id BIGINT NOT NULL,
        field_code VARCHAR(128) NOT NULL,
        field_name VARCHAR(128) NOT NULL,
        physical_field_name VARCHAR(128) NOT NULL,
        data_type VARCHAR(64) NOT NULL,
        semantic_role VARCHAR(16) NOT NULL CHECK (semantic_role IN ('dimension', 'measure', 'attribute')),
        is_visible BOOLEAN NOT NULL DEFAULT true,
        is_nullable BOOLEAN NOT NULL DEFAULT true,
        is_primary_key BOOLEAN NOT NULL DEFAULT false,
        is_rls_candidate BOOLEAN NOT NULL DEFAULT false,
        sensitive_tag VARCHAR(64),
        default_aggregation VARCHAR(32),
        display_format VARCHAR(64),
        description VARCHAR(512),
        sort_no INTEGER NOT NULL DEFAULT 0,
        created_at TIMESTAMP NOT NULL DEFAULT now(),
        updated_at TIMESTAMP NOT NULL DEFAULT now(),
        UNIQUE (version_id, field_code),
        UNIQUE (table_id, physical_field_name),
        CONSTRAINT semantic_model_field_table_fk
          FOREIGN KEY (version_id, table_id)
          REFERENCES semantic_model_table(version_id, id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS semantic_model_relationship (
        id BIGSERIAL PRIMARY KEY,
        version_id BIGINT NOT NULL,
        relationship_code VARCHAR(64) NOT NULL,
        relationship_name VARCHAR(128) NOT NULL,
        left_table_id BIGINT NOT NULL,
        right_table_id BIGINT NOT NULL,
        join_type VARCHAR(16) NOT NULL CHECK (join_type IN ('inner', 'left', 'right', 'full')),
        cardinality VARCHAR(32) NOT NULL CHECK (cardinality IN ('one_to_one', 'one_to_many', 'many_to_one', 'many_to_many')),
        join_conditions JSONB NOT NULL DEFAULT '[]'::jsonb,
        description VARCHAR(512),
        sort_no INTEGER NOT NULL DEFAULT 0,
        created_at TIMESTAMP NOT NULL DEFAULT now(),
        updated_at TIMESTAMP NOT NULL DEFAULT now(),
        UNIQUE (version_id, relationship_code),
        CONSTRAINT semantic_model_relationship_distinct_tables_ck CHECK (left_table_id <> right_table_id),
        CONSTRAINT semantic_model_relationship_left_table_fk
          FOREIGN KEY (version_id, left_table_id)
          REFERENCES semantic_model_table(version_id, id) ON DELETE RESTRICT,
        CONSTRAINT semantic_model_relationship_right_table_fk
          FOREIGN KEY (version_id, right_table_id)
          REFERENCES semantic_model_table(version_id, id) ON DELETE RESTRICT
      );

      CREATE TABLE IF NOT EXISTS semantic_model_metric (
        id BIGSERIAL PRIMARY KEY,
        version_id BIGINT NOT NULL,
        metric_code VARCHAR(128) NOT NULL,
        metric_name VARCHAR(128) NOT NULL,
        expression TEXT NOT NULL,
        field_dependencies JSONB NOT NULL DEFAULT '[]'::jsonb,
        metric_dependencies JSONB NOT NULL DEFAULT '[]'::jsonb,
        display_format VARCHAR(64),
        description VARCHAR(512),
        is_authoritative BOOLEAN NOT NULL DEFAULT false,
        sort_no INTEGER NOT NULL DEFAULT 0,
        created_at TIMESTAMP NOT NULL DEFAULT now(),
        updated_at TIMESTAMP NOT NULL DEFAULT now(),
        UNIQUE (version_id, metric_code),
        CONSTRAINT semantic_model_metric_version_fk
          FOREIGN KEY (version_id) REFERENCES semantic_model_version(id) ON DELETE CASCADE
      );

      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM pg_constraint
          WHERE conname = 'semantic_model_version_model_id_id_uq'
            AND conrelid = 'semantic_model_version'::regclass
        ) THEN
          ALTER TABLE semantic_model_version
            ADD CONSTRAINT semantic_model_version_model_id_id_uq UNIQUE (model_id, id);
        END IF;
        IF NOT EXISTS (
          SELECT 1 FROM pg_constraint
          WHERE conname = 'semantic_model_table_version_id_id_uq'
            AND conrelid = 'semantic_model_table'::regclass
        ) THEN
          ALTER TABLE semantic_model_table
            ADD CONSTRAINT semantic_model_table_version_id_id_uq UNIQUE (version_id, id);
        END IF;
      END $$;

      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1
          FROM pg_constraint
          WHERE conname = 'semantic_model_current_published_version_fk'
            AND conrelid = 'semantic_model'::regclass
        ) THEN
          ALTER TABLE semantic_model
            ADD CONSTRAINT semantic_model_current_published_version_fk
            FOREIGN KEY (id, current_published_version_id)
            REFERENCES semantic_model_version(model_id, id) ON DELETE RESTRICT;
        END IF;
      END $$;

      CREATE INDEX IF NOT EXISTS semantic_model_version_model_idx ON semantic_model_version(model_id);
      CREATE INDEX IF NOT EXISTS semantic_model_table_version_idx ON semantic_model_table(version_id);
      CREATE INDEX IF NOT EXISTS semantic_model_table_source_idx ON semantic_model_table(source_id);
      CREATE INDEX IF NOT EXISTS semantic_model_field_version_idx ON semantic_model_field(version_id);
      CREATE INDEX IF NOT EXISTS semantic_model_field_table_idx ON semantic_model_field(table_id);
      CREATE INDEX IF NOT EXISTS semantic_model_relationship_version_idx ON semantic_model_relationship(version_id);
      CREATE INDEX IF NOT EXISTS semantic_model_metric_version_idx ON semantic_model_metric(version_id);

      CREATE OR REPLACE FUNCTION ensure_semantic_model_published_pointer()
      RETURNS TRIGGER AS $$
      BEGIN
        IF NEW.current_published_version_id IS NOT NULL AND NOT EXISTS (
          SELECT 1
          FROM semantic_model_version
          WHERE id = NEW.current_published_version_id
            AND model_id = NEW.id
            AND status = 'published'
        ) THEN
          RAISE EXCEPTION 'semantic model current version must be published'
            USING ERRCODE = '23514';
        END IF;
        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql;

      DROP TRIGGER IF EXISTS semantic_model_published_pointer_guard ON semantic_model;
      CREATE CONSTRAINT TRIGGER semantic_model_published_pointer_guard
        AFTER INSERT OR UPDATE OF current_published_version_id ON semantic_model
        DEFERRABLE INITIALLY DEFERRED
        FOR EACH ROW EXECUTE FUNCTION ensure_semantic_model_published_pointer();

      CREATE OR REPLACE FUNCTION prevent_published_semantic_version_mutation()
      RETURNS TRIGGER AS $$
      BEGIN
        IF OLD.status = 'published' THEN
          RAISE EXCEPTION 'published semantic model versions are immutable'
            USING ERRCODE = '55000';
        END IF;
        RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
      END;
      $$ LANGUAGE plpgsql;

      DROP TRIGGER IF EXISTS semantic_model_version_immutable_guard ON semantic_model_version;
      CREATE TRIGGER semantic_model_version_immutable_guard
        BEFORE UPDATE OR DELETE ON semantic_model_version
        FOR EACH ROW EXECUTE FUNCTION prevent_published_semantic_version_mutation();

      CREATE OR REPLACE FUNCTION prevent_published_semantic_child_mutation()
      RETURNS TRIGGER AS $$
      DECLARE
        old_version_id BIGINT;
        new_version_id BIGINT;
      BEGIN
        IF TG_OP <> 'INSERT' THEN old_version_id := OLD.version_id; END IF;
        IF TG_OP <> 'DELETE' THEN new_version_id := NEW.version_id; END IF;
        IF EXISTS (
          SELECT 1
          FROM semantic_model_version
          WHERE id IN (old_version_id, new_version_id)
            AND status = 'published'
        ) THEN
          RAISE EXCEPTION 'children of published semantic model versions are immutable'
            USING ERRCODE = '55000';
        END IF;
        RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
      END;
      $$ LANGUAGE plpgsql;

      DROP TRIGGER IF EXISTS semantic_model_table_immutable_guard ON semantic_model_table;
      CREATE TRIGGER semantic_model_table_immutable_guard
        BEFORE INSERT OR UPDATE OR DELETE ON semantic_model_table
        FOR EACH ROW EXECUTE FUNCTION prevent_published_semantic_child_mutation();

      DROP TRIGGER IF EXISTS semantic_model_field_immutable_guard ON semantic_model_field;
      CREATE TRIGGER semantic_model_field_immutable_guard
        BEFORE INSERT OR UPDATE OR DELETE ON semantic_model_field
        FOR EACH ROW EXECUTE FUNCTION prevent_published_semantic_child_mutation();

      DROP TRIGGER IF EXISTS semantic_model_relationship_immutable_guard ON semantic_model_relationship;
      CREATE TRIGGER semantic_model_relationship_immutable_guard
        BEFORE INSERT OR UPDATE OR DELETE ON semantic_model_relationship
        FOR EACH ROW EXECUTE FUNCTION prevent_published_semantic_child_mutation();

      DROP TRIGGER IF EXISTS semantic_model_metric_immutable_guard ON semantic_model_metric;
      CREATE TRIGGER semantic_model_metric_immutable_guard
        BEFORE INSERT OR UPDATE OR DELETE ON semantic_model_metric
        FOR EACH ROW EXECUTE FUNCTION prevent_published_semantic_child_mutation();
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP TRIGGER IF EXISTS semantic_model_metric_immutable_guard ON semantic_model_metric;
      DROP TRIGGER IF EXISTS semantic_model_relationship_immutable_guard ON semantic_model_relationship;
      DROP TRIGGER IF EXISTS semantic_model_field_immutable_guard ON semantic_model_field;
      DROP TRIGGER IF EXISTS semantic_model_table_immutable_guard ON semantic_model_table;
      DROP TRIGGER IF EXISTS semantic_model_version_immutable_guard ON semantic_model_version;
      DROP TRIGGER IF EXISTS semantic_model_published_pointer_guard ON semantic_model;
      DROP FUNCTION IF EXISTS prevent_published_semantic_child_mutation();
      DROP FUNCTION IF EXISTS prevent_published_semantic_version_mutation();
      DROP FUNCTION IF EXISTS ensure_semantic_model_published_pointer();
      ALTER TABLE IF EXISTS semantic_model
        DROP CONSTRAINT IF EXISTS semantic_model_current_published_version_fk;
      DROP TABLE IF EXISTS semantic_model_metric;
      DROP TABLE IF EXISTS semantic_model_relationship;
      DROP TABLE IF EXISTS semantic_model_field;
      DROP TABLE IF EXISTS semantic_model_table;
      DROP TABLE IF EXISTS semantic_model_version;
      DROP TABLE IF EXISTS semantic_model;
    `);
  }
}
