import { CommonStatus, DashboardStatus, DatasetStatus } from '../../database';
import { WorkspaceService } from './workspace.service';

class MemoryRepository<T extends Record<string, any>> {
  constructor(public rows: T[] = []) {}

  async find(options?: { where?: any; order?: Record<string, 'ASC' | 'DESC'>; take?: number }): Promise<T[]> {
    let result = [...this.rows];
    const where = options?.where;
    if (Array.isArray(where)) {
      result = result.filter((row) => where.some((item) => this.matchesWhere(row, item)));
    } else if (where) {
      result = result.filter((row) => this.matchesWhere(row, where));
    }
    const orderEntry = Object.entries(options?.order ?? {})[0];
    if (orderEntry) {
      const [field, direction] = orderEntry;
      result.sort((a, b) => {
        const left = new Date(a[field] ?? 0).getTime();
        const right = new Date(b[field] ?? 0).getTime();
        return direction === 'DESC' ? right - left : left - right;
      });
    }
    if (options?.take) result = result.slice(0, options.take);
    return result;
  }

  private matchesWhere(row: T, where: Record<string, any>) {
    return Object.entries(where).every(([key, value]) => {
      const expected = value && typeof value === 'object' && '_value' in value
        ? (value as any)._value
        : value;
      if (Array.isArray(expected)) return expected.includes(row[key]);
      return row[key] === expected;
    });
  }
}

describe('WorkspaceService product task summary', () => {
  function createService(options: {
    sources?: any[];
    datasets?: any[];
    analysisTables?: any[];
    dashboards?: any[];
    publishes?: any[];
    syncLogs?: any[];
  } = {}) {
    const sourceRepository = new MemoryRepository(options.sources ?? [
      {
        id: 'source1',
        sourceName: 'ERP 数据源',
        status: CommonStatus.ACTIVE,
        updatedAt: new Date('2026-07-15T09:00:00.000Z'),
      },
    ]);
    const datasetRepository = new MemoryRepository(options.datasets ?? [
      { id: 'dataset1', datasetName: '销售数据集', status: DatasetStatus.ACTIVE },
    ]);
    const analysisRepository = new MemoryRepository(options.analysisTables ?? [
      {
        id: 'analysis1',
        tableName: '销售分析表',
        status: CommonStatus.ACTIVE,
        updatedAt: new Date('2026-07-15T12:00:00.000Z'),
      },
    ]);
    const dashboardRepository = new MemoryRepository(options.dashboards ?? [
      {
        id: 'dashboard1',
        dashboardName: '库存看板',
        status: DashboardStatus.DRAFT,
        updatedAt: new Date('2026-07-15T11:00:00.000Z'),
      },
      {
        id: 'dashboard2',
        dashboardName: '销售看板',
        status: DashboardStatus.PUBLISHED,
        updatedAt: new Date('2026-07-15T10:00:00.000Z'),
      },
    ]);
    const publishRepository = new MemoryRepository(options.publishes ?? [
      {
        id: 'publish1',
        dashboardId: 'dashboard1',
        publishStatus: DashboardStatus.DRAFT,
        updatedAt: new Date('2026-07-15T11:30:00.000Z'),
      },
      {
        id: 'publish2',
        dashboardId: 'dashboard2',
        publishStatus: DashboardStatus.PUBLISHED,
        updatedAt: new Date('2026-07-15T10:30:00.000Z'),
      },
    ]);
    const syncLogRepository = new MemoryRepository(options.syncLogs ?? [
      {
        id: 'sync1',
        sourceId: 'source1',
        targetName: 'ERP 数据源',
        resultStatus: 'failed',
        failureReason: '连接超时',
        createdAt: new Date('2026-07-15T13:00:00.000Z'),
      },
      {
        id: 'sync2',
        sourceId: 'source2',
        targetName: null,
        resultStatus: 'partial',
        summary: '2 个表同步失败',
        createdAt: new Date('2026-07-15T12:30:00.000Z'),
      },
    ]);
    const service = new WorkspaceService(
      sourceRepository as any,
      datasetRepository as any,
      analysisRepository as any,
      dashboardRepository as any,
      publishRepository as any,
      syncLogRepository as any,
    );
    return { service };
  }

  it('builds a task-oriented summary from existing BI objects with routable paths', async () => {
    const { service } = createService();

    const summary = await service.getSummary();

    expect(summary.recentWork).toEqual([
      {
        id: 'analysis1',
        type: 'analysis',
        name: '销售分析表',
        updatedAt: '2026-07-15T12:00:00.000Z',
        path: '/analysis/tables/analysis1/editor',
      },
      {
        id: 'dashboard1',
        type: 'dashboard',
        name: '库存看板',
        updatedAt: '2026-07-15T11:00:00.000Z',
        path: '/dashboard-center/dashboards/dashboard1/editor',
      },
      {
        id: 'dashboard2',
        type: 'dashboard',
        name: '销售看板',
        updatedAt: '2026-07-15T10:00:00.000Z',
        path: '/dashboard-center/dashboards/dashboard2/editor',
      },
    ]);
    expect(summary.dataAlerts).toEqual([
      {
        sourceId: 'source1',
        sourceName: 'ERP 数据源',
        status: 'FAILED',
        message: '连接超时',
        path: '/data-center?tab=sources&sourceId=source1',
      },
      {
        sourceId: 'source2',
        sourceName: '未知数据源',
        status: 'PARTIAL',
        message: '2 个表同步失败',
        path: '/data-center?tab=sources&sourceId=source2',
      },
    ]);
    expect(summary.pendingPublish).toEqual([
      {
        dashboardId: 'dashboard1',
        dashboardName: '库存看板',
        path: '/publish-center/dashboards/dashboard1',
      },
    ]);
    expect(summary.quickActions).toEqual([
      { key: 'data-source', label: '接入数据源', path: '/data-center?tab=sources' },
      { key: 'analysis', label: '创建分析表', path: '/analysis/tables' },
      { key: 'dashboard', label: '新建看板', path: '/dashboard-center/dashboards' },
    ]);
  });

  it('explains blocked downstream actions instead of showing decorative zero cards', async () => {
    const { service } = createService({
      sources: [],
      datasets: [],
      analysisTables: [],
      dashboards: [],
      publishes: [],
      syncLogs: [],
    });

    await expect(service.getSummary()).resolves.toMatchObject({
      recentWork: [],
      dataAlerts: [],
      pendingPublish: [],
      quickActions: [
        { key: 'data-source', label: '接入数据源', path: '/data-center?tab=sources' },
        {
          key: 'analysis',
          label: '创建分析表',
          path: '/analysis/tables',
          disabledReason: '需要先接入数据源并创建数据集',
        },
        {
          key: 'dashboard',
          label: '新建看板',
          path: '/dashboard-center/dashboards',
          disabledReason: '需要先创建分析表',
        },
      ],
    });
  });
});
