import { AiGenerationTask2026071500030 } from './202607150003-ai-generation-task';

describe('AiGenerationTask2026071500030', () => {
  it('enforces terminal and candidate result invariants', async () => {
    const sql: string[] = [];
    const runner = {
      query: jest.fn(async (statement: string) => sql.push(statement)),
    };

    await new AiGenerationTask2026071500030().up(runner as never);

    const script = sql.join('\n');
    expect(script).toContain('CREATE TABLE IF NOT EXISTS ai_generation_task');
    expect(script).toContain('ai_generation_task_result_state_ck');
    expect(script).toContain('ai_generation_task_terminal_state_ck');
    expect(script).toContain('ai_generation_task_execution_state_ck');
    expect(script).toContain('ai_generation_task_error_state_ck');
    expect(script).toContain(
      'FOREIGN KEY (semantic_model_id, semantic_model_version_id)',
    );
    expect(script).toContain('candidate_bundle JSONB');
    expect(script).not.toMatch(/prompt_text|raw_prompt|raw_response|api_key/i);
  });
});
