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
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import {
  buildChartDataResult,
  DEFAULT_NEW_DASHBOARD_THEME_ID,
  normalizeDashboardCanvasStyleForLayout,
  normalizeStoredDashboardChartOverrides,
  stableFingerprint,
} from '@sanqingqi/schemas';
import type {
  ChartSpec,
  DashboardPublishBundle,
  DashboardRevisionContext,
  DashboardTemplateOrigin,
  FrozenComponentQueryPlan,
} from '@sanqingqi/schemas';
import { DataSource, In, Like, Repository } from 'typeorm';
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
import { DataService } from '../data/data.service';
import { DashboardResolutionService } from '../dashboard-resolution/dashboard-resolution.service';
import { DashboardRevisionService } from '../dashboard-revision/dashboard-revision.service';
import { DashboardPreviewCacheService } from './dashboard-preview-cache.service';
import { QueryDashboardRevisionsDto } from './dto/query-dashboard-revisions.dto';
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
  templateOrigin?: DashboardTemplateOrigin;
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
  if (chartType === 'metricCard') {
    const metricMeasures = addList(viewConfig?.metricItems);
    if (metricMeasures.length > 0) return metricMeasures;
  }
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

function dashboardMeasureValue(row: Record<string, unknown>, measure: any): unknown {
  const candidates = [
    measure?.field,
    measure?.alias,
    measure?.outputName,
    measure?.name,
    measure?.displayName,
    measure?.field ? `${measure.field}(${measure.aggregation || 'SUM'})` : '',
  ].map((value) => String(value || '').trim()).filter(Boolean);
  for (const key of candidates) {
    const value = row[key];
    if (value !== undefined && value !== null && value !== '') return value;
  }
  return undefined;
}

function normalizeDashboardMeasureRows(rows: any[], measures: any[]): any[] {
  if (!Array.isArray(rows) || rows.length === 0 || !Array.isArray(measures) || measures.length === 0) return rows;
  return rows.map((row) => {
    if (!row || typeof row !== 'object') return row;
    const next = { ...row };
    for (const measure of measures) {
      const field = String(measure?.field || '').trim();
      if (!field || next[field] !== undefined) continue;
      const value = dashboardMeasureValue(next, measure);
      if (value !== undefined) next[field] = value;
    }
    return next;
  });
}

@Injectable()
export class DashboardService {
  private readonly logger = new Logger(DashboardService.name);
  private readonly previewResultCache = new Map<string, { expiresAt: number; value: unknown }>();
  private readonly previewPending = new Map<string, Promise<unknown>>();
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
    private readonly dataService?: DataService,
    @Optional()
    @InjectRepository(OperationLogEntity)
    private readonly operationLogRepository?: Repository<OperationLogEntity>,
    @Optional()
    private readonly dashboardResolutionService?: DashboardResolutionService,
    @Optional()
    private readonly dashboardRevisionService?: DashboardRevisionService,
    @Optional()
    private readonly dashboardPreviewCacheService?: DashboardPreviewCacheService,
    @InjectDataSource()
    private readonly ormDataSource?: DataSource,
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
    return this.syncAnalysisChartDefinitions(await this.getStoredDashboardConfig(id), id);
  }

  private async getStoredDashboardConfig(id: string): Promise<DashboardConfig> {
    const version = await this.getCurrentVersion(id);
    return this.coerceConfig(version?.configJson);
  }

  private async syncAnalysisChartDefinitions(config: DashboardConfig, dashboardId: string): Promise<DashboardConfig> {
    if (typeof (this.dashboardResolutionService as any)?.resolveComponent !== 'function') return config;
    const components = await Promise.all(config.components.map(async (component: any) => {
      const viewConfig = component?.viewConfig;
      const analysisTableId = String(viewConfig?.analysisTableId || '').trim();
      const analysisStepId = String(viewConfig?.analysisStepId || '').trim();
      if (!analysisTableId || !analysisStepId) return component;
      const componentId = String(component.id || component.componentCode || component.componentId || '').trim();
      let result: any;
      try {
        result = await this.dashboardResolutionService!.resolveComponent(
          { dashboardId, componentId, analysisTableId, analysisStepId },
          this.dashboardOwnedDefinitionState(viewConfig),
          (config.canvasStyle ?? {}) as any,
        );
      } catch (error: any) {
        const message = error?.message || '分析表图表同步失败';
        this.logger.warn(`Failed to resolve analysis component ${componentId || '(unknown)'}: ${message}`);
        return {
          ...component,
          viewConfig: {
            ...(viewConfig && typeof viewConfig === 'object' ? viewConfig : {}),
            analysisSyncError: {
              componentId,
              code: 'RESOLUTION_FAILED',
              message,
              missingFields: [],
              retryable: true,
            },
          },
        };
      }
      const definition = result?.definition && typeof result.definition === 'object'
        ? result.definition as Record<string, unknown>
        : viewConfig;
      return {
        ...component,
        viewConfig: this.resolvedViewConfig(definition, viewConfig, result),
      };
    }));

    return { ...config, components };
  }

  private dashboardOwnedDefinitionState(viewConfig: any): Record<string, unknown> {
    const owned: Record<string, unknown> = {};
    for (const key of ['titleOverride', 'dashboardOverrides', 'dashboardFilterBindings', 'dashboardVisualOverrides']) {
      if (viewConfig?.[key] !== undefined) owned[key] = viewConfig[key];
    }
    if (Number(viewConfig?.metricCardSchemaVersion) === 2 && viewConfig?.metricCardLayout) {
      owned.metricCardLayout = viewConfig.metricCardLayout;
      owned.metricCardSchemaVersion = 2;
    }
    return owned;
  }

  private resolvedViewConfig(definition: Record<string, unknown>, previous: any, result: any): Record<string, unknown> {
    const analysisVisualDefaults = definition.analysisVisualDefaults && typeof definition.analysisVisualDefaults === 'object'
      ? definition.analysisVisualDefaults as Record<string, unknown>
      : {};
    const next: Record<string, unknown> = {
      ...definition,
      ...analysisVisualDefaults,
      filters: Array.isArray(definition.analysisFilters) ? definition.analysisFilters : [],
      customStyle: analysisVisualDefaults,
      availableFilterFields: Array.isArray(result?.projection?.outputFields) ? result.projection.outputFields : previous?.availableFilterFields,
      analysisDefinitionFingerprint: this.stablePreviewValue(definition),
      analysisSyncError: result?.issue ?? undefined,
    };
    for (const key of ['clickLinkage', 'drilldown', 'titleOverride', 'dashboardFilterBindings', 'dashboardVisualOverrides']) {
      if (previous?.[key] !== undefined) next[key] = previous[key];
    }
    if (result?.status === 'ready' && definition.dashboardOverrides !== undefined) {
      next.dashboardOverrides = normalizeStoredDashboardChartOverrides(definition.dashboardOverrides);
    } else if (previous?.dashboardOverrides !== undefined) {
      next.dashboardOverrides = normalizeStoredDashboardChartOverrides(previous.dashboardOverrides);
    }
    if (Number(previous?.metricCardSchemaVersion) === 2 && previous?.metricCardLayout) {
      next.metricCardLayout = previous.metricCardLayout;
      next.metricCardSchemaVersion = 2;
    }
    const primary = Array.isArray(definition.yFields) ? definition.yFields[0] as Record<string, unknown> | undefined : undefined;
    if (primary) {
      next.valueUnit = primary.unit ?? previous?.valueUnit ?? 'none';
      next.valueSuffix = primary.unitSuffix ?? primary.valueSuffix ?? previous?.valueSuffix ?? '';
      next.decimalPlaces = primary.decimalPlaces ?? previous?.decimalPlaces ?? 0;
      next.aggregation = primary.aggregation ?? previous?.aggregation ?? 'SUM';
      next.yAggregations = Object.fromEntries((definition.yFields as any[]).map((measure) => [measure.field, measure.aggregation || 'SUM']));
    }
    return next;
  }

  async saveDashboardConfig(id: string, payload: SaveDashboardConfigDto, ifMatch?: string) {
    const revisionService = this.dashboardRevisionService;
    if (!revisionService) throw new Error('Dashboard revision service is not configured');
    this.validateConfig(payload);
    const normalized = this.normalizeConfig(payload);

    if (!this.ormDataSource) throw new Error('Dashboard persistence DataSource is not configured');
    const committed = await this.ormDataSource.transaction(async (manager) => {
      const dashboardRepository = manager.getRepository(DashboardEntity);
      const versionRepository = manager.getRepository(DashboardVersionEntity);
      const dashboard = await dashboardRepository.findOne({ where: { id } });
      if (!dashboard) throw new NotFoundException('仪表盘不存在');

      const dashboardName = payload.dashboardName?.trim();
      if (dashboardName) dashboard.dashboardName = dashboardName;

      const expectedConfigRevision = this.parseConfigIfMatch(id, ifMatch);
      const result = await revisionService.compareAndCommitConfig({
        dashboardId: id,
        expectedConfigRevision,
        config: normalized,
        components: normalized.components.map((component: any, index: number) => {
          const viewConfig = component?.viewConfig ?? {};
          return {
            componentId: String(component?.id || component?.componentCode || component?.componentId || `component_${index + 1}`),
            analysisTableId: viewConfig.analysisTableId ? String(viewConfig.analysisTableId) : undefined,
            inputNodeId: viewConfig.inputNodeId ? String(viewConfig.inputNodeId) : undefined,
            datasetId: viewConfig.datasetId ? String(viewConfig.datasetId) : undefined,
          };
        }),
      }, manager);

      const currentVersion = await this.getOrCreateCurrentVersionWithRepository(id, versionRepository);
      currentVersion.configJson = normalized;
      await versionRepository.save(currentVersion);
      await dashboardRepository.save(dashboard);
      return result;
    });
    this.clearDashboardPreviewCache(id);
    return committed;
  }

  async getDashboardRevisions(id: string, query: QueryDashboardRevisionsDto, ifNoneMatch?: string) {
    if (!this.dashboardRevisionService) {
      return { status: 200 as const, etag: undefined, data: null };
    }
    const changes = await this.dashboardRevisionService.readChanges(id, String(query?.sinceJournalRevision || '0'));
    const etag = this.dashboardRevisionEtag(changes);
    const hasDeltas = changes.requiresConfigReload || changes.definitionChangedIds.length > 0 ||
      changes.dataChangedIds.length > 0 || changes.removedIds.length > 0 || changes.syncIssues.length > 0;
    if (ifNoneMatch === etag && !hasDeltas) return { status: 304 as const, etag };
    return { status: 200 as const, etag, data: changes };
  }

  async getDashboardComponentDefinitions(id: string, ids: string) {
    const requestedIds = String(ids || '').split(',').map((item) => item.trim()).filter(Boolean);
    const config = await this.getDashboardConfig(id);
    const revisions = this.dashboardRevisionService
      ? await this.dashboardRevisionService.getRevisionContext(id, requestedIds)
      : null;
    return config.components
      .filter((component: any) => requestedIds.length === 0 || requestedIds.includes(String(component.id || component.componentCode || component.componentId)))
      .map((component: any) => {
        const componentId = String(component.id || component.componentCode || component.componentId || '');
        const revision = revisions?.components.find((item) => item.componentId === componentId);
        return {
          componentId,
          definition: component.viewConfig ?? {},
          issue: (component.viewConfig as any)?.analysisSyncError ?? null,
          revision,
        };
      });
  }

  private parseConfigIfMatch(dashboardId: string, ifMatch?: string): string {
    const match = /^"config:([^:]+):([^"]+)"$/.exec(String(ifMatch || '').trim());
    if (!match || match[1] !== dashboardId) {
      throw new BadRequestException('缺少有效的 If-Match 配置版本');
    }
    return match[2];
  }

  private dashboardRevisionEtag(value: any): string {
    return `"dash:${value.dashboardId}:${value.journalRevision}:${value.dashboardConfigRevision}:${value.dataRevision}:${value.permissionRevision}"`;
  }

  async previewDashboard(id: string, payload: PreviewDashboardDto) {
    if (this.dashboardPreviewCacheService && this.dashboardRevisionService) {
      const dashboard = await this.getDashboardEntity(id);
      const storedConfig = await this.getStoredDashboardConfig(id);
      const selectedComponentIds = this.previewComponentIds(this.selectPreviewComponents(storedConfig, payload));
      const revisionContext = await this.dashboardRevisionService.getRevisionContext(id, selectedComponentIds, { surface: 'admin' } as any);
      const keyParts = this.dashboardPreviewCacheKeyParts(id, 'admin', revisionContext, payload, selectedComponentIds);
      const generation = this.dashboardPreviewGeneration('admin', revisionContext, selectedComponentIds);
      return this.dashboardPreviewCacheService.getOrCreate(
        { dashboardId: id, surface: 'admin', generation, keyParts },
        async () => {
          const config = await this.syncAnalysisChartDefinitions(storedConfig, id);
          return this.previewDashboardFromConfig(dashboard, config, payload, undefined, revisionContext);
        },
      );
    }

    const cacheKey = `${id}:${this.stablePreviewValue(payload ?? {})}`;
    const now = Date.now();
    const cached = this.previewResultCache.get(cacheKey);
    if (cached && cached.expiresAt > now) return cached.value as any;
    const pending = this.previewPending.get(cacheKey);
    if (pending) return pending as any;
    const operation = this.previewDashboardUncached(id, payload)
      .then((value) => {
        this.previewResultCache.set(cacheKey, { expiresAt: Date.now() + 15_000, value });
        return value;
      })
      .finally(() => {
        this.previewPending.delete(cacheKey);
      });
    this.previewPending.set(cacheKey, operation);
    return operation;
  }

  private async previewDashboardUncached(id: string, payload: PreviewDashboardDto) {
    const dashboard = await this.getDashboardEntity(id);
    const config = await this.syncAnalysisChartDefinitions(await this.getStoredDashboardConfig(id), id);
    const selectedComponentIds = this.previewComponentIds(this.selectPreviewComponents(config, payload));
    const revisionContext = this.dashboardRevisionService
      ? await this.dashboardRevisionService.getRevisionContext(id, selectedComponentIds, { surface: 'admin' } as any)
      : undefined;
    return this.previewDashboardFromConfig(dashboard, config, payload, undefined, revisionContext);
  }

  async previewDashboardBundle(
    id: string,
    bundle: DashboardPublishBundle,
    payload: PreviewDashboardDto,
    sampledRevisionContext?: DashboardRevisionContext,
  ) {
    const dashboard = await this.getDashboardEntity(id);
    const config = this.dashboardConfigFromPublishBundle(bundle);
    if (this.dashboardPreviewCacheService && this.dashboardRevisionService) {
      const selectedComponentIds = this.previewComponentIds(this.selectPreviewComponents(config, payload));
      const liveContext = sampledRevisionContext ?? await this.dashboardRevisionService.getRevisionContext(
          id,
          selectedComponentIds,
          { surface: 'portal', publishRevision: bundle.publishRevision } as any,
        );
      const revisionContext = {
        ...liveContext,
        dashboardConfigRevision: bundle.dashboardConfigRevision,
        publishRevision: bundle.publishRevision,
      };
      const keyParts = this.dashboardPreviewCacheKeyParts(id, 'portal', revisionContext, payload, selectedComponentIds);
      const generation = this.dashboardPreviewGeneration('portal', revisionContext, selectedComponentIds);
      return this.dashboardPreviewCacheService.getOrCreate(
        { dashboardId: id, surface: 'portal', generation, keyParts },
        async () => this.previewDashboardFromConfig(dashboard, config, payload, bundle.queryPlans, revisionContext),
      );
    }
    return this.previewDashboardFromConfig(
      dashboard,
      config,
      payload,
      bundle.queryPlans,
      this.revisionContextFromPublishBundle(bundle),
    );
  }

  private async previewDashboardFromConfig(
    dashboard: DashboardEntity,
    config: DashboardConfig,
    payload: PreviewDashboardDto,
    frozenQueryPlans?: Record<string, FrozenComponentQueryPlan>,
    revisionContext?: DashboardRevisionContext | Record<string, any>,
  ) {
    const id = dashboard.id;
    const selectedComponents = this.selectPreviewComponents(config, payload);
    const previewUserScopeFingerprint = this.previewPermissionFingerprint(payload);
    const revisionByComponent = new Map<string, any>(
      (Array.isArray((revisionContext as any)?.components) ? (revisionContext as any).components : [])
        .map((revision: any): [string, any] => [String(revision?.componentId || ''), revision]),
    );
    const componentPlans = selectedComponents.map((component: any, index: number) => {
        const base = {
          componentCode: String(component.componentCode ?? `component_${index + 1}`),
          componentType: String(component.componentType ?? 'chart'),
          title: String(component.title ?? `组件 ${index + 1}`),
          rows: [] as any[],
          total: 0,
          series: [] as any[],
          categories: [] as any[],
          status: 'fresh',
          elapsedMs: 0,
        };

        const vc = component.viewConfig;
        const runtimeChartSpec = vc?.chartSpecSnapshot?.version === 2
          ? vc.chartSpecSnapshot as ChartSpec
          : vc?.chartSpec?.version === 2
            ? vc.chartSpec as ChartSpec
            : undefined;
        const runtimeQueryPlan = runtimeChartSpec && vc?.queryPlanSnapshot && typeof vc.queryPlanSnapshot === 'object'
          ? vc.queryPlanSnapshot as Record<string, any>
          : runtimeChartSpec && vc?.queryPlan && typeof vc.queryPlan === 'object'
            ? vc.queryPlan as Record<string, any>
          : undefined;
        const runtimeChartType = runtimeChartSpec?.chartType || vc?.chartType;
        const measures = dashboardMeasuresForQuery(vc);
        const tableFields = Array.isArray(vc?.tableFields) ? vc.tableFields : [];
        const needsMeasure = !["table"].includes(runtimeChartType);
        const needsDimension = !["table", "metricCard", "gauge", "gaugeFull"].includes(runtimeChartType);
        const runtimeDataSource = runtimeChartSpec?.dataSource;
        const hasRuntimePlan = Boolean(runtimeChartSpec && runtimeQueryPlan);
        const isAnalysisChartSource = runtimeDataSource?.kind === 'analysis'
          || vc?.sourceRef?.kind === 'analysisChart'
          || Boolean(vc?.analysisTableId);
        const hasChartFields = hasRuntimePlan
          ? Boolean(
              runtimeDataSource &&
              (!needsDimension || (runtimeQueryPlan?.dimensions?.length ?? 0) > 0) &&
              (!needsMeasure || (runtimeQueryPlan?.measures?.length ?? 0) > 0) &&
              (runtimeChartType !== "table" || tableFields.length > 0)
            )
          : Boolean(
              vc &&
              (vc.analysisTableId || vc.datasetId) &&
              (!needsDimension || vc.xField?.length > 0) &&
              (!needsMeasure || measures.length > 0) &&
              (vc.chartType !== "table" || tableFields.length > 0)
            );
        if (!hasChartFields) return { base, component, vc, measures, needsDimension };
        try {
            const chartId = String(component.id || component.componentCode || base.componentCode);
            const componentRevision = this.dashboardPreviewComponentRevision(
              revisionByComponent,
              component,
              chartId,
              base.componentCode,
            );
            const sourceRevision = this.firstDashboardRevisionValue(
              vc?.sourceRevision,
              (runtimeDataSource as any)?.sourceRevision,
              componentRevision?.definitionRevision,
            );
            const dataRevision = this.firstDashboardRevisionValue(
              (revisionContext as any)?.dataRevision,
              vc?.dataRevision,
              componentRevision?.dataDependencyRevision,
            );
            const permissionRevision = this.firstDashboardRevisionValue(
              (revisionContext as any)?.permissionRevision,
              vc?.permissionRevision,
            );
            const drillState = this.getComponentPayloadRecord((payload as any).drillStates, component);
            const drillLevel = this.getActiveDrillLevel(vc, drillState);
            const configuredDimensions = hasRuntimePlan
              ? runtimeQueryPlan!.dimensions
              : vc.xField;
            const activeDimensions = needsDimension
              ? drillLevel
                ? [this.toQueryDimension(drillLevel)]
                : configuredDimensions
              : [];
            const configuredCategory = activeDimensions?.[0];
            const activeCategoryField = drillLevel
              ? String(drillLevel.field || '')
              : typeof configuredCategory === 'string'
                ? configuredCategory
                : String(configuredCategory?.field || '');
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
              inputNodeId: runtimeQueryPlan?.inputNodeId || vc.inputNodeId || vc.chartInputNodeId || undefined,
              chartInputNodeId: runtimeQueryPlan?.inputNodeId || vc.chartInputNodeId || vc.inputNodeId || undefined,
              ...(sourceRevision ? { sourceRevision } : {}),
              ...(dataRevision ? { dataRevision } : {}),
              ...(permissionRevision ? { permissionRevision } : {}),
              userScopeFingerprint: previewUserScopeFingerprint,
            };
            const componentFilters = hasRuntimePlan && Array.isArray(runtimeQueryPlan!.filters)
              ? runtimeQueryPlan!.filters
              : Array.isArray(vc.filters) ? vc.filters : [];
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
            const frozenPlan = this.getFrozenQueryPlan(frozenQueryPlans, chartId, base.componentCode, component);
            if (frozenPlan) {
              queryPayload.flowConfig = frozenPlan.flowSnapshot;
              queryPayload.inputNodeId = frozenPlan.inputNodeId || queryPayload.inputNodeId;
              queryPayload.chartInputNodeId = frozenPlan.inputNodeId || queryPayload.chartInputNodeId;
            }
            const sourcePlanSort = frozenPlan?.sort || (hasRuntimePlan ? runtimeQueryPlan!.sort : undefined);
            if (!isAnalysisChartSource && vc.sortDirection && vc.sortField) {
              queryPayload.orderBy = [{ field: vc.sortField, direction: vc.sortDirection }];
            }
            if (!queryPayload.orderBy && sourcePlanSort?.field) {
              queryPayload.orderBy = [{
                field: sourcePlanSort.field,
                direction: sourcePlanSort.direction || 'desc',
              }];
            }
            const cacheFields = this.collectDashboardPreviewCacheFields(vc, {
              activeDimensions,
              tableFields,
              measures,
              activeFilters,
              orderBy: queryPayload.orderBy,
            });
            if (cacheFields.length > 0) queryPayload.cacheFields = cacheFields;
            let effectiveRuntimeQueryPlan: Record<string, any> | undefined;
            if (hasRuntimePlan) {
              const runtimeDimensions = activeDimensions.map((dimension: any, index: number) => {
                const field = typeof dimension === 'string' ? dimension : String(dimension?.field || '');
                return {
                  ...(typeof dimension === 'object' && dimension ? dimension : {}),
                  id: String(dimension?.id || field || `dimension_${index + 1}`),
                  field,
                };
              }).filter((dimension: any) => dimension.field);
              const runtimeSort = queryPayload.orderBy?.[0] || runtimeQueryPlan!.sort;
              const runtimeCacheFields = [...new Set([
                ...(Array.isArray(runtimeQueryPlan!.cacheFields) ? runtimeQueryPlan!.cacheFields : []),
                ...cacheFields,
              ].map((field) => String(field || '').trim()).filter(Boolean))];
              effectiveRuntimeQueryPlan = {
                ...runtimeQueryPlan,
                chartId,
                dimensions: runtimeDimensions,
                filters: activeFilters,
                sort: runtimeSort,
                cacheFields: runtimeCacheFields,
              };
              effectiveRuntimeQueryPlan.fingerprint = stableFingerprint({
                chartId,
                inputNodeId: effectiveRuntimeQueryPlan.inputNodeId,
                dimensions: effectiveRuntimeQueryPlan.dimensions,
                measures: effectiveRuntimeQueryPlan.measures,
                filters: effectiveRuntimeQueryPlan.filters,
                sort: effectiveRuntimeQueryPlan.sort,
                cacheFields: effectiveRuntimeQueryPlan.cacheFields,
              });
              queryPayload.queryPlan = effectiveRuntimeQueryPlan;
              queryPayload.cacheFields = runtimeCacheFields;
            }
            return {
              base,
              component,
              vc,
              measures,
              needsDimension,
              activeCategoryField,
              chartId,
              queryPayload,
              chartSpec: runtimeChartSpec,
              queryPlan: effectiveRuntimeQueryPlan,
              publishedQuerySnapshot: frozenPlan ? {
                analysisTableId: runtimeDataSource?.kind === 'analysis'
                  ? String(runtimeDataSource.analysisTableId)
                  : vc.analysisTableId ? String(vc.analysisTableId) : '',
                datasetId: runtimeDataSource?.kind === 'dataset'
                  ? String(runtimeDataSource.datasetId)
                  : vc.datasetId ? String(vc.datasetId) : '',
                selectedTable: vc.sourceTableName || queryPayload.tableName || undefined,
                sourceTableName: vc.sourceTableName || undefined,
                inputNodeId: frozenPlan.inputNodeId || queryPayload.inputNodeId,
                sourceRevision: queryPayload.sourceRevision || vc.sourceRevision || undefined,
                sourceFingerprint: vc.sourceFingerprint || undefined,
                dataRevision: queryPayload.dataRevision || undefined,
                permissionRevision: queryPayload.permissionRevision || undefined,
                userScopeFingerprint: queryPayload.userScopeFingerprint || undefined,
                flowSnapshot: frozenPlan.flowSnapshot,
                frozenQueryPlan: frozenPlan,
                queryPlanSnapshot: effectiveRuntimeQueryPlan || runtimeQueryPlan,
              } : undefined,
              analysisTableId: runtimeDataSource?.kind === 'analysis'
                ? String(runtimeDataSource.analysisTableId)
                : vc.analysisTableId ? String(vc.analysisTableId) : '',
              datasetId: runtimeDataSource?.kind === 'dataset'
                ? String(runtimeDataSource.datasetId)
                : vc.datasetId ? String(vc.datasetId) : '',
            };
          } catch (err: any) {
            const message = err?.message || '图表查询计划生成失败';
            this.logger.warn(`Failed to prepare chart query for component ${base.componentCode}: ${message}`);
            (base as any).error = message;
            return { base, component, vc, measures, needsDimension };
          }
      });

    const analysisGroups = new Map<string, { analysisTableId: string; plans: any[] }>();
    componentPlans.forEach((plan: any) => {
      if (!plan.analysisTableId || !plan.queryPayload) return;
      const inputNodeId = String(plan.queryPayload.inputNodeId || plan.queryPayload.chartInputNodeId || 'default');
      const publishedKey = plan.publishedQuerySnapshot
        ? stableFingerprint({
            flowSnapshot: plan.publishedQuerySnapshot.flowSnapshot,
            datasetId: plan.publishedQuerySnapshot.datasetId,
            selectedTable: plan.publishedQuerySnapshot.selectedTable,
          })
        : 'live';
      const groupKey = plan.analysisTableId + ':' + inputNodeId + ':' + publishedKey;
      const group = analysisGroups.get(groupKey) || { analysisTableId: plan.analysisTableId, plans: [] as any[] };
      group.plans.push(plan);
      analysisGroups.set(groupKey, group);
    });
    const analysisResults = new Map<string, any>();
    await Promise.all([...analysisGroups.values()].map(async ({ analysisTableId, plans }) => {
      const publishedSnapshot = plans.find((plan) => plan.publishedQuerySnapshot)?.publishedQuerySnapshot;
      const batchQuery = publishedSnapshot
        ? (this.analysisService as any).queryPublishedAnalysisDataBatch?.bind(this.analysisService)
        : (this.analysisService as any).queryAnalysisDataBatch?.bind(this.analysisService);
      const singleQuery = publishedSnapshot
        ? (this.analysisService as any).queryPublishedAnalysisData?.bind(this.analysisService)
        : (this.analysisService as any).queryAnalysisData?.bind(this.analysisService);
      if (typeof batchQuery !== 'function') {
        await Promise.all(plans.map(async (plan) => {
          try {
            if (typeof singleQuery !== 'function') throw new Error('发布快照查询服务未初始化');
            const result = publishedSnapshot
              ? await singleQuery(plan.publishedQuerySnapshot, plan.queryPayload)
              : await singleQuery(analysisTableId, plan.queryPayload);
            analysisResults.set(plan.chartId, result);
          } catch (error: any) {
            analysisResults.set(plan.chartId, { error: error?.message || '图表数据查询失败' });
          }
        }));
        return;
      }
      try {
        const requests = plans.map((plan) => ({ key: plan.chartId, payload: plan.queryPayload }));
        const results = publishedSnapshot
          ? await batchQuery(publishedSnapshot, requests)
          : await batchQuery(analysisTableId, requests);
        plans.forEach((plan) => analysisResults.set(plan.chartId, results[plan.chartId]));
      } catch (batchError: any) {
        this.logger.warn(`Batch query failed for analysis ${analysisTableId}; falling back to component queries: ${batchError?.message || batchError}`);
        await Promise.all(plans.map(async (plan) => {
          try {
            if (typeof singleQuery !== 'function') throw new Error('发布快照查询服务未初始化');
            const result = publishedSnapshot
              ? await singleQuery(plan.publishedQuerySnapshot, plan.queryPayload)
              : await singleQuery(analysisTableId, plan.queryPayload);
            analysisResults.set(plan.chartId, result);
          } catch (error: any) {
            analysisResults.set(plan.chartId, { error: error?.message || '图表数据查询失败' });
          }
        }));
      }
    }));

    const enrichedComponents = await Promise.all(
      componentPlans.map(async (plan: any) => {
        const { base, measures, needsDimension, activeCategoryField, chartSpec, queryPlan } = plan;
        if (!plan.queryPayload) return base;
        const queryStartedAt = Date.now();
        try {
            const result = plan.analysisTableId
              ? analysisResults.get(plan.chartId)
              : await this.queryDashboardDataset(plan.datasetId, plan.queryPayload);
            if (!result) throw new Error('图表数据查询未返回结果');
            if ((result as any)?.error) {
              throw new Error(String((result as any).error));
            }
            const sourceRows = Array.isArray(result.rows) ? result.rows : [];
            if (chartSpec) {
              const runtimeResult = buildChartDataResult(chartSpec, sourceRows, {
                sourceFingerprint: queryPlan?.fingerprint,
              });
              Object.assign(base, runtimeResult);
              base.total = result.total ?? runtimeResult.rows.length;
              (base as any).status = result.status || result.cacheStatus || 'fresh';
              (base as any).elapsedMs = Number(result.elapsedMs ?? Date.now() - queryStartedAt);
              return base;
            }
            const rows = normalizeDashboardMeasureRows(sourceRows, measures);
            base.rows = rows;
            base.total = result.total ?? rows.length;
            base.categories = needsDimension && activeCategoryField
              ? rows.map((r: any) => formatDashboardDimensionValue(r[activeCategoryField]))
              : [];
            base.series = measures.map((m: any) => ({
              name: m.field,
              data: rows.map((r: any) => Number(dashboardMeasureValue(r, m)) || 0),
            }));
            (base as any).status = result.status || result.cacheStatus || 'fresh';
            (base as any).elapsedMs = Number(result.elapsedMs ?? Date.now() - queryStartedAt);
          } catch (err: any) {
            const message = err?.message || '图表数据查询失败';
            this.logger.warn(`Failed to query chart data for component ${base.componentCode}: ${message}`);
            (base as any).error = message;
            (base as any).status = 'error';
            (base as any).elapsedMs = Date.now() - queryStartedAt;
            if (chartSpec) {
              (base as any).state = 'query-error';
              (base as any).diagnostics = [{
                chartId: chartSpec.id,
                code: 'QUERY_ERROR',
                message,
              }];
              (base as any).sourceFingerprint = queryPlan?.fingerprint || '';
            }
          }
        return base;
      }),
    );

    return {
      dashboardId: dashboard.id,
      datasetId: dashboard.datasetId,
      filters: payload.filters ?? {},
      components: enrichedComponents,
      cache: {
        hitCount: enrichedComponents.filter((component: any) => component?.status === 'cacheHit').length,
        missCount: enrichedComponents.filter((component: any) => component?.status !== 'cacheHit').length,
      },
    };
  }

  private revisionContextFromPublishBundle(bundle: DashboardPublishBundle): Record<string, any> {
    return {
      dashboardId: bundle.dashboardId,
      dashboardConfigRevision: bundle.dashboardConfigRevision,
      journalRevision: bundle.publishRevision,
      dataRevision: bundle.dataRevision,
      permissionRevision: bundle.permissionRevision,
      publishRevision: bundle.publishRevision,
      components: Object.values(bundle.components ?? {}).map((snapshot: any) => ({
        componentId: String(snapshot?.componentId || ''),
        definitionRevision: String(snapshot?.sourceRevision || snapshot?.sourceFingerprint || '0'),
        dataDependencyRevision: String(snapshot?.dataRevision || bundle.dataRevision || '0'),
      })),
    };
  }

  private dashboardConfigFromPublishBundle(bundle: DashboardPublishBundle): DashboardConfig {
    const snapshot = (bundle.dashboardSnapshot ?? {}) as Record<string, unknown>;
    const components = Array.isArray(snapshot.components) ? snapshot.components : [];
    const normalizedCanvasStyle = normalizeDashboardCanvasStyleForLayout({
      ...(snapshot.canvasStyle && typeof snapshot.canvasStyle === 'object'
        ? structuredClone(snapshot.canvasStyle) as Record<string, unknown>
        : {}),
      layoutMode: bundle.layoutMode,
    });
    return {
      ...snapshot,
      canvasStyle: normalizedCanvasStyle,
      pages: Array.isArray(snapshot.pages) ? structuredClone(snapshot.pages as Array<Record<string, unknown>>) : [],
      currentPageId: typeof snapshot.currentPageId === 'string' ? snapshot.currentPageId : undefined,
      layout: Array.isArray(snapshot.layout) ? structuredClone(snapshot.layout as Array<Record<string, unknown>>) : [],
      components: components.map((component) => {
        const source = structuredClone(component) as Record<string, unknown>;
        const componentId = this.componentIdentity(source);
        const runtimeSnapshot = componentId ? bundle.components?.[componentId] : undefined;
        const definition = componentId ? bundle.resolvedDefinitions?.[componentId] : undefined;
        if (runtimeSnapshot) {
          const baseViewConfig = definition
            ? {
                ...(source.viewConfig && typeof source.viewConfig === 'object' ? source.viewConfig as Record<string, unknown> : {}),
                ...structuredClone(definition),
              }
            : source.viewConfig;
          source.viewConfig = this.applyPublishedComponentSnapshot(baseViewConfig, runtimeSnapshot as Record<string, unknown>);
        } else if (definition) {
          source.viewConfig = {
            ...(source.viewConfig && typeof source.viewConfig === 'object' ? source.viewConfig as Record<string, unknown> : {}),
            ...structuredClone(definition),
          };
        }
        return source;
      }),
      filters: Array.isArray(snapshot.filters) ? structuredClone(snapshot.filters as Array<Record<string, unknown>>) : [],
      interactions: Array.isArray(snapshot.interactions) ? structuredClone(snapshot.interactions as Array<Record<string, unknown>>) : [],
      drilldowns: Array.isArray(snapshot.drilldowns) ? structuredClone(snapshot.drilldowns as Array<Record<string, unknown>>) : [],
    };
  }

  private getFrozenQueryPlan(
    plans: Record<string, FrozenComponentQueryPlan> | undefined,
    chartId: string,
    componentCode: string,
    component: Record<string, unknown>,
  ): FrozenComponentQueryPlan | undefined {
    if (!plans) return undefined;
    for (const key of [
      chartId,
      componentCode,
      this.componentIdentity(component),
    ].filter(Boolean)) {
      const plan = plans[String(key)];
      if (plan) return plan;
    }
    return undefined;
  }

  private applyPublishedComponentSnapshot(viewConfig: unknown, runtimeSnapshot: Record<string, unknown>) {
    const current = viewConfig && typeof viewConfig === 'object' && !Array.isArray(viewConfig)
      ? viewConfig as Record<string, unknown>
      : {};
    const chartSpecSnapshot = runtimeSnapshot.chartSpecSnapshot;
    const queryPlanSnapshot = runtimeSnapshot.queryPlanSnapshot;
    return {
      ...current,
      sourceRef: this.cloneValue(runtimeSnapshot.sourceRef),
      sourceRevision: runtimeSnapshot.sourceRevision,
      sourceFingerprint: runtimeSnapshot.sourceFingerprint,
      dataRevision: runtimeSnapshot.dataRevision,
      permissionRevision: runtimeSnapshot.permissionRevision,
      analysisTableId: runtimeSnapshot.analysisTableId,
      analysisStepId: runtimeSnapshot.analysisStepId,
      chartSpec: this.cloneValue(chartSpecSnapshot),
      chartSpecSnapshot: this.cloneValue(chartSpecSnapshot),
      queryPlan: this.cloneValue(queryPlanSnapshot),
      queryPlanSnapshot: this.cloneValue(queryPlanSnapshot),
      dashboardOverrides: this.cloneValue(runtimeSnapshot.dashboardOverrides),
      dashboardFilterBindings: this.cloneValue(runtimeSnapshot.filterBindings),
      clickLinkage: this.cloneValue(runtimeSnapshot.clickLinkage ?? current.clickLinkage),
      drilldown: this.cloneValue(runtimeSnapshot.drilldown ?? current.drilldown),
    };
  }

  private cloneValue<T>(value: T): T {
    return value === undefined ? value : structuredClone(value);
  }

  private componentIdentity(component: Record<string, unknown>): string {
    return String(component.id || component.componentCode || component.componentId || '').trim();
  }

  private componentAliases(component: Record<string, unknown>): string[] {
    return [component.id, component.componentCode, component.componentId]
      .map((value) => String(value || '').trim())
      .filter((value, index, aliases) => Boolean(value) && aliases.indexOf(value) === index);
  }

  private componentHasAlias(component: Record<string, unknown>, id: unknown): boolean {
    const target = String(id || '').trim();
    return Boolean(target && this.componentAliases(component).includes(target));
  }

  private selectPreviewComponents(config: DashboardConfig, payload: PreviewDashboardDto): Array<Record<string, unknown>> {
    const requestedComponentIds = new Set(
      (Array.isArray((payload as any)?.componentIds) ? (payload as any).componentIds : [])
        .map((value: unknown) => String(value || '').trim())
        .filter(Boolean),
    );
    return requestedComponentIds.size === 0
      ? config.components
      : config.components.filter((component: any) =>
          this.componentAliases(component).some((value) => requestedComponentIds.has(value)),
        );
  }

  private previewComponentIds(components: Array<Record<string, unknown>>): string[] {
    return components.map((component) => this.componentIdentity(component)).filter(Boolean);
  }

  private dashboardPreviewCacheKeyParts(
    dashboardId: string,
    surface: 'admin' | 'portal',
    revisionContext: any,
    payload: PreviewDashboardDto,
    selectedComponentIds: string[],
  ): Record<string, unknown> {
    const revisionByComponent = new Map(
      (Array.isArray(revisionContext?.components) ? revisionContext.components : [])
        .map((component: any) => [String(component.componentId || ''), component]),
    );
    const keyParts: Record<string, unknown> = {
      dashboardId,
      surface,
      dashboardConfigRevision: String(revisionContext?.dashboardConfigRevision ?? '0'),
      dataRevision: String(revisionContext?.dataRevision ?? '0'),
      permissionRevision: String(revisionContext?.permissionRevision ?? '0'),
      components: selectedComponentIds.map((componentId) => {
        const revision = revisionByComponent.get(componentId) || {};
        return {
          componentId,
          definitionRevision: String((revision as any).definitionRevision ?? '0'),
          dataDependencyRevision: String((revision as any).dataDependencyRevision ?? '0'),
        };
      }),
      effectivePermissionFingerprint: this.previewPermissionFingerprint(payload),
      request: {
        filters: (payload as any)?.filters ?? {},
        interactionFilters: (payload as any)?.interactionFilters ?? {},
        drillStates: (payload as any)?.drillStates ?? {},
        componentIds: Array.isArray((payload as any)?.componentIds) ? (payload as any).componentIds : [],
        refreshReason: (payload as any)?.refreshReason ?? '',
      },
    };
    if (surface === 'portal') {
      keyParts.publishRevision = String(revisionContext?.publishRevision ?? (payload as any)?.publishRevision ?? '');
    }
    return keyParts;
  }

  private dashboardPreviewGeneration(
    surface: 'admin' | 'portal',
    revisionContext: any,
    selectedComponentIds: string[],
  ): string {
    return this.stablePreviewValue({
      surface,
      dashboardConfigRevision: String(revisionContext?.dashboardConfigRevision ?? '0'),
      dataRevision: String(revisionContext?.dataRevision ?? '0'),
      permissionRevision: String(revisionContext?.permissionRevision ?? '0'),
      publishRevision: surface === 'portal' ? String(revisionContext?.publishRevision ?? '') : undefined,
      components: selectedComponentIds.map((componentId) => {
        const revision = (Array.isArray(revisionContext?.components) ? revisionContext.components : [])
          .find((item: any) => String(item.componentId || '') === componentId) || {};
        return {
          componentId,
          definitionRevision: String(revision.definitionRevision ?? '0'),
          dataDependencyRevision: String(revision.dataDependencyRevision ?? '0'),
        };
      }),
    });
  }

  private dashboardPreviewComponentRevision(
    revisionByComponent: Map<string, any>,
    component: Record<string, unknown>,
    chartId: string,
    componentCode: string,
  ) {
    for (const key of [
      chartId,
      componentCode,
      this.componentIdentity(component),
      ...this.componentAliases(component),
    ]) {
      const normalized = String(key || '').trim();
      if (!normalized) continue;
      const revision = revisionByComponent.get(normalized);
      if (revision) return revision;
    }
    return undefined;
  }

  private firstDashboardRevisionValue(...values: unknown[]): string | undefined {
    for (const value of values) {
      if (value === undefined || value === null) continue;
      const normalized = String(value).trim();
      if (normalized) return normalized;
    }
    return undefined;
  }

  private previewPermissionFingerprint(payload: PreviewDashboardDto): string {
    return this.stablePreviewValue({
      accessContext: (payload as any)?.accessContext ?? '',
      dataRuleMode: (payload as any)?.dataRuleMode ?? '',
      userId: (payload as any)?.simulateUserId || (payload as any)?.userId || (payload as any)?.currentUserId || '',
    });
  }

  private collectDashboardPreviewCacheFields(
    viewConfig: any,
    input: {
      activeDimensions: any[];
      tableFields: any[];
      measures: any[];
      activeFilters: any[];
      orderBy?: any[];
    },
  ): string[] {
    const fields = new Set<string>();
    const add = (value: unknown) => {
      const field = String(value ?? '').trim();
      if (field) fields.add(field);
    };
    input.tableFields.forEach(add);
    input.activeDimensions.forEach((dimension: any) => add(typeof dimension === 'string' ? dimension : dimension?.field));
    input.measures.forEach((measure: any) => {
      add(measure?.field);
      add(measure?.numeratorField);
      add(measure?.denominatorField);
    });
    input.activeFilters.forEach((filter: any) => add(filter?.field));
    (input.orderBy || []).forEach((order: any) => add(order?.field));
    (Array.isArray(viewConfig?.cacheFields) ? viewConfig.cacheFields : []).forEach(add);
    (Array.isArray(viewConfig?.dashboardFilterBindings) ? viewConfig.dashboardFilterBindings : [])
      .forEach((binding: any) => add(binding?.targetField || binding?.field));
    (Array.isArray(viewConfig?.drilldown?.levels) ? viewConfig.drilldown.levels : [])
      .forEach((level: any) => add(level?.field));
    (Array.isArray(viewConfig?.clickLinkage?.targets) ? viewConfig.clickLinkage.targets : [])
      .forEach((target: any) => add(target?.targetField));
    return [...fields];
  }

  private stablePreviewValue(value: unknown): string {
    if (Array.isArray(value)) return `[${value.map((item) => this.stablePreviewValue(item)).join(',')}]`;
    if (value && typeof value === 'object') {
      const record = value as Record<string, unknown>;
      return `{${Object.keys(record).sort().map((key) => `${JSON.stringify(key)}:${this.stablePreviewValue(record[key])}`).join(',')}}`;
    }
    return JSON.stringify(value) ?? String(value);
  }

  private clearDashboardPreviewCache(dashboardId: string) {
    this.dashboardPreviewCacheService?.clearDashboard(dashboardId);
    const prefix = `${dashboardId}:`;
    [...this.previewResultCache.keys()].forEach((key) => {
      if (key.startsWith(prefix)) this.previewResultCache.delete(key);
    });
    [...this.previewPending.keys()].forEach((key) => {
      if (key.startsWith(prefix)) this.previewPending.delete(key);
    });
  }

  private async queryDashboardDataset(datasetId: string, queryPayload: any) {
    if (!this.dataService) throw new Error('数据集查询服务未初始化');
    return this.dataService.queryDataset(datasetId, queryPayload);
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
    const config = await this.getStoredDashboardConfig(id);
    return this.getDashboardFilterOptionsFromConfig(id, filterId, config, payload);
  }

  async getDashboardFilterOptionsBundle(
    id: string,
    filterId: string,
    bundle: DashboardPublishBundle,
    payload: PreviewDashboardDto & { userId?: string; simulateUserId?: string; accessContext?: string } = {},
  ) {
    await this.getDashboardEntity(id);
    return this.getDashboardFilterOptionsFromConfig(
      id,
      filterId,
      this.dashboardConfigFromPublishBundle(bundle),
      payload,
      bundle.queryPlans,
    );
  }

  private async getDashboardFilterOptionsFromConfig(
    id: string,
    filterId: string,
    config: DashboardConfig,
    payload: PreviewDashboardDto & { userId?: string; simulateUserId?: string; accessContext?: string } = {},
    frozenQueryPlans?: Record<string, FrozenComponentQueryPlan>,
  ) {
    const filterComponent = config.components.find((component: any) =>
      this.componentHasAlias(component, filterId),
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
        const chartKeys = this.componentAliases(chart);
        return targetMappings.some((mapping: any) =>
          mapping?.status !== 'missing' &&
          mapping?.field &&
          chartKeys.includes(String(mapping.componentId)),
        );
      }) ??
      chartComponents.find((chart: any) =>
        linkageTargets.length === 0 ||
        this.componentAliases(chart).some((alias) => linkageTargets.includes(alias)),
      ) ?? chartComponents[0];

    if (!targetChart?.viewConfig?.analysisTableId) {
      return { field: filterComponent.filterConfig.field || '', options: [] };
    }

    const chartId = targetChart.id || targetChart.componentCode;
    const targetMapping = targetMappings.find((mapping: any) =>
      mapping?.status !== 'missing' &&
      mapping?.field &&
      this.componentAliases(targetChart).includes(String(mapping.componentId)),
    );
    const chartAliases = this.componentAliases(targetChart);
    const mappedField =
      targetMapping?.field ||
      chartAliases.map((alias) => filterComponent.filterConfig.fieldMapping?.[alias]).find(Boolean) ||
      filterComponent.filterConfig.field;

    if (!mappedField) return { field: '', options: [] };

    const frozenPlan = this.getFrozenQueryPlan(frozenQueryPlans, String(chartId), String(targetChart.componentCode || ''), targetChart);
    const queryPayload = {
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
      ...(frozenPlan
        ? {
            flowConfig: frozenPlan.flowSnapshot,
            inputNodeId: frozenPlan.inputNodeId,
            chartInputNodeId: frozenPlan.inputNodeId,
          }
        : {}),
    };
    const result = frozenPlan
      ? await (this.analysisService as any).queryPublishedAnalysisData({
          analysisTableId: String(targetChart.viewConfig.analysisTableId),
          datasetId: String(targetChart.viewConfig.datasetId || ''),
          selectedTable: targetChart.viewConfig.sourceTableName || undefined,
          sourceTableName: targetChart.viewConfig.sourceTableName || undefined,
          inputNodeId: frozenPlan.inputNodeId || targetChart.viewConfig.inputNodeId || targetChart.viewConfig.chartInputNodeId || undefined,
          flowSnapshot: frozenPlan.flowSnapshot,
          frozenQueryPlan: frozenPlan,
        }, queryPayload)
      : await this.analysisService.queryAnalysisData(targetChart.viewConfig.analysisTableId, queryPayload);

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
      snapshotVersionId: currentVersion.id,
      snapshotVersionNo: currentVersion.versionNo,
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
    return this.getOrCreateCurrentVersionWithRepository(dashboardId, this.dashboardVersionRepository);
  }

  private async getOrCreateCurrentVersionWithRepository(
    dashboardId: string,
    repository: Repository<DashboardVersionEntity>,
  ) {
    const currentVersion = await repository.findOne({
      where: { dashboardId, isCurrent: true },
    });
    if (currentVersion) return currentVersion;

    const initialVersion = await repository.findOne({
      where: { dashboardId, versionNo: 1 },
    });
    if (initialVersion) return initialVersion;

    return repository.save(repository.create({
      dashboardId,
      versionNo: 1,
      versionNote: '初始版本',
      configJson: this.getDefaultConfig(),
      isCurrent: true,
    }));
  }

  private getDefaultConfig(): DashboardConfig {
    return {
      canvasStyle: {
        width: 1920,
        height: 1080,
        scale: 1,
        backgroundColor: '#f2f6fd',
        backgroundImage: null,
        grid: 10,
        themeId: DEFAULT_NEW_DASHBOARD_THEME_ID,
        themeVersion: 1,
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
    const components = (Array.isArray(candidate.components) ? candidate.components : fallback.components)
      .map((component) => this.normalizeStoredComponent(component));
    const pageState = this.normalizePagesFromConfig(candidate.pages, components, candidate.currentPageId);
    const templateOrigin = this.normalizeTemplateOrigin(candidate.templateOrigin, false);
    const canvasStyle = normalizeDashboardCanvasStyleForLayout(
      candidate.canvasStyle && typeof candidate.canvasStyle === 'object'
        ? candidate.canvasStyle
        : fallback.canvasStyle,
    );
    return {
      canvasStyle,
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
      ...(templateOrigin ? { templateOrigin } : {}),
    };
  }

  private normalizeConfig(payload: SaveDashboardConfigDto): DashboardConfig {
    const components = (payload.components ?? [])
      .map((component) => this.normalizeStoredComponent(component));
    const pageState = this.normalizePagesFromConfig(
      (payload as any).pages,
      components,
      (payload as any).currentPageId,
    );
    const templateOrigin = this.normalizeTemplateOrigin((payload as any).templateOrigin, true);
    const canvasStyle = normalizeDashboardCanvasStyleForLayout(
      ((payload as any).canvasStyle && typeof (payload as any).canvasStyle === 'object')
        ? (payload as any).canvasStyle
        : this.getDefaultConfig().canvasStyle,
    );
    return {
      canvasStyle,
      pages: pageState.pages,
      currentPageId: pageState.currentPageId,
      layout: payload.layout ?? [],
      components,
      filters: payload.filters ?? [],
      interactions: payload.interactions ?? [],
      drilldowns: payload.drilldowns ?? [],
      ...(templateOrigin ? { templateOrigin } : {}),
    };
  }

  private stripTemplatePreviewState(value: unknown): unknown {
    if (Array.isArray(value)) return value.map((item) => this.stripTemplatePreviewState(item));
    if (!value || typeof value !== 'object') return value;
    const forbiddenKeys = new Set(['demoFixtureId', 'previewData', 'previewOnly', 'previewPending']);
    return Object.fromEntries(Object.entries(value as Record<string, unknown>)
      .filter(([key]) => !forbiddenKeys.has(key))
      .map(([key, child]) => [key, this.stripTemplatePreviewState(child)]));
  }

  private normalizeStoredComponent(value: unknown): Record<string, unknown> {
    const component = this.stripTemplatePreviewState(value) as Record<string, unknown>;
    if (!component || typeof component !== 'object' || Array.isArray(component)) return {};
    const currentViewConfig = component.viewConfig;
    if (!currentViewConfig || typeof currentViewConfig !== 'object' || Array.isArray(currentViewConfig)) {
      return component;
    }
    const viewConfig = { ...currentViewConfig } as Record<string, unknown>;
    if (Object.prototype.hasOwnProperty.call(viewConfig, 'dashboardOverrides')) {
      viewConfig.dashboardOverrides = normalizeStoredDashboardChartOverrides(viewConfig.dashboardOverrides);
    }
    return { ...component, viewConfig };
  }

  private normalizeTemplateOrigin(raw: unknown, strict: boolean): DashboardTemplateOrigin | undefined {
    if (raw === undefined || raw === null) return undefined;
    const reject = () => {
      if (strict) throw new BadRequestException('模板来源信息格式不正确');
      return undefined;
    };
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return reject();
    const candidate = raw as Record<string, unknown>;
    const templateId = typeof candidate.templateId === 'string' ? candidate.templateId.trim() : '';
    const templateFingerprint = typeof candidate.templateFingerprint === 'string'
      ? candidate.templateFingerprint.trim()
      : '';
    const templateVersion = Number(candidate.templateVersion);
    const applyMode = candidate.applyMode;
    if (!templateId || !templateFingerprint || !Number.isInteger(templateVersion) || templateVersion < 1) return reject();
    if (applyMode !== 'create' && applyMode !== 'replace') return reject();
    if (!candidate.fieldMappings || typeof candidate.fieldMappings !== 'object' || Array.isArray(candidate.fieldMappings)) return reject();

    const fieldMappings: DashboardTemplateOrigin['fieldMappings'] = {};
    for (const [roleId, value] of Object.entries(candidate.fieldMappings as Record<string, unknown>)) {
      if (!roleId.trim() || !value || typeof value !== 'object' || Array.isArray(value)) return reject();
      const mapping = value as Record<string, unknown>;
      const analysisTableId = typeof mapping.analysisTableId === 'string' ? mapping.analysisTableId.trim() : '';
      const field = typeof mapping.field === 'string' ? mapping.field.trim() : '';
      if (!analysisTableId || !field) return reject();
      fieldMappings[roleId] = { analysisTableId, field };
    }

    return {
      templateId,
      templateVersion,
      templateFingerprint,
      applyMode,
      fieldMappings,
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
