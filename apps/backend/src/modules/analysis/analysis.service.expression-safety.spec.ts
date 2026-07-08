import { AnalysisService } from './analysis.service';

function createRepository() {
  return {
    findAndCount: jest.fn(),
    findOne: jest.fn(),
    find: jest.fn(),
    create: jest.fn((payload: any) => ({ ...payload })),
    save: jest.fn(async (payload: any) => payload),
  };
}

describe('AnalysisService expression safety', () => {
  function createService() {
    return new AnalysisService(
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
    );
  }

  it('rejects unsafe SQL functions before turning expressions into SQL', () => {
    const service = createService();

    expect(() =>
      (service as any).toSafeAnalysisExpression('pg_sleep(1)', 't0'),
    ).toThrow('表达式包含不安全内容');
  });

  it('keeps supported safe functions available', () => {
    const service = createService();

    const sql = (service as any).toSafeAnalysisExpression('SAFE_DIVIDE(`amount`, `target`)', 't0');

    expect(sql).toContain('NULLIF');
    expect(sql).toContain('"t0"."amount"');
  });
});
