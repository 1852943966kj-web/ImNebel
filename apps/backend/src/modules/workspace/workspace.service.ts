import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import {
  AnalysisTableEntity,
  CommonStatus,
  DashboardEntity,
  DashboardPublishEntity,
  DashboardStatus,
  DataSourceEntity,
  DataSyncLogEntity,
  DatasetEntity,
  DatasetStatus,
} from '../../database';

export type WorkspaceSummary = {
  recentWork: Array<{
    id: string;
    type: 'analysis' | 'dashboard';
    name: string;
    updatedAt: string;
    path: string;
  }>;
  dataAlerts: Array<{
    sourceId: string;
    sourceName: string;
    status: 'FAILED' | 'PARTIAL';
    message: string;
    path: string;
  }>;
  pendingPublish: Array<{
    dashboardId: string;
    dashboardName: string;
    path: string;
  }>;
  quickActions: Array<{
    key: 'data-source' | 'analysis' | 'dashboard';
    label: string;
    path: string;
    disabledReason?: string;
  }>;
};

@Injectable()
export class WorkspaceService {
  constructor(
    @InjectRepository(DataSourceEntity)
    private readonly dataSourceRepository: Repository<DataSourceEntity>,
    @InjectRepository(DatasetEntity)
    private readonly datasetRepository: Repository<DatasetEntity>,
    @InjectRepository(AnalysisTableEntity)
    private readonly analysisTableRepository: Repository<AnalysisTableEntity>,
    @InjectRepository(DashboardEntity)
    private readonly dashboardRepository: Repository<DashboardEntity>,
    @InjectRepository(DashboardPublishEntity)
    private readonly dashboardPublishRepository: Repository<DashboardPublishEntity>,
    @InjectRepository(DataSyncLogEntity)
    private readonly dataSyncLogRepository: Repository<DataSyncLogEntity>,
  ) {}

  async getSummary(): Promise<WorkspaceSummary> {
    const [recentWork, dataAlerts, pendingPublish, quickActions] = await Promise.all([
      this.getRecentWork(),
      this.getDataAlerts(),
      this.getPendingPublish(),
      this.getQuickActions(),
    ]);

    return {
      recentWork,
      dataAlerts,
      pendingPublish,
      quickActions,
    };
  }

  private async getRecentWork(): Promise<WorkspaceSummary['recentWork']> {
    const [analysisTables, dashboards] = await Promise.all([
      this.analysisTableRepository.find({
        order: { updatedAt: 'DESC' },
        take: 6,
      }),
      this.dashboardRepository.find({
        order: { updatedAt: 'DESC' },
        take: 6,
      }),
    ]);

    return [
      ...analysisTables.map((item) => ({
        id: String(item.id),
        type: 'analysis' as const,
        name: item.tableName || '未命名分析表',
        updatedAt: this.toIsoString(item.updatedAt),
        path: `/analysis/tables/${item.id}/editor`,
      })),
      ...dashboards.map((item) => ({
        id: String(item.id),
        type: 'dashboard' as const,
        name: item.dashboardName || '未命名看板',
        updatedAt: this.toIsoString(item.updatedAt),
        path: `/dashboard-center/dashboards/${item.id}/editor`,
      })),
    ]
      .sort((left, right) => Date.parse(right.updatedAt) - Date.parse(left.updatedAt))
      .slice(0, 6);
  }

  private async getDataAlerts(): Promise<WorkspaceSummary['dataAlerts']> {
    const logs = await this.dataSyncLogRepository.find({
      where: [
        { resultStatus: 'failed' },
        { resultStatus: 'partial' },
      ],
      order: { createdAt: 'DESC' },
      take: 10,
    });
    const sourceIds = [...new Set(logs.map((item) => item.sourceId).filter(Boolean))];
    const sources = sourceIds.length
      ? await this.dataSourceRepository.find({ where: { id: In(sourceIds) } })
      : [];
    const sourceNameMap = new Map(sources.map((item) => [String(item.id), item.sourceName]));

    return logs.map((item) => ({
      sourceId: String(item.sourceId),
      sourceName: sourceNameMap.get(String(item.sourceId)) || item.targetName || '未知数据源',
      status: this.normalizeSyncStatus(item.resultStatus),
      message: item.failureReason || item.summary || '数据同步异常，请查看数据源同步记录',
      path: `/data-center?tab=sources&sourceId=${encodeURIComponent(String(item.sourceId))}`,
    }));
  }

  private async getPendingPublish(): Promise<WorkspaceSummary['pendingPublish']> {
    const publishes = await this.dashboardPublishRepository.find({
      order: { updatedAt: 'DESC' },
      take: 20,
    });
    const pendingDashboardIds = publishes
      .filter((item) => item.publishStatus !== DashboardStatus.PUBLISHED)
      .map((item) => String(item.dashboardId));
    const dashboardsFromPublish = pendingDashboardIds.length
      ? await this.dashboardRepository.find({ where: { id: In(pendingDashboardIds) } })
      : [];
    const dashboardMap = new Map(dashboardsFromPublish.map((item) => [String(item.id), item]));

    return pendingDashboardIds
      .map((dashboardId) => {
        const dashboard = dashboardMap.get(dashboardId);
        if (!dashboard) return null;
        return {
          dashboardId,
          dashboardName: dashboard.dashboardName || '未命名看板',
          path: `/publish-center/dashboards/${dashboardId}`,
        };
      })
      .filter((item): item is WorkspaceSummary['pendingPublish'][number] => Boolean(item))
      .slice(0, 6);
  }

  private async getQuickActions(): Promise<WorkspaceSummary['quickActions']> {
    const [sources, datasets, analysisTables] = await Promise.all([
      this.dataSourceRepository.find({
        where: { status: CommonStatus.ACTIVE },
        take: 1,
      }),
      this.datasetRepository.find({
        where: { status: DatasetStatus.ACTIVE },
        take: 1,
      }),
      this.analysisTableRepository.find({
        where: { status: CommonStatus.ACTIVE },
        take: 1,
      }),
    ]);
    const hasSource = sources.length > 0;
    const hasDataset = datasets.length > 0;
    const hasAnalysis = analysisTables.length > 0;

    return [
      { key: 'data-source', label: '接入数据源', path: '/data-center?tab=sources' },
      {
        key: 'analysis',
        label: '创建分析表',
        path: '/analysis/tables',
        ...(!hasSource || !hasDataset
          ? { disabledReason: '需要先接入数据源并创建数据集' }
          : {}),
      },
      {
        key: 'dashboard',
        label: '新建看板',
        path: '/dashboard-center/dashboards',
        ...(!hasAnalysis ? { disabledReason: '需要先创建分析表' } : {}),
      },
    ];
  }

  private normalizeSyncStatus(status: string): 'FAILED' | 'PARTIAL' {
    return String(status).toLowerCase() === 'partial' ? 'PARTIAL' : 'FAILED';
  }

  private toIsoString(value: Date | string | null | undefined): string {
    if (value instanceof Date) return value.toISOString();
    const parsed = new Date(value || 0);
    return Number.isNaN(parsed.getTime()) ? new Date(0).toISOString() : parsed.toISOString();
  }
}
