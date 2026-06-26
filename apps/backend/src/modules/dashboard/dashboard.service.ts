import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  Logger,
  Inject,
  forwardRef,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Like, Repository } from 'typeorm';
import {
  DashboardAccessRuleEntity,
  DashboardEntity,
  DashboardExportRecordEntity,
  DashboardFavoriteEntity,
  DashboardPublishEntity,
  DashboardPublishLogEntity,
  DashboardRecentEntity,
  DashboardScopeRuleEntity,
  DashboardStatus,
  DashboardTagRelEntity,
  DashboardVersionEntity,
  CommonStatus,
  DataSourceEntity,
  DatasetEntity,
  DatasetFieldEntity,
  DatasetStatus,
  FieldMappingEntity,
  ComputedFieldEntity,
} from '../../database';
import { CreateDashboardDto } from './dto/create-dashboard.dto';
import { PreviewDashboardDto } from './dto/preview-dashboard.dto';
import { AnalysisService } from '../analysis/analysis.service';
import { QueryDashboardsDto } from './dto/query-dashboards.dto';
import { SaveDashboardConfigDto } from './dto/save-dashboard-config.dto';
import { SaveDashboardVersionDto } from './dto/save-dashboard-version.dto';
import { UpdateDashboardDto } from './dto/update-dashboard.dto';

type DashboardConfig = {
  layout: Array<Record<string, unknown>>;
  components: Array<Record<string, unknown>>;
  filters: Array<Record<string, unknown>>;
  interactions: Array<Record<string, unknown>>;
  drilldowns: Array<Record<string, unknown>>;
};

@Injectable()
export class DashboardService {
  private readonly logger = new Logger(DashboardService.name);
    constructor(
    @InjectRepository(DashboardEntity)
    private readonly dashboardRepository: Repository<DashboardEntity>,
    @InjectRepository(DashboardVersionEntity)
    private readonly dashboardVersionRepository: Repository<DashboardVersionEntity>,
    @Inject(forwardRef(() => AnalysisService))
    private readonly analysisService: AnalysisService,
    @InjectRepository(DatasetEntity)
    private readonly datasetRepository: Repository<DatasetEntity>,
    @InjectRepository(DataSourceEntity)
    private readonly dataSourceRepository: Repository<DataSourceEntity>,
    @InjectRepository(DashboardTagRelEntity)
    private readonly dashboardTagRelRepository: Repository<DashboardTagRelEntity>,
    @InjectRepository(DashboardAccessRuleEntity)
    private readonly dashboardAccessRuleRepository: Repository<DashboardAccessRuleEntity>,
    @InjectRepository(DashboardPublishEntity)
    private readonly dashboardPublishRepository: Repository<DashboardPublishEntity>,
    @InjectRepository(DashboardScopeRuleEntity)
    private readonly dashboardScopeRuleRepository: Repository<DashboardScopeRuleEntity>,
    @InjectRepository(DashboardFavoriteEntity)
    private readonly dashboardFavoriteRepository: Repository<DashboardFavoriteEntity>,
    @InjectRepository(DashboardRecentEntity)
    private readonly dashboardRecentRepository: Repository<DashboardRecentEntity>,
    @InjectRepository(DashboardExportRecordEntity)
    private readonly dashboardExportRecordRepository: Repository<DashboardExportRecordEntity>,
    @InjectRepository(DashboardPublishLogEntity)
    private readonly dashboardPublishLogRepository: Repository<DashboardPublishLogEntity>,
    @InjectRepository(DatasetFieldEntity)
    private readonly datasetFieldRepository: Repository<DatasetFieldEntity>,
    @InjectRepository(FieldMappingEntity)
    private readonly fieldMappingRepository: Repository<FieldMappingEntity>,
    @InjectRepository(ComputedFieldEntity)
    private readonly computedFieldRepository: Repository<ComputedFieldEntity>,
  ) {}

  async getDashboards(query: QueryDashboardsDto) {
    const where = query.keyword
      ? [
          { dashboardName: Like(`%${query.keyword}%`) },
          { dashboardCode: Like(`%${query.keyword}%`) },
        ]
      : {};

    const [list, total] = await this.dashboardRepository.findAndCount({
      where,
      order: { createdAt: 'DESC' },
      skip: (query.pageNo - 1) * query.pageSize,
      take: query.pageSize,
    });

    const datasetIds = [...new Set(list.map((item) => item.datasetId))];
    const datasets = datasetIds.length
      ? await this.datasetRepository.find({ where: { id: In(datasetIds) } })
      : [];
    const datasetNameMap = new Map(datasets.map((item) => [item.id, item.datasetName]));

    return {
      list: list.map((item) => ({
        dashboardId: item.id,
        dashboardCode: item.dashboardCode,
        dashboardName: item.dashboardName,
        description: item.description,
        datasetId: item.datasetId,
        datasetName: datasetNameMap.get(item.datasetId) ?? '未知数据集',
        status: item.status,
        currentVersionNo: item.currentVersionNo,
        allowExport: item.allowExport,
        allowDetailView: item.allowDetailView,
        createdAt: item.createdAt,
      })),
      total,
      pageNo: query.pageNo,
      pageSize: query.pageSize,
    };
  }

  async getDashboard(id: string) {
    const entity = await this.dashboardRepository.findOne({ where: { id } });
    if (!entity) throw new NotFoundException('仪表盘不存在');

    const dataset = await this.datasetRepository.findOne({ where: { id: entity.datasetId } });

    return {
      dashboardId: entity.id,
      dashboardCode: entity.dashboardCode,
      dashboardName: entity.dashboardName,
      description: entity.description,
      coverImageUrl: entity.coverImageUrl,
      datasetId: entity.datasetId,
      datasetName: dataset?.datasetName ?? '未知数据集',
      status: entity.status,
      currentVersionNo: entity.currentVersionNo,
      allowExport: entity.allowExport,
      allowDetailView: entity.allowDetailView,
      createdAt: entity.createdAt,
      updatedAt: entity.updatedAt,
    };
  }

  async createDashboard(payload: CreateDashboardDto) {
    await this.assertUsableDashboardDataset(payload.datasetId);
    await this.assertDashboardCodeUnique(payload.dashboardCode);

    const entity = this.dashboardRepository.create({
      dashboardCode: payload.dashboardCode,
      dashboardName: payload.dashboardName,
      description: payload.description ?? null,
      coverImageUrl: payload.coverImageUrl ?? null,
      datasetId: payload.datasetId,
      status: DashboardStatus.DRAFT,
      currentVersionNo: 1,
      allowExport: payload.allowExport ?? false,
      allowDetailView: payload.allowDetailView ?? false,
    });

    const saved = await this.dashboardRepository.save(entity);
    await this.ensureInitialVersion(saved.id);

    return { dashboardId: saved.id };
  }

  async updateDashboard(id: string, payload: UpdateDashboardDto) {
    const entity = await this.getDashboardEntity(id);

    if (payload.dashboardCode && payload.dashboardCode !== entity.dashboardCode) {
      await this.assertDashboardCodeUnique(payload.dashboardCode, id);
    }

    if (payload.datasetId && payload.datasetId !== entity.datasetId) {
      await this.assertUsableDashboardDataset(payload.datasetId);
    }

    Object.assign(entity, {
      dashboardCode: payload.dashboardCode ?? entity.dashboardCode,
      dashboardName: payload.dashboardName ?? entity.dashboardName,
      description: payload.description ?? entity.description,
      coverImageUrl: payload.coverImageUrl ?? entity.coverImageUrl,
      datasetId: payload.datasetId ?? entity.datasetId,
      allowExport: payload.allowExport ?? entity.allowExport,
      allowDetailView: payload.allowDetailView ?? entity.allowDetailView,
      status: payload.status ?? entity.status,
    });

    const saved = await this.dashboardRepository.save(entity);

    return this.getDashboard(saved.id);
  }

  async getDashboardConfig(id: string): Promise<DashboardConfig> {
    await this.getDashboardEntity(id);
    const version = await this.getCurrentVersion(id);
    return this.coerceConfig(version?.configJson);
  }

  async saveDashboardConfig(id: string, payload: SaveDashboardConfigDto) {
    await this.getDashboardEntity(id);
    this.validateConfig(payload);

    const currentVersion = await this.getOrCreateCurrentVersion(id);
    currentVersion.configJson = this.normalizeConfig(payload);
    await this.dashboardVersionRepository.save(currentVersion);

    return true;
  }

  async previewDashboard(id: string, payload: PreviewDashboardDto) {
    const dashboard = await this.getDashboardEntity(id);
    const config = await this.getDashboardConfig(id);

    const enrichedComponents = await Promise.all(
      config.components.map(async (component: any, index: number) => {
        const base = {
          componentCode: String(component.componentCode ?? `component_${index + 1}`),
          componentType: String(component.componentType ?? 'chart'),
          title: String(component.title ?? `组件 ${index + 1}`),
          series: [] as any[],
          categories: [] as any[],
        };

        // For chart components with analysisTableId, fetch real data
        const vc = component.viewConfig;
        if (vc && vc.analysisTableId && vc.xField?.length > 0 && vc.yFields?.length > 0) {
          try {
            const measures = vc.yFields.map((yf: any) => ({
              field: typeof yf === 'string' ? yf : yf.field,
              aggregation: typeof yf === 'string' ? 'SUM' : (yf.aggregation || 'SUM'),
            }));
            const queryPayload: any = {
              tableName: vc.sourceTableName || undefined,
              dimensions: vc.xField,
              measures,
              limit: 5000,
            };
            if (vc.sortDirection && vc.sortField) {
              queryPayload.orderBy = [{ field: vc.sortField, direction: vc.sortDirection }];
            }
            const result = await this.analysisService.queryAnalysisData(vc.analysisTableId, queryPayload);
            const rows = result.rows || [];
            base.categories = rows.map((r: any) => String(r[vc.xField[0]] ?? ''));
            base.series = measures.map((m: any) => ({
              name: m.field,
              data: rows.map((r: any) => Number(r[m.field]) || 0),
            }));
          } catch (err: any) {
            this.logger.warn(`Failed to query chart data for component ${base.componentCode}: ${err.message}`);
          }
        }

        return base;
      })
    );

    return {
      dashboardId: dashboard.id,
      datasetId: dashboard.datasetId,
      filters: payload.filters ?? {},
      components: enrichedComponents,
    };
  }

  async getDashboardVersions(id: string) {
    await this.getDashboardEntity(id);
    return this.dashboardVersionRepository.find({
      where: { dashboardId: id },
      order: { versionNo: 'DESC' },
    });
  }

  async saveDashboardVersion(id: string, payload: SaveDashboardVersionDto) {
    const dashboard = await this.getDashboardEntity(id);
    const currentVersion = await this.getOrCreateCurrentVersion(id);
    const nextVersionNo = dashboard.currentVersionNo + 1;

    currentVersion.isCurrent = false;
    await this.dashboardVersionRepository.save(currentVersion);

    const entity = this.dashboardVersionRepository.create({
      dashboardId: id,
      versionNo: nextVersionNo,
      versionNote: payload.versionNote ?? null,
      configJson: currentVersion.configJson,
      isCurrent: true,
    });

    const savedVersion = await this.dashboardVersionRepository.save(entity);
    dashboard.currentVersionNo = nextVersionNo;
    await this.dashboardRepository.save(dashboard);

    return {
      versionId: savedVersion.id,
      versionNo: savedVersion.versionNo,
    };
  }

  private async getDashboardEntity(id: string) {
    const entity = await this.dashboardRepository.findOne({ where: { id } });
    if (!entity) throw new NotFoundException('仪表盘不存在');
    return entity;
  }

  private async assertUsableDashboardDataset(datasetId: string) {
    const dataset = await this.datasetRepository.findOne({ where: { id: datasetId } });
    if (dataset && dataset.status !== DatasetStatus.ACTIVE) {
      throw new BadRequestException('请选择可用数据集');
    }
    if (dataset) {
      const source = await this.dataSourceRepository.findOne({ where: { id: dataset.sourceId } });
      if (!source) throw new BadRequestException('数据集所属数据源不存在');
      if (source.status !== CommonStatus.ACTIVE) {
        throw new BadRequestException('数据集所属数据源已停用');
      }
    }
    if (!dataset) throw new NotFoundException('数据集不存在');
  }

  private async assertDashboardCodeUnique(dashboardCode: string, excludeId?: string) {
    const exists = await this.dashboardRepository.findOne({ where: { dashboardCode } });
    if (exists && exists.id !== excludeId) {
      throw new ConflictException('仪表盘编码已存在');
    }
  }

  private async ensureInitialVersion(dashboardId: string) {
    const exists = await this.dashboardVersionRepository.findOne({
      where: { dashboardId, versionNo: 1 },
    });

    if (exists) return exists;

    const entity = this.dashboardVersionRepository.create({
      dashboardId,
      versionNo: 1,
      versionNote: '初始版本',
      configJson: this.getDefaultConfig(),
      isCurrent: true,
    });

    return this.dashboardVersionRepository.save(entity);
  }

  private async getCurrentVersion(dashboardId: string) {
    return this.dashboardVersionRepository.findOne({
      where: { dashboardId, isCurrent: true },
    });
  }

  private async getOrCreateCurrentVersion(dashboardId: string) {
    const currentVersion = await this.getCurrentVersion(dashboardId);
    return currentVersion ?? this.ensureInitialVersion(dashboardId);
  }

  private getDefaultConfig(): DashboardConfig {
    return {
      layout: [],
      components: [],
      filters: [],
      interactions: [],
      drilldowns: [],
    };
  }

  private coerceConfig(raw: unknown): DashboardConfig {
    const fallback = this.getDefaultConfig();
    if (!raw || typeof raw !== 'object') return fallback;

    const candidate = raw as Partial<DashboardConfig>;
    return {
      layout: Array.isArray(candidate.layout) ? candidate.layout : fallback.layout,
      components: Array.isArray(candidate.components) ? candidate.components : fallback.components,
      filters: Array.isArray(candidate.filters) ? candidate.filters : fallback.filters,
      interactions: Array.isArray(candidate.interactions)
        ? candidate.interactions
        : fallback.interactions,
      drilldowns: Array.isArray(candidate.drilldowns)
        ? candidate.drilldowns
        : fallback.drilldowns,
    };
  }

  private normalizeConfig(payload: SaveDashboardConfigDto): DashboardConfig {
    return {
      layout: payload.layout ?? [],
      components: payload.components ?? [],
      filters: payload.filters ?? [],
      interactions: payload.interactions ?? [],
      drilldowns: payload.drilldowns ?? [],
    };
  }

  private validateConfig(payload: SaveDashboardConfigDto) {
    const config = this.normalizeConfig(payload);

    if (!Array.isArray(config.layout) || !Array.isArray(config.components)) {
      throw new BadRequestException('配置数据格式不正确');
    }

    const componentCodes = new Set<string>();
    for (const component of config.components) {
      const code = String(component.componentCode ?? '').trim();
      if (!code) {
        throw new BadRequestException('缺少组件 componentCode');
      }

      if (componentCodes.has(code)) {
        throw new BadRequestException('组件编码重复');
      }

      componentCodes.add(code);
    }

    for (const layoutItem of config.layout) {
      const code = String(layoutItem.componentCode ?? '').trim();
      if (!code || !componentCodes.has(code)) {
        throw new BadRequestException('布局组件 componentCode 未在组件列表中定义');
      }
    }
  }
    async deleteDashboard(id: string): Promise<void> {
    const dashboard = await this.dashboardRepository.findOne({ where: { id } });
    if (!dashboard) {
      throw new NotFoundException('看板不存在');
    }
    // 级联删除所有关联记录，避免外键约束导致删除失败
    await Promise.all([
      this.dashboardVersionRepository.delete({ dashboardId: id }),
      this.dashboardTagRelRepository.delete({ dashboardId: id }),
      this.dashboardAccessRuleRepository.delete({ dashboardId: id }),
      this.dashboardPublishRepository.delete({ dashboardId: id }),
      this.dashboardScopeRuleRepository.delete({ dashboardId: id }),
      this.dashboardFavoriteRepository.delete({ dashboardId: id }),
      this.dashboardRecentRepository.delete({ dashboardId: id }),
      this.dashboardExportRecordRepository.delete({ dashboardId: id }),
      this.dashboardPublishLogRepository.delete({ dashboardId: id }),
    ]);
    await this.dashboardRepository.remove(dashboard);

    // 检查该数据集是否还被其他看板引用，如无则级联清理孤儿数据集
    const otherDashboardsCount = await this.dashboardRepository.count({
      where: { datasetId: dashboard.datasetId },
    });
    if (otherDashboardsCount === 0) {
      await this.fieldMappingRepository.delete({ datasetId: dashboard.datasetId });
      await this.computedFieldRepository.delete({ datasetId: dashboard.datasetId });
      await this.datasetFieldRepository.delete({ datasetId: dashboard.datasetId });
      await this.datasetRepository.delete({ id: dashboard.datasetId });
    }
  }

}
