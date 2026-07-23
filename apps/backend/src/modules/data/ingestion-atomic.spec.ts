import { IngestionService } from './ingestion.service';

describe('IngestionService atomic swap', () => {
  it('renames live to backup and staging to live through the supplied query runner', async () => {
    const queryRunner = { query: jest.fn(async () => undefined) };
    const service = new IngestionService();
    await service.swapStaging({ datasetId: '29', sourceTableId: 'sales', liveTable: 'ds_29__sales', stagingTable: 'ds_29__sales__staging_ab12', rowCount: 1 }, queryRunner as never);
    const sql = queryRunner.query.mock.calls.map((call) => String(call[0])).join('\n');
    expect(sql).toContain('ALTER TABLE IF EXISTS "ds_29__sales" RENAME TO');
    expect(sql).toContain('ALTER TABLE "ds_29__sales__staging_ab12" RENAME TO "ds_29__sales"');
    expect(sql).toContain('DROP TABLE IF EXISTS');
  });
});
