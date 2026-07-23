jest.mock('pg', () => ({
  Client: jest.fn().mockImplementation((options?: any) => {
    const isInternalClient = Boolean(options?.connectionString);
    return {
      connect: jest.fn(),
      end: jest.fn(),
      query: jest.fn(async (sql: string) => {
        if (isInternalClient) return { rows: [] };
        if (sql.includes('information_schema.tables')) {
          return { rows: [{ table_name: 'orders' }, { table_name: 'refunds' }] };
        }
        if (sql.includes('information_schema.columns')) {
          return { rows: [{ column_name: 'amount', data_type: 'integer' }] };
        }
        return { rows: [] };
      }),
    };
  }),
}));

import { Client } from 'pg';
import { DataService } from './data.service';
import { CommonStatus, DatasetStatus, SyncTaskStatus } from '../../database';
import { KeyringSecretKeyProvider } from '../security/secret-protection/secret-key.provider';
import { SecretProtectionService } from '../security/secret-protection/secret-protection.service';

class MemoryRepository<T extends Record<string, any>> {
  public rows: T[] = [];
  private nextId = 1;

  create(payload: Partial<T>): T {
    return payload as T;
  }

  async save(entity: T): Promise<T> {
    if (!entity.id) entity.id = String(this.nextId++);
    const index = this.rows.findIndex((row) => row.id === entity.id);
    if (index >= 0) this.rows[index] = entity;
    else this.rows.push(entity);
    return entity;
  }

  async find(options?: { where?: Partial<T> }): Promise<T[]> {
    const where = options?.where ?? {};
    return this.rows.filter((row) =>
      Object.entries(where).every(([key, value]) => row[key] === value),
    );
  }

  async findOne(options: { where: Partial<T> }): Promise<T | null> {
    return (await this.find(options))[0] ?? null;
  }

  async findAndCount(): Promise<[T[], number]> {
    return [this.rows, this.rows.length];
  }

  async delete(): Promise<void> {}

  async remove(entity: T): Promise<T> {
    return entity;
  }
}

function createService(options: { seedDataset?: boolean } = {}) {
  const dataSources = new MemoryRepository<any>();
  const datasets = new MemoryRepository<any>();
  if (options.seedDataset !== false) {
    datasets.rows.push({ id: 'ds1', sourceId: 'src1', datasetName: 'Sales' });
  }
  const fields = new MemoryRepository<any>();
  const syncTasks = new MemoryRepository<any>();
  const syncLogs = new MemoryRepository<any>();
  const ingestion = {
    ingestFromExternalPg: jest
      .fn()
      .mockResolvedValueOnce({ rowCount: 2 })
      .mockRejectedValueOnce(new Error('refunds ingest failed')),
    dropIngestedTables: jest.fn(),
    getIngestedTableName: jest.fn((datasetId: string, tableName: string) => `ds_${datasetId}__${tableName}`),
  };
  const secretProtection = new SecretProtectionService(
    new KeyringSecretKeyProvider({ v1: Buffer.alloc(32, 4) }, 'v1'),
  );
  const service = new DataService(
    dataSources as any,
    datasets as any,
    fields as any,
    new MemoryRepository<any>() as any,
    new MemoryRepository<any>() as any,
    syncTasks as any,
    new MemoryRepository<any>() as any,
    ingestion as any,
    undefined,
    undefined,
    syncLogs as any,
    undefined,
    undefined,
    undefined,
    secretProtection,
  );
  return { service, dataSources, datasets, fields, syncTasks, syncLogs, ingestion, secretProtection };
}

describe('DataService sync task status', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('defines partial as an explicit sync terminal status', () => {
    expect((SyncTaskStatus as any).PARTIAL).toBe('partial');
  });

  it('marks sync task partial when some table ingestion fails', async () => {
    const { service, dataSources, syncTasks, fields, ingestion } = createService();
    const source = await dataSources.save({
      id: 'src1',
      sourceType: 'postgresql',
      configJson: {
        host: 'db.example.com',
        port: 5432,
        database: 'sales',
        username: 'reader',
        password: '',
      },
    });
    const task = await syncTasks.save({
      id: 'task1',
      sourceId: 'src1',
      status: SyncTaskStatus.RUNNING,
      progressMessage: 'Starting...',
    });

    await (service as any).runSyncWork('src1', undefined, source, task);

    expect(Client).toHaveBeenCalled();
    expect(ingestion.ingestFromExternalPg).toHaveBeenCalledTimes(2);
    expect(fields.rows).toEqual([
      expect.objectContaining({
        datasetId: 'ds1',
        sourceTableName: 'orders',
        status: CommonStatus.ACTIVE,
      }),
      expect.objectContaining({
        datasetId: 'ds1',
        sourceTableName: 'refunds',
        status: CommonStatus.ACTIVE,
      }),
    ]);
    expect(task.status).toBe((SyncTaskStatus as any).PARTIAL);
    expect(task.progressMessage).toContain('部分成功');
    expect(task.errorMessage).toContain('refunds');
  });

  it('records the current operator in sync audit logs', async () => {
    const { service, dataSources, syncTasks, syncLogs } = createService();
    const source = await dataSources.save({
      id: 'src1',
      sourceType: 'postgresql',
      configJson: {
        host: 'db.example.com',
        port: 5432,
        database: 'sales',
        username: 'reader',
        password: '',
      },
    });
    const task = await syncTasks.save({
      id: 'task1',
      sourceId: 'src1',
      status: SyncTaskStatus.RUNNING,
      progressMessage: 'Starting...',
      operatorUserId: 'admin1',
    });

    await (service as any).runSyncWork('src1', ['orders'], source, task, 'admin1');

    expect(syncLogs.rows).toEqual([
      expect.objectContaining({
        sourceId: 'src1',
        taskId: 'task1',
        operatorUserId: 'admin1',
        resultStatus: SyncTaskStatus.SUCCESS,
      }),
    ]);
  });

  it('creates a default dataset when syncing a database source with no linked datasets', async () => {
    const { service, dataSources, datasets, fields, syncTasks, ingestion } = createService({ seedDataset: false });
    const source = await dataSources.save({
      id: 'src1',
      sourceCode: 'pg_sales',
      sourceName: 'Postgres Sales',
      sourceType: 'postgresql',
      configJson: {
        host: 'db.example.com',
        port: 5432,
        database: 'sales',
        username: 'reader',
        password: '',
      },
    });
    const task = await syncTasks.save({
      id: 'task1',
      sourceId: 'src1',
      status: SyncTaskStatus.RUNNING,
      progressMessage: 'Starting...',
    });

    await (service as any).runSyncWork('src1', ['orders'], source, task);

    expect(datasets.rows).toEqual([
      expect.objectContaining({
        datasetCode: 'pg_sales_dataset',
        datasetName: 'Postgres Sales',
        sourceId: 'src1',
        status: DatasetStatus.ACTIVE,
      }),
    ]);
    expect(fields.rows).toEqual([
      expect.objectContaining({
        datasetId: datasets.rows[0].id,
        physicalFieldName: 'amount',
        sourceTableName: 'orders',
      }),
    ]);
    expect(ingestion.ingestFromExternalPg).toHaveBeenCalledWith(
      datasets.rows[0].id,
      'orders',
      expect.objectContaining({ host: 'db.example.com', database: 'sales', user: 'reader' }),
      'orders',
    );
    expect(task.status).toBe(SyncTaskStatus.SUCCESS);
  });

  it('redacts credentials from task errors, audit logs and logger output', async () => {
    const { service, dataSources, syncTasks, syncLogs, ingestion, secretProtection } = createService();
    ingestion.ingestFromExternalPg.mockReset().mockRejectedValue(new Error(
      'password=sync-secret Authorization: Bearer provider-token',
    ));
    const configJson = await secretProtection.protectSensitiveValues({
      host: 'db.example.com',
      port: 5432,
      database: 'sales',
      username: 'reader',
      password: 'sync-secret',
      token: 'provider-token',
    }, { scope: 'data-source:pg_sales' });
    const source = await dataSources.save({
      id: 'src1',
      sourceCode: 'pg_sales',
      sourceName: 'Postgres Sales',
      sourceType: 'postgresql',
      configJson,
    });
    const task = await syncTasks.save({
      id: 'task1',
      sourceId: 'src1',
      status: SyncTaskStatus.RUNNING,
      progressMessage: 'Starting...',
    });
    const loggerError = jest.spyOn((service as any).logger, 'error');

    await (service as any).runSyncWork('src1', ['orders'], source, task, 'admin1');

    const serialized = JSON.stringify({ task, logs: syncLogs.rows, logger: loggerError.mock.calls });
    expect(task.status).toBe(SyncTaskStatus.FAILED);
    expect(serialized).not.toContain('sync-secret');
    expect(serialized).not.toContain('provider-token');
    expect(serialized).toContain('******');
  });
});

describe('DataService staged commit', () => {
  it('swaps and commits the table revision in the same transaction', async () => {
    const staged = { datasetId: 'ds1', sourceTableId: 'orders', liveTable: 'ds_ds1__orders', stagingTable: 'ds_ds1__orders__staging_ab', rowCount: 2 };
    const queryRunner = { connect: jest.fn(), startTransaction: jest.fn(), commitTransaction: jest.fn(), rollbackTransaction: jest.fn(), release: jest.fn(), isTransactionActive: true, manager: {} };
    const service = Object.create(DataService.prototype) as any;
    service.dataSource = { createQueryRunner: () => queryRunner };
    service.ingestion = { swapStaging: jest.fn(), discardStaging: jest.fn() };
    service.dashboardRevisionService = { commitDataRevision: jest.fn().mockResolvedValue('8') };
    await expect(service.commitStagedTable(staged)).resolves.toBe('8');
    expect(service.ingestion.swapStaging).toHaveBeenCalledWith(staged, queryRunner);
    expect(service.dashboardRevisionService.commitDataRevision).toHaveBeenCalledWith('ds1', ['orders'], queryRunner.manager);
    expect(queryRunner.commitTransaction).toHaveBeenCalledTimes(1);
  });
});
