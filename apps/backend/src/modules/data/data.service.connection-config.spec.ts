jest.mock('pg', () => ({
  Client: jest.fn().mockImplementation(() => ({
    connect: jest.fn(),
    query: jest.fn(),
    end: jest.fn(),
  })),
}));

import { Client } from 'pg';
import { DataService } from './data.service';
import { SyncTaskStatus } from '../../database';

type EntityRecord = Record<string, any>;

class MemoryRepository<T extends EntityRecord> {
  public rows: T[] = [];
  private nextId = 1;

  create(payload: Partial<T>): T {
    return payload as T;
  }

  async save(entity: T): Promise<T> {
    if (!entity.id) {
      entity.id = String(this.nextId++);
      entity.createdAt = entity.createdAt ?? new Date();
    }
    const index = this.rows.findIndex((item) => item.id === entity.id);
    if (index >= 0) this.rows[index] = entity;
    else this.rows.push(entity);
    return entity;
  }

  async findOne(options: { where: Partial<T> }): Promise<T | null> {
    return this.rows.find((row) => this.matches(row, options.where)) ?? null;
  }

  async find(options?: { where?: Partial<T> }): Promise<T[]> {
    const where = options?.where ?? {};
    return this.rows.filter((row) => this.matches(row, where));
  }

  async findAndCount(): Promise<[T[], number]> {
    return [this.rows, this.rows.length];
  }

  async delete(where: Partial<T>): Promise<void> {
    this.rows = this.rows.filter((row) => !this.matches(row, where));
  }

  async remove(entity: T): Promise<T> {
    this.rows = this.rows.filter((row) => row.id !== entity.id);
    return entity;
  }

  private matches(row: T, where: Partial<T>): boolean {
    return Object.entries(where).every(([key, value]) => row[key] === value);
  }
}

function createService() {
  const dataSources = new MemoryRepository<any>();
  const datasets = new MemoryRepository<any>();
  const fields = new MemoryRepository<any>();
  const mappings = new MemoryRepository<any>();
  const computed = new MemoryRepository<any>();
  const syncTasks = new MemoryRepository<any>();
  const dashboards = new MemoryRepository<any>();
  const operationLogs = new MemoryRepository<any>();
  const ingestion = {
    ingestRows: jest.fn(),
    dropIngestedTables: jest.fn(),
    getIngestedTableName: jest.fn(),
    getRowCount: jest.fn(),
    tableExists: jest.fn(),
  };
  const service = new DataService(
    dataSources as any,
    datasets as any,
    fields as any,
    mappings as any,
    computed as any,
    syncTasks as any,
    dashboards as any,
    ingestion as any,
    undefined,
    undefined,
    undefined,
    operationLogs as any,
  );
  return { service, dataSources, datasets, syncTasks, operationLogs };
}

describe('DataService database connection config validation', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('rejects database source creation when required connection fields are missing', async () => {
    const { service, dataSources } = createService();

    await expect(
      service.createDataSource({
        sourceCode: 'pg1',
        sourceName: 'Postgres',
        sourceType: 'postgresql',
        connectionMode: 'direct',
        config: {},
      } as any),
    ).rejects.toThrow('缺少数据库连接配置');

    expect(dataSources.rows).toEqual([]);
  });

  it('does not fall back to localhost postgres credentials when testing a misconfigured source', async () => {
    const { service, dataSources } = createService();
    await dataSources.save({
      id: 'src1',
      sourceCode: 'pg1',
      sourceName: 'Postgres',
      sourceType: 'postgresql',
      connectionMode: 'direct',
      configJson: { host: '', database: '', username: '' },
    });

    const result = await service.testConnection('src1');

    expect(result).toEqual(
      expect.objectContaining({
        success: false,
        message: expect.stringContaining('缺少数据库连接配置'),
      }),
    );
    expect(Client).not.toHaveBeenCalled();
  });

  it('redacts sensitive connection values when listing data sources', async () => {
    const { service, dataSources } = createService();
    const configJson = {
      host: 'db.example.com',
      username: 'reader',
      password: 'secret-password',
      nested: { token: 'secret-token' },
    };
    await dataSources.save({
      id: 'src1',
      sourceCode: 'pg1',
      sourceName: 'Postgres',
      sourceType: 'postgresql',
      connectionMode: 'direct',
      configJson,
    });

    const result = await service.getDataSources({ pageNo: 1, pageSize: 20 } as any);

    expect(result.list[0].configJson).toEqual(expect.objectContaining({
      host: 'db.example.com',
      username: 'reader',
      password: '******',
      nested: { token: '******' },
    }));
    expect(dataSources.rows[0].configJson).toBe(configJson);
    expect(dataSources.rows[0].configJson.password).toBe('secret-password');
  });

  it('writes data source operation logs with the current operator', async () => {
    const { service, dataSources, operationLogs } = createService();

    const created = await service.createDataSource({
      sourceCode: 'excel1',
      sourceName: 'Excel One',
      sourceType: 'excel',
      connectionMode: 'file',
      config: {},
      syncMode: 'manual',
    } as any, 'admin1');
    await service.updateDataSource(created.id, { sourceName: 'Excel Renamed' } as any, 'admin1');
    await service.deleteDataSource(created.id, 'admin1');

    expect(dataSources.rows).toEqual([]);
    expect(operationLogs.rows).toEqual([
      expect.objectContaining({
        operatorUserId: 'admin1',
        moduleCode: 'data-source',
        actionCode: 'create',
        objectType: 'data_source',
        objectId: created.id,
        objectName: 'Excel One',
        resultStatus: 'success',
      }),
      expect.objectContaining({
        operatorUserId: 'admin1',
        moduleCode: 'data-source',
        actionCode: 'update',
        objectType: 'data_source',
        objectId: created.id,
        objectName: 'Excel Renamed',
        resultStatus: 'success',
      }),
      expect.objectContaining({
        operatorUserId: 'admin1',
        moduleCode: 'data-source',
        actionCode: 'delete',
        objectType: 'data_source',
        objectId: created.id,
        objectName: 'Excel Renamed',
        resultStatus: 'success',
      }),
    ]);
  });

  it('marks sync failed without opening a default database connection when config is incomplete', async () => {
    const { service, syncTasks } = createService();
    const task = await syncTasks.save({
      id: 'task1',
      sourceId: 'src1',
      status: SyncTaskStatus.RUNNING,
      progressMessage: 'Starting...',
    });

    await (service as any).runSyncWork(
      'src1',
      undefined,
      {
        id: 'src1',
        sourceType: 'postgresql',
        configJson: { host: '', database: '', username: '' },
      },
      task,
    );

    expect(task.status).toBe(SyncTaskStatus.FAILED);
    expect(task.progressMessage).toContain('缺少数据库连接配置');
    expect(Client).not.toHaveBeenCalled();
  });
});
