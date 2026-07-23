import { Client } from 'pg';
import { IngestionService } from './ingestion.service';

jest.mock('pg', () => ({ Client: jest.fn() }));

describe('IngestionService staging', () => {
  beforeEach(() => jest.clearAllMocks());

  it('writes parsed rows only to a unique staging table', async () => {
    const query = jest.fn(async () => ({ rows: [] }));
    const end = jest.fn();
    (Client as unknown as jest.Mock).mockImplementation(() => ({ connect: jest.fn(), query, end }));
    const result = await new IngestionService().stageRows('29', 'sales', [{ name: 'amount', type: 'number' }], [{ amount: 12 }]);
    const sqls = query.mock.calls.map((call) => String(call[0]));
    expect(result.liveTable).toBe('ds_29__sales');
    expect(result.stagingTable).toMatch(/^ds_29__sales__staging_[a-f0-9]+$/);
    expect(sqls.some((sql) => sql.includes('TRUNCATE TABLE "ds_29__sales"'))).toBe(false);
    expect(sqls.some((sql) => sql.includes(`INSERT INTO "${result.stagingTable}"`))).toBe(true);
    expect(end).toHaveBeenCalled();
  });

  it('keeps the live table when staging insert fails', async () => {
    const sqls: string[] = [];
    const query = jest.fn(async (sql: string) => { sqls.push(sql); if (sql.startsWith('INSERT')) throw new Error('insert failed'); return { rows: [] }; });
    (Client as unknown as jest.Mock).mockImplementation(() => ({ connect: jest.fn(), query, end: jest.fn() }));
    await expect(new IngestionService().stageRows('29', 'sales', [{ name: 'amount', type: 'number' }], [{ amount: 12 }])).rejects.toThrow('insert failed');
    expect(sqls.some((sql) => sql.includes('DROP TABLE IF EXISTS "ds_29__sales"'))).toBe(false);
  });
});
