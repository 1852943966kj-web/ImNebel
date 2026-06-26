import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as XLSX from 'xlsx';
import { DataService } from './data.service';
import { CommonStatus, DatasetStatus } from '../../database';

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
  const service = new DataService(
    dataSources as any,
    datasets as any,
    fields as any,
    mappings as any,
    computed as any,
    syncTasks as any,
    dashboards as any,
  );
  return { service, dataSources, datasets, fields, dashboards };
}

function writeWorkbook(rows: Array<Record<string, unknown>>): string {
  const workbook = XLSX.utils.book_new();
  const sheet = XLSX.utils.json_to_sheet(rows);
  XLSX.utils.book_append_sheet(workbook, sheet, 'Sales');
  const filePath = path.join(os.tmpdir(), `dashboard-import-${Date.now()}-${Math.random()}.xlsx`);
  XLSX.writeFile(workbook, filePath);
  return filePath;
}

describe('DataService dashboard integration', () => {
  it('turns an Excel upload into an active dataset with fields and preview rows', async () => {
    const { service, datasets, fields } = createService();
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

      expect(source.configJson.sheets[0].rows).toHaveLength(2);
      expect(datasets.rows).toHaveLength(1);
      expect(datasets.rows[0].datasetCode).toBe('sales_excel_dataset');
      expect(datasets.rows[0].status).toBe(DatasetStatus.ACTIVE);
      expect(fields.rows.map((field) => field.physicalFieldName)).toEqual(['region', 'sales', 'order_date']);

      const preview = await service.previewDataset(datasets.rows[0].id, 'Sales');
      expect(preview.rows).toEqual([
        { region: 'East', sales: 120, order_date: '2026-06-01' },
        { region: 'West', sales: 80, order_date: '2026-06-02' },
      ]);
    } finally {
      fs.rmSync(filePath, { force: true });
    }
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

    await expect(service.deleteDataSource(source.id)).rejects.toThrow('仍有关联数据集');
    expect(dataSources.rows).toHaveLength(1);
  });

  it('queries dataset rows with dimension and measure aggregation', async () => {
    const { service, dataSources, datasets, fields } = createService();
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
});
