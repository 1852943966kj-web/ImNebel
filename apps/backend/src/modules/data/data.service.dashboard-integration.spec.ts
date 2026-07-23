import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as XLSX from 'xlsx';
import { Client } from 'pg';
import { DataService } from './data.service';
import { KeyringSecretKeyProvider } from '../security/secret-protection/secret-key.provider';
import { SecretProtectionService } from '../security/secret-protection/secret-protection.service';
import { isSecretEnvelope } from '../security/secret-protection/secret-protection.types';
import { CommonStatus, DatasetStatus } from '../../database';

jest.mock('pg', () => ({
  Client: jest.fn(),
}));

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

  async find(options?: { where?: Partial<T>; order?: Record<string, 'ASC' | 'DESC'> }): Promise<T[]> {
    const where = options?.where ?? {};
    return Array.isArray(where)
      ? this.rows.filter((row) => where.some((item) => this.matches(row, item)))
      : this.rows.filter((row) => this.matches(row, where));
  }

  async findAndCount(options?: { where?: Partial<T> | Partial<T>[]; skip?: number; take?: number }): Promise<[T[], number]> {
    const where = options?.where ?? {};
    const source = Array.isArray(where)
      ? this.rows.filter((row) => where.some((item) => this.matches(row, item)))
      : this.rows.filter((row) => this.matches(row, where));
    const skip = options?.skip ?? 0;
    const take = options?.take ?? source.length;
    return [source.slice(skip, skip + take), source.length];
  }

  async count(where?: Partial<T>): Promise<number> {
    if (!where) return this.rows.length;
    return this.rows.filter((row) => this.matches(row, where)).length;
  }

  async delete(where: Partial<T>): Promise<void> {
    this.rows = this.rows.filter((row) => !this.matches(row, where));
  }

  async remove(entity: T): Promise<T> {
    this.rows = this.rows.filter((row) => row.id !== entity.id);
    return entity;
  }

  private matches(row: T, where: Partial<T>): boolean {
    return Object.entries(where).every(([key, value]) => {
      if (value && typeof value === 'object' && '_type' in value) {
        const op = value as any;
        if (op._type === 'like') {
          const pattern = String(op._value).replace(/%/g, '').toLowerCase();
          return String(row[key]).toLowerCase().includes(pattern);
        }
        if (op._type === 'in') {
          return Array.isArray(op._value) && op._value.includes(row[key]);
        }
      }
      return row[key] === value;
    });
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
  const ingestion = {
    ingestRows: jest.fn(async (datasetId: string, tableName: string, _columns: any[], rows: any[]) => {
      const liveTable = `ds_${datasetId}__${tableName}`;
      return {
        datasetId,
        sourceTableId: tableName,
        liveTable,
        stagingTable: `${liveTable}__staging_test`,
        table: `${liveTable}__staging_test`,
        rowCount: rows.length,
      };
    }),
    swapStaging: jest.fn(),
    discardStaging: jest.fn(),
    dropIngestedTables: jest.fn(),
    getIngestedTableName: jest.fn((datasetId: string, tableName: string) => `ds_${datasetId}__${tableName}`),
    getRowCount: jest.fn(async () => 0),
    tableExists: jest.fn(async () => false),
  };
  const queryRunner = {
    connect: jest.fn(),
    startTransaction: jest.fn(),
    commitTransaction: jest.fn(),
    rollbackTransaction: jest.fn(),
    release: jest.fn(),
    isTransactionActive: false,
    manager: {},
  };
  const secretProtection = new SecretProtectionService(
    new KeyringSecretKeyProvider({ v1: Buffer.alloc(32, 9) }, 'v1'),
  );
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
    undefined,
    { createQueryRunner: jest.fn(() => queryRunner) } as any,
    { commitDataRevision: jest.fn().mockResolvedValue('1') } as any,
    secretProtection,
  );
  return { service, dataSources, datasets, fields, dashboards, ingestion, secretProtection };
}

function writeWorkbook(rows: Array<Record<string, unknown>>): string {
  const workbook = XLSX.utils.book_new();
  const sheet = XLSX.utils.json_to_sheet(rows);
  XLSX.utils.book_append_sheet(workbook, sheet, 'Sales');
  const filePath = path.join(os.tmpdir(), `dashboard-import-${Date.now()}-${Math.random()}.xlsx`);
  XLSX.writeFile(workbook, filePath);
  return filePath;
}

describe('DataService data source secret handling', () => {
  it('redacts connection secrets from data source list and detail responses', async () => {
    const { service, dataSources } = createService();
    await dataSources.save({
      sourceCode: 'pg_sales',
      sourceName: 'PG Sales',
      sourceType: 'postgres',
      connectionMode: 'direct',
      syncMode: 'manual',
      configJson: {
        host: '127.0.0.1',
        user: 'bi_user',
        password: 'plain-secret',
        nested: { apiKey: 'nested-secret' },
      },
    });

    const list = await service.getDataSources({ pageNo: 1, pageSize: 20 } as any);
    const detail = await service.getDataSource('1');

    expect(JSON.stringify(list)).not.toContain('plain-secret');
    expect(JSON.stringify(detail)).not.toContain('plain-secret');
    expect(list.list[0].configJson).toEqual(
      expect.objectContaining({
        password: '******',
        nested: { apiKey: '******' },
      }),
    );
    expect(detail.configJson).toEqual(
      expect.objectContaining({
        password: '******',
        nested: { apiKey: '******' },
      }),
    );
  });

  it('keeps the stored password when an update submits the redacted placeholder', async () => {
    const { service, dataSources, secretProtection } = createService();
    const created = await service.createDataSource({
      sourceCode: 'pg_sales',
      sourceName: 'PG Sales',
      sourceType: 'postgres',
      connectionMode: 'direct',
      syncMode: 'manual',
      config: {
        host: '127.0.0.1',
        user: 'bi_user',
        password: 'plain-secret',
      },
    } as any);

    await service.updateDataSource(created.id, {
      config: {
        host: '10.0.0.2',
        user: 'bi_user',
        password: '******',
      },
    } as any);

    expect(isSecretEnvelope(dataSources.rows[0].configJson.password)).toBe(true);
    expect(JSON.stringify(dataSources.rows[0].configJson)).not.toContain('plain-secret');
    await expect(secretProtection.revealSensitiveValues(dataSources.rows[0].configJson, {
      scope: 'data-source:pg_sales',
    })).resolves.toEqual({
      host: '10.0.0.2',
      user: 'bi_user',
      password: 'plain-secret',
    });
  });
});

describe('DataService dashboard integration', () => {
  it('updates dataset field display and number formats', async () => {
    const { service, datasets, fields } = createService();
    const dataset = await datasets.save({
      datasetCode: 'sales_dataset',
      datasetName: 'Sales Dataset',
      sourceId: '1',
      status: DatasetStatus.ACTIVE,
    });
    const field = await fields.save({
      datasetId: dataset.id,
      physicalFieldName: 'order_date',
      businessFieldCode: 'order_date',
      businessFieldName: '订单日期',
      sourceTableName: 'Sales',
      fieldType: 'DATE',
      displayFormat: null,
      numberFormat: null,
    });

    const result = await service.updateDatasetFields(dataset.id, {
      fields: [
        {
          fieldId: field.id,
          fieldType: 'DATE',
          displayFormat: 'YYYY-MM-DD',
          numberFormat: '0,0.00',
        },
      ],
    } as any);

    expect(result[0]).toEqual(expect.objectContaining({
      displayFormat: 'YYYY-MM-DD',
      numberFormat: null,
    }));
    expect(fields.rows[0].displayFormat).toBe('YYYY-MM-DD');
    expect(fields.rows[0].numberFormat).toBeNull();
  });

  it('clears numeric formatting and aggregation when a governed field becomes text', async () => {
    const { service, datasets, fields } = createService();
    const dataset = await datasets.save({
      datasetCode: 'target_dataset',
      datasetName: 'Target Dataset',
      sourceId: '1',
      status: DatasetStatus.ACTIVE,
    });
    const field = await fields.save({
      datasetId: dataset.id,
      physicalFieldName: '商品ID',
      businessFieldCode: '商品ID',
      businessFieldName: '商品ID',
      sourceTableName: '商品标签库',
      fieldType: 'DECIMAL',
      isAggregatable: true,
      defaultAggType: 'SUM',
      displayFormat: null,
      numberFormat: '0,0.00',
    });

    const result = await service.updateDatasetFields(dataset.id, {
      fields: [
        {
          fieldId: field.id,
          fieldType: 'STRING',
          isGroupable: false,
          isAggregatable: false,
          defaultAggType: null,
          displayFormat: null,
          numberFormat: null,
        },
      ],
    } as any);

    expect(result[0]).toEqual(expect.objectContaining({
      fieldType: 'STRING',
      isAggregatable: false,
      defaultAggType: null,
      displayFormat: null,
      numberFormat: null,
    }));
    expect(fields.rows[0].defaultAggType).toBeNull();
    expect(fields.rows[0].numberFormat).toBeNull();
  });

  it('turns an Excel upload into an active dataset with fields and ingested rows', async () => {
    const { service, datasets, fields, ingestion } = createService();
    const filePath = writeWorkbook([
      { region: 'East', sales: 120, order_date: '2026-06-01' },
      { region: 'West', sales: 80, order_date: '2026-06-02' },
    ]);

    try {
      const source = await service.createDataSourceWithFile({
        sourceCode: 'sales_excel',
        sourceName: 'Sales Excel',
        sourceType: 'Excel',
        connectionMode: 'file',
        syncMode: 'manual',
        filePath,
        fileName: 'sales.xlsx',
        fileSize: fs.statSync(filePath).size,
      });

      expect(source.configJson.sheets[0].rowCount).toBe(2);
      expect(source.configJson.sheets[0].rows).toBeUndefined();
      expect(ingestion.ingestRows).toHaveBeenCalledWith(
        datasets.rows[0].id,
        'Sales',
        expect.any(Array),
        [
          { region: 'East', sales: 120, order_date: '2026-06-01' },
          { region: 'West', sales: 80, order_date: '2026-06-02' },
        ],
      );
      expect(datasets.rows).toHaveLength(1);
      expect(datasets.rows[0].datasetCode).toBe('sales_excel_dataset');
      expect(datasets.rows[0].status).toBe(DatasetStatus.ACTIVE);
      expect(fields.rows.map((field) => field.physicalFieldName)).toEqual(['region', 'sales', 'order_date']);
      expect(fields.rows.find((field) => field.physicalFieldName === 'order_date')).toEqual(expect.objectContaining({
        displayFormat: 'YYYY-MM-DD',
      }));
      expect(fields.rows.find((field) => field.physicalFieldName === 'sales')).toEqual(expect.objectContaining({
        numberFormat: '0,0.00',
      }));
    } finally {
      fs.rmSync(filePath, { force: true });
    }
  });

  it('previews dataset rows from the latest date when requested', async () => {
    const { service, datasets, fields, ingestion } = createService();
    const dataset = await datasets.save({
      datasetCode: 'sales_dataset',
      datasetName: 'Sales Dataset',
      sourceId: '1',
      status: DatasetStatus.ACTIVE,
    });
    await fields.save({
      datasetId: dataset.id,
      physicalFieldName: 'order_date',
      businessFieldCode: 'order_date',
      businessFieldName: 'Order Date',
      sourceTableName: 'Sales',
      fieldType: 'DATE',
      sortNo: 1,
    });
    await fields.save({
      datasetId: dataset.id,
      physicalFieldName: 'sales',
      businessFieldCode: 'sales',
      businessFieldName: 'Sales',
      sourceTableName: 'Sales',
      fieldType: 'DECIMAL',
      sortNo: 2,
    });
    ingestion.getRowCount.mockResolvedValue(125);
    const query = jest
      .fn()
      .mockResolvedValueOnce({ rows: [{ latest_date: new Date(2026, 5, 30) }] })
      .mockResolvedValueOnce({ rows: [{ total: 36 }] })
      .mockResolvedValueOnce({ rows: [{ order_date: '2026-06-30', sales: 120 }] });
    (Client as unknown as jest.Mock).mockImplementationOnce(() => ({
      connect: jest.fn().mockResolvedValue(undefined),
      query,
      end: jest.fn().mockResolvedValue(undefined),
    }));

    const result = await (service as any).previewDataset(dataset.id, 'Sales', {
      previewMode: 'latestDate',
      pageNo: 2,
      pageSize: 20,
    });

    expect(query.mock.calls[0][0]).toContain('MAX("order_date"::date) AS latest_date');
    expect(query.mock.calls[1][0]).toContain('COUNT(*)::int AS total');
    expect(query.mock.calls[2][0]).toContain('WHERE "order_date"::date = $1::date');
    expect(query.mock.calls[2][0]).toContain('LIMIT 20 OFFSET 20');
    expect(query.mock.calls[2][1]).toEqual(['2026-06-30']);
    expect(result.previewDate).toEqual({ field: 'order_date', value: '2026-06-30' });
    expect(result.total).toBe(36);
    expect(result.pageNo).toBe(2);
    expect(result.rows).toEqual([{ order_date: '2026-06-30', sales: 120 }]);
  });

  it('formats date fields as date-only values in dataset preview rows', async () => {
    const { service, datasets, fields, ingestion } = createService();
    const dataset = await datasets.save({
      datasetCode: 'sales_dataset',
      datasetName: 'Sales Dataset',
      sourceId: '1',
      status: DatasetStatus.ACTIVE,
    });
    await fields.save({
      datasetId: dataset.id,
      physicalFieldName: 'order_date',
      businessFieldCode: 'order_date',
      businessFieldName: 'Order Date',
      sourceTableName: 'Sales',
      fieldType: 'DATETIME',
      displayFormat: 'YYYY-MM-DD',
      sortNo: 1,
    });
    await fields.save({
      datasetId: dataset.id,
      physicalFieldName: 'sales',
      businessFieldCode: 'sales',
      businessFieldName: 'Sales',
      sourceTableName: 'Sales',
      fieldType: 'DECIMAL',
      sortNo: 2,
    });
    ingestion.getRowCount.mockResolvedValue(1);
    const query = jest.fn().mockResolvedValue({
      rows: [{ order_date: new Date(2026, 2, 1), sales: 120 }],
    });
    (Client as unknown as jest.Mock).mockImplementationOnce(() => ({
      connect: jest.fn().mockResolvedValue(undefined),
      query,
      end: jest.fn().mockResolvedValue(undefined),
    }));

    const result = await service.previewDataset(dataset.id, 'Sales');

    expect(result.rows).toEqual([{ order_date: '2026-03-01', sales: 120 }]);
  });

  it('filters datasets by status and sourceId', async () => {
    const { service, datasets } = createService();
    await datasets.save({ datasetCode: 'active_a', datasetName: 'Active A', sourceId: '1', status: DatasetStatus.ACTIVE });
    await datasets.save({ datasetCode: 'draft_a', datasetName: 'Draft A', sourceId: '1', status: DatasetStatus.DRAFT });
    await datasets.save({ datasetCode: 'active_b', datasetName: 'Active B', sourceId: '2', status: DatasetStatus.ACTIVE });

    const result = await service.getDatasets({ pageNo: 1, pageSize: 20, status: DatasetStatus.ACTIVE, sourceId: '1' } as any);

    expect(result.list.map((dataset: any) => dataset.datasetCode)).toEqual(['active_a']);
    expect(result.total).toBe(1);
  });

  it('only returns active datasets whose data source is still active for dashboard usage', async () => {
    const { service, dataSources, datasets } = createService();
    const activeSource = await dataSources.save({
      sourceCode: 'active_source',
      sourceName: 'Active Source',
      sourceType: 'Excel',
      connectionMode: 'file',
      syncMode: 'manual',
      status: CommonStatus.ACTIVE,
      configJson: {},
    });
    const inactiveSource = await dataSources.save({
      sourceCode: 'inactive_source',
      sourceName: 'Inactive Source',
      sourceType: 'Excel',
      connectionMode: 'file',
      syncMode: 'manual',
      status: CommonStatus.INACTIVE,
      configJson: {},
    });
    await datasets.save({ datasetCode: 'usable', datasetName: 'Usable', sourceId: activeSource.id, status: DatasetStatus.ACTIVE });
    await datasets.save({ datasetCode: 'inactive_source_dataset', datasetName: 'Inactive Source Dataset', sourceId: inactiveSource.id, status: DatasetStatus.ACTIVE });
    await datasets.save({ datasetCode: 'orphan_dataset', datasetName: 'Orphan Dataset', sourceId: '999', status: DatasetStatus.ACTIVE });

    const result = await service.getDatasets({ pageNo: 1, pageSize: 20, status: DatasetStatus.ACTIVE, onlyUsableForDashboard: true } as any);

    expect(result.list.map((dataset: any) => dataset.datasetCode)).toEqual(['usable']);
    expect(result.total).toBe(1);
  });

  it('auto-cleans orphan datasets and deletes data source when no dashboard references the dataset', async () => {
    const { service, dataSources, datasets } = createService();
    const source = await dataSources.save({
      sourceCode: 'sales_source',
      sourceName: 'Sales Source',
      sourceType: 'Excel',
      connectionMode: 'file',
      syncMode: 'manual',
      status: CommonStatus.ACTIVE,
      configJson: {},
    });
    await datasets.save({ datasetCode: 'sales_dataset', datasetName: 'Sales Dataset', sourceId: source.id, status: DatasetStatus.ACTIVE });

    // 孤儿数据集（无看板引用）→ 应自动清理，数据源删除成功
    const result = await service.deleteDataSource(source.id);
    expect(result.success).toBe(true);
    expect(dataSources.rows).toHaveLength(0);
    expect(datasets.rows).toHaveLength(0);
  });

  it('blocks deleting a data source when datasets have active dashboard references', async () => {
    const { service, dataSources, datasets, dashboards } = createService();
    const source = await dataSources.save({
      sourceCode: 'sales_source',
      sourceName: 'Sales Source',
      sourceType: 'Excel',
      connectionMode: 'file',
      syncMode: 'manual',
      status: CommonStatus.ACTIVE,
      configJson: {},
    });
    await datasets.save({ datasetCode: 'sales_dataset', datasetName: 'Sales Dataset', sourceId: source.id, status: DatasetStatus.ACTIVE });
    await dashboards.save({ dashboardCode: 'dash1', dashboardName: 'Dash 1', datasetId: '1', status: 'DRAFT' });

    await expect(service.deleteDataSource(source.id)).rejects.toThrow('Data source still has linked datasets');
    expect(dataSources.rows).toHaveLength(1);
  });

  it('queries dataset rows with dimension and measure aggregation', async () => {
    const { service, dataSources, datasets, fields, ingestion } = createService();
    const source = await dataSources.save({
      sourceCode: 'sales_excel',
      sourceName: 'Sales Excel',
      sourceType: 'Excel',
      connectionMode: 'file',
      syncMode: 'manual',
      status: CommonStatus.ACTIVE,
      configJson: {
        sheets: [
          {
            sheetName: 'Sales',
            rows: [
              { region: 'East', sales: 120 },
              { region: 'East', sales: 30 },
              { region: 'West', sales: 80 },
            ],
          },
        ],
      },
    });
    const dataset = await datasets.save({
      datasetCode: 'sales_dataset',
      datasetName: 'Sales Dataset',
      sourceId: source.id,
      status: DatasetStatus.ACTIVE,
    });
    await fields.save({
      datasetId: dataset.id,
      physicalFieldName: 'region',
      businessFieldCode: 'region',
      businessFieldName: 'Region',
      sourceTableName: 'Sales',
      fieldType: 'STRING',
    });
    await fields.save({
      datasetId: dataset.id,
      physicalFieldName: 'sales',
      businessFieldCode: 'sales',
      businessFieldName: 'Sales',
      sourceTableName: 'Sales',
      fieldType: 'DECIMAL',
    });
    ingestion.tableExists.mockResolvedValueOnce(true);
    (Client as unknown as jest.Mock).mockImplementationOnce(() => ({
      connect: jest.fn().mockResolvedValue(undefined),
      query: jest.fn().mockResolvedValue({
        rows: [
          { region: 'East', totalSales: 150 },
          { region: 'West', totalSales: 80 },
        ],
      }),
      end: jest.fn().mockResolvedValue(undefined),
    }));

    const result = await service.queryDataset(dataset.id, {
      tableName: 'Sales',
      dimensions: ['region'],
      measures: [{ field: 'sales', aggregation: 'SUM', alias: 'totalSales' }],
    });

    expect(result.rows).toEqual([
      { region: 'East', totalSales: 150 },
      { region: 'West', totalSales: 80 },
    ]);
  });

  it('formats date fields as date-only values in dataset query rows', async () => {
    const { service, datasets, fields, ingestion } = createService();
    const dataset = await datasets.save({
      datasetCode: 'sales_dataset',
      datasetName: 'Sales Dataset',
      sourceId: '1',
      status: DatasetStatus.ACTIVE,
    });
    await fields.save({
      datasetId: dataset.id,
      physicalFieldName: 'order_date',
      businessFieldCode: 'order_date',
      businessFieldName: 'Order Date',
      sourceTableName: 'Sales',
      fieldType: 'DATETIME',
      displayFormat: 'YYYY-MM-DD',
    });
    await fields.save({
      datasetId: dataset.id,
      physicalFieldName: 'sales',
      businessFieldCode: 'sales',
      businessFieldName: 'Sales',
      sourceTableName: 'Sales',
      fieldType: 'DECIMAL',
    });
    ingestion.tableExists.mockResolvedValueOnce(true);
    (Client as unknown as jest.Mock).mockImplementationOnce(() => ({
      connect: jest.fn().mockResolvedValue(undefined),
      query: jest.fn().mockResolvedValue({
        rows: [{ order_date: new Date(2026, 2, 1), sales: 120 }],
      }),
      end: jest.fn().mockResolvedValue(undefined),
    }));

    const result = await service.queryDataset(dataset.id, {
      tableName: 'Sales',
      dimensions: [],
      measures: [],
      limit: 100,
    });

    expect(result.rows).toEqual([{ order_date: '2026-03-01', sales: 120 }]);
  });
});
