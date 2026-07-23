import { DashboardService } from './dashboard.service';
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
      entity.updatedAt = entity.updatedAt ?? new Date();
    }
    const index = this.rows.findIndex((item) => item.id === entity.id);
    if (index >= 0) this.rows[index] = entity;
    else this.rows.push(entity);
    return entity;
  }

  async findOne(options: { where: Partial<T> }): Promise<T | null> {
    return this.rows.find((row) => this.matches(row, options.where)) ?? null;
  }

  async find(options?: { where?: Partial<T> | Partial<T>[] }): Promise<T[]> {
    const where = options?.where ?? {};
    return Array.isArray(where)
      ? this.rows.filter((row) => where.some((item) => this.matches(row, item)))
      : this.rows.filter((row) => this.matches(row, where));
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

  async count(options?: { where?: Partial<T> }): Promise<number> {
    const where = options?.where ?? {};
    return this.rows.filter((row) => this.matches(row, where)).length;
  }

  private matches(row: T, where: Partial<T>): boolean {
    return Object.entries(where).every(([key, value]) => row[key] === value);
  }
}

function createService() {
  const dashboards = new MemoryRepository<any>();
  const versions = new MemoryRepository<any>();
  const datasets = new MemoryRepository<any>();
  const dataSources = new MemoryRepository<any>();
  const empty = () => new MemoryRepository<any>();
  const tagRels = empty();
  const accessRules = empty();
  const publishRecords = empty();
  const scopeRules = empty();
  const favorites = empty();
  const recents = empty();
  const exportRecords = empty();
  const publishLogs = empty();
  const datasetFields = empty();
  const fieldMappings = empty();
  const computedFields = empty();
  const operationLogs = empty();
  const service = new DashboardService(
    dashboards as any,
    versions as any,
    { queryAnalysisData: jest.fn() } as any,
    datasets as any,
    dataSources as any,
    tagRels as any,
    accessRules as any,
    publishRecords as any,
    scopeRules as any,
    favorites as any,
    recents as any,
    exportRecords as any,
    publishLogs as any,
    datasetFields as any,
    fieldMappings as any,
    computedFields as any,
    undefined,
    operationLogs as any,
  );
  return { service, dashboards, versions, datasets, dataSources, fieldMappings, computedFields, datasetFields, operationLogs };
}

describe('DashboardService dataset validation', () => {
  it('creates a dashboard without binding a dataset', async () => {
    const { service, dashboards, versions } = createService();

    const result = await service.createDashboard({
      dashboardCode: 'free_dashboard',
      dashboardName: 'Free Dashboard',
    } as any);

    expect(result.dashboardId).toBeDefined();
    expect(dashboards.rows[0].datasetId).toBeNull();
    expect(versions.rows[0].dashboardId).toBe(result.dashboardId);
  });

  it('deletes a dashboard without dataset without touching existing datasets', async () => {
    const { service, dashboards, datasets } = createService();
    await datasets.save({ datasetName: 'Reusable Dataset', status: DatasetStatus.ACTIVE });
    const dashboard = await dashboards.save({
      dashboardCode: 'free_dashboard',
      dashboardName: 'Free Dashboard',
      datasetId: null,
      status: 'DRAFT',
    });

    await service.deleteDashboard(dashboard.id);

    expect(dashboards.rows).toHaveLength(0);
    expect(datasets.rows).toHaveLength(1);
  });

  it('writes the current operator when deleting a dashboard', async () => {
    const { service, dashboards, operationLogs } = createService();
    const dashboard = await dashboards.save({
      dashboardCode: 'delete_me',
      dashboardName: 'Delete Me',
      datasetId: null,
      status: 'DRAFT',
    });

    await service.deleteDashboard(dashboard.id, 'admin1');

    expect(operationLogs.rows).toEqual([
      expect.objectContaining({
        operatorUserId: 'admin1',
        moduleCode: 'dashboard',
        actionCode: 'delete',
        objectType: 'dashboard',
        objectId: dashboard.id,
        objectName: 'Delete Me',
        resultStatus: 'success',
      }),
    ]);
  });

  it('deletes only dashboard assets and keeps the referenced dataset assets', async () => {
    const { service, dashboards, datasets, versions, fieldMappings, computedFields, datasetFields } = createService();
    const dataset = await datasets.save({
      datasetName: 'Reusable Dataset',
      status: DatasetStatus.ACTIVE,
    });
    await fieldMappings.save({ datasetId: dataset.id, physicalFieldName: 'amount' });
    await computedFields.save({ datasetId: dataset.id, fieldCode: 'profit' });
    await datasetFields.save({ datasetId: dataset.id, fieldCode: 'amount' });
    const dashboard = await dashboards.save({
      dashboardCode: 'bound_dashboard',
      dashboardName: 'Bound Dashboard',
      datasetId: dataset.id,
      status: 'DRAFT',
    });
    await versions.save({ dashboardId: dashboard.id, versionNo: 1 });

    await service.deleteDashboard(dashboard.id);

    expect(dashboards.rows).toEqual([]);
    expect(versions.rows).toEqual([]);
    expect(datasets.rows.map((item) => item.id)).toEqual([dataset.id]);
    expect(fieldMappings.rows).toHaveLength(1);
    expect(computedFields.rows).toHaveLength(1);
    expect(datasetFields.rows).toHaveLength(1);
  });

  it('rejects creating a dashboard with an inactive dataset', async () => {
    const { service, datasets, dataSources } = createService();
    const source = await dataSources.save({ sourceName: 'Source', status: CommonStatus.ACTIVE });
    const dataset = await datasets.save({
      datasetName: 'Inactive Dataset',
      sourceId: source.id,
      status: DatasetStatus.INACTIVE,
    });

    await expect(service.createDashboard({
      dashboardCode: 'invalid_dashboard',
      dashboardName: 'Invalid Dashboard',
      datasetId: dataset.id,
    })).rejects.toThrow('可用数据集');
  });

  it('rejects creating a dashboard when the dataset source is inactive', async () => {
    const { service, datasets, dataSources } = createService();
    const source = await dataSources.save({ sourceName: 'Source', status: CommonStatus.INACTIVE });
    const dataset = await datasets.save({
      datasetName: 'Dataset',
      sourceId: source.id,
      status: DatasetStatus.ACTIVE,
    });

    await expect(service.createDashboard({
      dashboardCode: 'invalid_source_dashboard',
      dashboardName: 'Invalid Source Dashboard',
      datasetId: dataset.id,
    })).rejects.toThrow('数据源已停用');
  });
});
