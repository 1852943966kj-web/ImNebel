import { SemanticModelVersioning2026071500010 } from './202607150001-semantic-model-versioning';

describe('SemanticModelVersioning2026071500010', () => {
  it('creates the complete versioned semantic model schema', async () => {
    const sql: string[] = [];
    const runner = {
      query: jest.fn(async (statement: string) => sql.push(statement)),
    };

    await new SemanticModelVersioning2026071500010().up(runner as never);

    const script = sql.join('\n');
    for (const table of [
      'semantic_model',
      'semantic_model_version',
      'semantic_model_table',
      'semantic_model_field',
      'semantic_model_relationship',
      'semantic_model_metric',
    ]) {
      expect(script).toContain(`CREATE TABLE IF NOT EXISTS ${table}`);
    }
    expect(script).toContain('UNIQUE (model_id, version_no)');
    expect(script).toContain('UNIQUE (version_id, table_code)');
    expect(script).toContain('UNIQUE (version_id, field_code)');
    expect(script).toContain('UNIQUE (version_id, relationship_code)');
    expect(script).toContain('UNIQUE (version_id, metric_code)');
    expect(script).toContain('semantic_model_version_model_id_id_uq');
    expect(script).toContain('UNIQUE (model_id, id)');
    expect(script).toContain('semantic_model_table_version_id_id_uq');
    expect(script).toContain('UNIQUE (version_id, id)');
    expect(script).toContain('semantic_model_current_published_version_fk');
  });

  it('installs database guards for published versions and their children', async () => {
    const sql: string[] = [];
    const runner = {
      query: jest.fn(async (statement: string) => sql.push(statement)),
    };

    await new SemanticModelVersioning2026071500010().up(runner as never);

    const script = sql.join('\n');
    expect(script).toContain('prevent_published_semantic_version_mutation');
    expect(script).toContain('prevent_published_semantic_child_mutation');
    expect(script).toContain("OLD.status = 'published'");
    for (const table of ['table', 'field', 'relationship', 'metric']) {
      expect(script).toContain(`semantic_model_${table}_immutable_guard`);
    }
  });

  it('removes write guards before dropping tables in dependency order', async () => {
    const sql: string[] = [];
    const runner = {
      query: jest.fn(async (statement: string) => sql.push(statement)),
    };

    await new SemanticModelVersioning2026071500010().down(runner as never);

    const script = sql.join('\n');
    expect(script).toContain(
      'DROP FUNCTION IF EXISTS prevent_published_semantic_child_mutation',
    );
    expect(
      script.indexOf('DROP TABLE IF EXISTS semantic_model_metric'),
    ).toBeLessThan(
      script.indexOf('DROP TABLE IF EXISTS semantic_model_version'),
    );
    expect(
      script.indexOf('DROP TABLE IF EXISTS semantic_model_version'),
    ).toBeLessThan(script.indexOf('DROP TABLE IF EXISTS semantic_model;'));
  });
});
