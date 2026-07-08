import {
  Optional,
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
  OperationLogEntity,
} from '../../database';
import { CreateDashboardDto } from './dto/create-dashboard.dto';
import { PreviewDashboardDto } from './dto/preview-dashboard.dto';
import { AnalysisService } from '../analysis/analysis.service';
import { QueryDashboardsDto } from './dto/query-dashboards.dto';
import { SaveDashboardConfigDto } from './dto/save-dashboard-config.dto';
import { SaveDashboardVersionDto } from './dto/save-dashboard-version.dto';
import { UpdateDashboardDto } from './dto/update-dashboard.dto';

type DashboardConfig = {
  canvasStyle?: Record<string, unknown>;
  pages?: Array<Record<string, unknown>>;
  currentPageId?: string;
  layout: Array<Record<string, unknown>>;
  components: Array<Record<string, unknown>>;
  filters: Array<Record<string, unknown>>;
  interactions: Array<Record<string, unknown>>;
  drilldowns: Array<Record<string, unknown>>;
};

function formatDashboardDimensionValue(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? String(value) : value.toLocaleDateString('en-CA', { timeZone: 'Asia/Shanghai' });
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (/^\d{4}-\d{2}-\d{2}(?:[T\s]|$)/.test(trimmed)) {
      const parsed = new Date(trimmed);
      return Number.isNaN(parsed.getTime())
        ? trimmed.replace(/[T\s].*$/, '')
        : parsed.toLocaleDateString('en-CA', { timeZone: 'Asia/Shanghai' });
    }
    return trimmed;
  }
  return String(value);
}

function normalizeDashboardMeasure(input: any): any | null {
  if (!input) return null;
  if (typeof input === 'string') {
    const field = input.trim();
    return field ? { field, aggregation: 'SUM', alias: field } : null;
  }
  const field = String(input.field || '').trim();
  if (!field) return null;
  return {
    ...input,
    field,
    aggregation: input.aggregation || 'SUM',
    alias: input.alias || input.field,
  };
}

function dashboardMeasuresForQuery(viewConfig: any): any[] {
  const addList = (items: unknown): any[] => Array.isArray(items)
    ? items.map((item) => normalizeDashboardMeasure(item)).filter(Boolean)
    : [];
  const chartType = String(viewConfig?.chartType || '');
  if (chartType === 'combo') {
    const comboMeasures = [
      ...addList(viewConfig?.barMeasures),
      ...addList(viewConfig?.lineMeasures),
    ];
    if (comboMeasures.length > 0) return comboMeasures;
  }
  const yMeasures = addList(viewConfig?.yFields);
  if (yMeasures.length > 0) return yMeasures;
  return [
    ...addList(viewConfig?.barMeasures),
    ...addList(viewConfig?.lineMeasures),
  ];
}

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
    @Optional()
    @InjectRepository(OperationLogEntity)
    private readonly operationLogRepository?: Repository<OperationLogEntity>,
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

    const datasetIds = [...new Set(list.map((item) => item.datasetId).filter(Boolean) as string[])];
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
        datasetName: item.datasetId ? (datasetNameMap.get(item.datasetId) ?? '未知数据集') : '未绑定数据集',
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

    const dataset = entity.datasetId
      ? await this.datasetRepository.findOne({ where: { id: entity.datasetId } })
      : null;

    return {
      dashboardId: entity.id,
      dashboardCode: entity.dashboardCode,
      dashboardName: entity.dashboardName,
      description: entity.description,
      coverImageUrl: entity.coverImageUrl,
      datasetId: entity.datasetId,
      datasetName: entity.datasetId ? (dataset?.datasetName ?? '未知数据集') : '未绑定数据集',
      status: entity.status,
      currentVersionNo: entity.currentVersionNo,
      allowExport: entity.allowExport,
      allowDetailView: entity.allowDetailView,
      createdAt: entity.createdAt,
      updatedAt: entity.updatedAt,
    };
  }

  async createDashboard(payload: CreateDashboardDto) {
    const datasetId = payload.datasetId?.trim() || null;
    if (datasetId) await this.assertUsableDashboardDataset(datasetId);
    await this.assertDashboardCodeUnique(payload.dashboardCode);

    const entity = this.dashboardRepository.create({
      dashboardCode: payload.dashboardCode,
      dashboardName: payload.dashboardName,
      description: payload.description ?? null,
      coverImageUrl: payload.coverImageUrl ?? null,
      datasetId,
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

    const nextDatasetId = payload.datasetId === undefined ? entity.datasetId : (payload.datasetId?.trim() || null);
    if (nextDatasetId && nextDatasetId !== entity.datasetId) {
      await this.assertUsableDashboardDataset(nextDatasetId);
    }

    Object.assign(entity, {
      dashboardCode: payload.dashboardCode ?? entity.dashboardCode,
      dashboardName: payload.dashboardName ?? entity.dashboardName,
      description: payload.description ?? entity.description,
      coverImageUrl: payload.coverImageUrl ?? entity.coverImageUrl,
      datasetId: nextDatasetId,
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
          rows: [] as any[],
          total: 0,
          series: [] as any[],
          categories: [] as any[],
        };

        // For chart components with analysisTableId, fetch real data
        const vc = component.viewConfig;
        const measures = dashboardMeasuresForQuery(vc);
        const tableFields = Array.isArray(vc?.tableFields) ? vc.tableFields : [];
        const needsMeasure = !["table"].includes(vc?.chartType);
        const needsDimension = !["table", "metricCard", "gauge", "gaugeFull"].includes(vc?.chartType);
        const hasChartFields =
          vc &&
          vc.analysisTableId &&
          (!needsDimension || vc.xField?.length > 0) &&
          (!needsMeasure || measures.length > 0) &&
          (vc.chartType !== "table" || tableFields.length > 0);
        if (hasChartFields) {
          try {
            const chartId = String(component.id || component.componentCode || base.componentCode);
            const drillState = this.getComponentPayloadRecord((payload as any).drillStates, component);
            const drillLevel = this.getActiveDrillLevel(vc, drillState);
            const activeDimensions = needsDimension
              ? drillLevel
                ? [this.toQueryDimension(drillLevel)]
                : vc.xField
              : [];
            const activeCategoryField = drillLevel ? String(drillLevel.field || '') : vc.xField?.[0];
            const queryPayload: any = {
              tableName: vc.sourceTableName || undefined,
              fields: vc.chartType === "table" ? tableFields : undefined,
              dimensions: activeDimensions,
              measures: vc.chartType === "table" ? [] : measures,
              limit: 5000,
              userId: (payload as any).simulateUserId || (payload as any).userId,
              accessContext: (payload as any).accessContext,
              dashboardId: id,
              chartId,
              inputNodeId: vc.inputNodeId || vc.chartInputNodeId || undefined,
              chartInputNodeId: vc.chartInputNodeId || vc.inputNodeId || undefined,
            };
            const componentFilters = Array.isArray(vc.filters) ? vc.filters : [];
            const payloadFilters = this.getComponentPayloadArray((payload as any).filters, component);
            const interactionFilters = this.getComponentPayloadArray((payload as any).interactionFilters, component);
            const drillPathFilters = this.drillPathToFilters(drillState);
            const activeFilters = [...componentFilters, ...payloadFilters, ...interactionFilters, ...drillPathFilters].filter(
              (f: any) => f && f.field && f.value !== undefined && f.value !== null && f.value !== ''
            );
            if (activeFilters.length > 0) {
              queryPayload.filters = activeFilters.map((f: any) => ({
                operator: f.operator || 'eq',
                ...f,
              }));
            }
            if (vc.sortDirection && vc.sortField) {
              queryPayload.orderBy = [{ field: vc.sortField, direction: vc.sortDirection }];
            }
            const result = await this.analysisService.queryAnalysisData(vc.analysisTableId, queryPayload);
            if ((result as any)?.error) {
              throw new Error(String((result as any).error));
            }
            const rows = result.rows || [];
            base.rows = rows;
            base.total = result.total ?? rows.length;
            base.categories = needsDimension && activeCategoryField
              ? rows.map((r: any) => formatDashboardDimensionValue(r[activeCategoryField]))
              : [];
            base.series = measures.map((m: any) => ({
              name: m.field,
              data: rows.map((r: any) => Number(r[m.field]) || 0),
            }));
          } catch (err: any) {
            const message = err?.message || '图表数据查询失败';
            this.logger.warn(`Failed to query chart data for component ${base.componentCode}: ${message}`);
            (base as any).error = message;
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

  private getComponentPayloadArray(payloadMap: unknown, component: any): any[] {
    const value = this.getComponentPayloadRecord(payloadMap, component);
    return Array.isArray(value) ? value : [];
  }

  private getComponentPayloadRecord(payloadMap: unknown, component: any): any {
    if (!payloadMap || typeof payloadMap !== 'object') return undefined;
    const map = payloadMap as Record<string, unknown>;
    const ids = [component?.id, component?.componentCode, component?.componentId]
      .filter((item) => item !== undefined && item !== null && item !== '')
      .map((item) => String(item));
    for (const key of ids) {
      if (Object.prototype.hasOwnProperty.call(map, key)) return map[key];
    }
    return undefined;
  }

  private getActiveDrillLevel(viewConfig: any, drillState: any): any | null {
    if (!viewConfig?.drilldown?.enabled || !Array.isArray(viewConfig.drilldown.levels)) return null;
    const levels = viewConfig.drilldown.levels.filter((item: any) => item?.field);
    if (levels.length === 0) return null;
    const rawIndex = Number(drillState?.levelIndex ?? 0);
    const levelIndex = Number.isFinite(rawIndex) ? Math.min(Math.max(Math.floor(rawIndex), 0), levels.length - 1) : 0;
    return levels[levelIndex] || null;
  }

  private toQueryDimension(level: any): any {
    const field = String(level?.field || '').trim();
    const granularity = String(level?.granularity || 'none').trim().toLowerCase();
    if (!field) return '';
    if (!granularity || granularity === 'none') return field;
    return { field, alias: field, granularity };
  }

  private drillPathToFilters(drillState: any): any[] {
    const path = Array.isArray(drillState?.path) ? drillState.path : [];
    return path
      .map((item: any) => {
        const field = String(item?.field || '').trim();
        const value = item?.value;
        if (!field || value === undefined || value === null || value === '') return null;
        const granularity = String(item?.granularity || 'none').toLowerCase();
        const range = this.dateRangeForGranularity(value, granularity);
        if (range) return { field, operator: 'between', value: range };
        return { field, operator: 'eq', value };
      })
      .filter(Boolean);
  }

  private dateRangeForGranularity(value: unknown, granularity: string): [string, string] | null {
    if (!['year', 'quarter', 'month'].includes(granularity)) return null;
    const raw = String(value || '').trim();
    const match = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!match) return null;
    const year = Number(match[1]);
    const month = Number(match[2]);
    if (!Number.isFinite(year) || !Number.isFinite(month)) return null;
    let startMonth = month;
    let endMonth = month;
    if (granularity === 'year') {
      startMonth = 1;
      endMonth = 12;
    } else if (granularity === 'quarter') {
      startMonth = Math.floor((month - 1) / 3) * 3 + 1;
      endMonth = startMonth + 2;
    }
    const start = `${year}-${String(startMonth).padStart(2, '0')}-01`;
    const endDate = new Date(year, endMonth, 0);
    const end = `${year}-${String(endMonth).padStart(2, '0')}-${String(endDate.getDate()).padStart(2, '0')}`;
    return [start, end];
  }

  async getDashboardFilterOptions(
    id: string,
    filterId: string,
    payload: PreviewDashboardDto & { userId?: string; simulateUserId?: string; accessContext?: string } = {},
  ) {
    await this.getDashboardEntity(id);
    const config = await this.getDashboardConfig(id);
    const filterComponent = config.components.find((component: any) =>
      component.id === filterId || component.componentCode === filterId,
    ) as any;

    if (!filterComponent?.filterConfig) {
      throw new NotFoundException('筛选器不存在');
    }

    const chartComponents = config.components.filter((component: any) =>
      component?.viewConfig?.analysisTableId,
    ) as any[];
    const linkageTargets = Array.isArray(filterComponent.filterConfig.linkageTargets)
      ? filterComponent.filterConfig.linkageTargets
      : [];
    const targetMappings = Array.isArray(filterComponent.filterConfig.targetMappings)
      ? filterComponent.filterConfig.targetMappings
      : [];
    const targetChart =
      chartComponents.find((chart: any) => {
        const chartKeys = [chart.id, chart.componentCode].filter(Boolean).map(String);
        return targetMappings.some((mapping: any) =>
          mapping?.status !== 'missing' &&
          mapping?.field &&
          chartKeys.includes(String(mapping.componentId)),
        );
      }) ??
      chartComponents.find((chart: any) =>
        linkageTargets.length === 0 ||
        linkageTargets.includes(chart.id) ||
        linkageTargets.includes(chart.componentCode),
      ) ?? chartComponents[0];

    if (!targetChart?.viewConfig?.analysisTableId) {
      return { field: filterComponent.filterConfig.field || '', options: [] };
    }

    const chartId = targetChart.id || targetChart.componentCode;
    const targetMapping = targetMappings.find((mapping: any) =>
      mapping?.status !== 'missing' &&
      mapping?.field &&
      [targetChart.id, targetChart.componentCode].filter(Boolean).map(String).includes(String(mapping.componentId)),
    );
    const mappedField =
      targetMapping?.field ||
      filterComponent.filterConfig.fieldMapping?.[chartId] ||
      filterComponent.filterConfig.fieldMapping?.[targetChart.componentCode] ||
      filterComponent.filterConfig.field;

    if (!mappedField) return { field: '', options: [] };

    const result = await this.analysisService.queryAnalysisData(targetChart.viewConfig.analysisTableId, {
      tableName: targetChart.viewConfig.sourceTableName || undefined,
      dimensions: [mappedField],
      measures: [],
      limit: 5000,
      userId: payload.simulateUserId || payload.userId,
      accessContext: payload.accessContext,
      dashboardId: id,
      chartId,
      inputNodeId: targetChart.viewConfig.inputNodeId || targetChart.viewConfig.chartInputNodeId || undefined,
      chartInputNodeId: targetChart.viewConfig.chartInputNodeId || targetChart.viewConfig.inputNodeId || undefined,
    });

    const seen = new Set<string>();
    const options = (result.rows || [])
      .map((row: any) => row?.[mappedField])
      .filter((value: any) => value !== undefined && value !== null && value !== '')
      .filter((value: any) => {
        const key = String(value);
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .map((value: any) => ({ label: String(value), value }));

    return { field: mappedField, options };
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
      canvasStyle: {
        width: 1920,
        height: 1080,
        scale: 1,
        backgroundColor: '#f0f2f5',
        backgroundImage: null,
        grid: 10,
      },
      pages: [{ id: 'page_1', name: '页面1', order: 1 }],
      currentPageId: 'page_1',
      layout: [],
      components: [],
      filters: [],
      interactions: [],
      drilldowns: [],
    };
  }

  private normalizePagesFromConfig(
    rawPages: unknown,
    components: Array<Record<string, unknown>>,
    rawCurrentPageId?: unknown,
  ) {
    const pages: Array<Record<string, unknown>> = [];
    const seen = new Set<string>();

    const addPage = (id: string, name?: unknown, order?: unknown) => {
      const trimmedId = id.trim();
      if (!trimmedId || seen.has(trimmedId)) return;
      seen.add(trimmedId);
      const nextOrder = typeof order === 'number' && Number.isFinite(order)
        ? order
        : pages.length + 1;
      pages.push({
        id: trimmedId,
        name: typeof name === 'string' && name.trim()
          ? name.trim()
          : `页面${nextOrder}`,
        order: nextOrder,
      });
    };

    if (Array.isArray(rawPages)) {
      rawPages.forEach((page, index) => {
        if (!page || typeof page !== 'object') return;
        const item = page as Record<string, unknown>;
        const id = typeof item.id === 'string' && item.id.trim()
          ? item.id
          : `page_${index + 1}`;
        addPage(id, item.name, item.order);
      });
    }

    if (!seen.has('page_1')) {
      addPage('page_1', '页面1', 1);
    }

    components.forEach((component) => {
      const pageId = component.pageId;
      if (typeof pageId === 'string' && pageId.trim()) {
        addPage(pageId);
      }
    });

    pages.sort((a, b) => Number(a.order ?? 0) - Number(b.order ?? 0));
    pages.forEach((page, index) => {
      page.order = index + 1;
      if (typeof page.name !== 'string' || !page.name.trim()) {
        page.name = `页面${index + 1}`;
      }
    });

    const requestedCurrentPageId = typeof rawCurrentPageId === 'string'
      ? rawCurrentPageId
      : '';
    const currentPageId = pages.some((page) => page.id === requestedCurrentPageId)
      ? requestedCurrentPageId
      : String(pages[0]?.id ?? 'page_1');

    return { pages, currentPageId };
  }

  private coerceConfig(raw: unknown): DashboardConfig {
    const fallback = this.getDefaultConfig();
    if (!raw || typeof raw !== 'object') return fallback;

    const candidate = raw as Partial<DashboardConfig>;
    const components = Array.isArray(candidate.components) ? candidate.components : fallback.components;
    const pageState = this.normalizePagesFromConfig(candidate.pages, components, candidate.currentPageId);
    return {
      canvasStyle: candidate.canvasStyle && typeof candidate.canvasStyle === 'object'
        ? candidate.canvasStyle
        : fallback.canvasStyle,
      pages: pageState.pages,
      currentPageId: pageState.currentPageId,
      layout: Array.isArray(candidate.layout) ? candidate.layout : fallback.layout,
      components,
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
    const components = payload.components ?? [];
    const pageState = this.normalizePagesFromConfig(
      (payload as any).pages,
      components,
      (payload as any).currentPageId,
    );
    return {
      canvasStyle: (payload as any).canvasStyle ?? this.getDefaultConfig().canvasStyle,
      pages: pageState.pages,
      currentPageId: pageState.currentPageId,
      layout: payload.layout ?? [],
      components,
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
    async deleteDashboard(id: string, operatorUserId?: string): Promise<void> {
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
    await this.writeOperationLog(operatorUserId, 'dashboard', 'delete', 'dashboard', dashboard.id, dashboard.dashboardName, {
      dashboardCode: dashboard.dashboardCode,
    });
  }

  private normalizeOperatorUserId(operatorUserId?: string) {
    return String(operatorUserId || '').trim() || 'system';
  }

  private async writeOperationLog(
    operatorUserId: string | undefined,
    moduleCode: string,
    actionCode: string,
    objectType: string,
    objectId: string | null,
    objectName: string | null,
    requestSnapshot: Record<string, unknown> = {},
  ) {
    if (!this.operationLogRepository) return;
    await this.operationLogRepository.save(this.operationLogRepository.create({
      operatorUserId: this.normalizeOperatorUserId(operatorUserId),
      moduleCode,
      actionCode,
      objectType,
      objectId,
      objectName,
      resultStatus: 'success',
      requestSnapshot,
    }));
  }

}
