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
  );
  return { service, dataSources, datasets, fields, syncTasks, syncLogs, ingestion };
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
});
