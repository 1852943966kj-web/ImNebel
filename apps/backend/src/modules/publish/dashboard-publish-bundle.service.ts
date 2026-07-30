import { BadRequestException, ConflictException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  DASHBOARD_PRESENTATION_POLICY,
  DASHBOARD_PRESENTATION_POLICY_VERSION,
  buildChartQueryPlan,
  buildQueryOrderBy,
  canonicalDashboardFilterConfig,
  dashboardThemeRuntimeFingerprint,
  migrateLegacyChartConfigToSpec,
  normalizeDashboardCanvasStyleForLayout,
  normalizeDashboardVisualOverrides,
  normalizeQuerySort,
  resolveDashboardThemeSnapshot,
  stableFingerprint,
  validateChartSpec,
} from '@sanqingqi/schemas';
import type {
  AnalysisChartDefinition,
  ChartSpec,
  DashboardLayoutMode,
  DashboardPublishedComponentSnapshot,
  DashboardPublishedFieldMapping,
  DashboardPublishedRuntimeMappings,
  DashboardPublishBundle,
  DashboardRevisionContext,
  DashboardTokenLayer,
  DashboardThemeRuntimeSnapshot,
  DashboardVisualOverrides,
  FrozenComponentQueryPlan,
  FrozenFilterOptionQueryPlan,
  QueryPlan,
} from '@sanqingqi/schemas';
import type { EntityManager, Repository } from 'typeorm';
import {
  DashboardComponentRevisionEntity,
  DashboardDefinitionResolutionEntity,
  DashboardEntity,
  DashboardPublishBundleEntity,
  DashboardRevisionStateEntity,
  DashboardVersionEntity,
  PermissionRevisionEntity,
} from '../../database';
import { DashboardResolutionService } from '../dashboard-resolution/dashboard-resolution.service';
import { DashboardRevisionService } from '../dashboard-revision/dashboard-revision.service';

export type DashboardPublishCandidate = Omit<DashboardPublishBundle, 'publishRevision' | 'createdAt'> & {
  contextFingerprint: string;
  revisionContext: DashboardRevisionContext;
};

type DashboardSnapshot = Record<string, unknown> & {
  canvasStyle?: Record<string, unknown>;
  components?: Array<Record<string, unknown>>;
};

const TOKEN_LAYER_KEYS = [
  'font',
  'canvas',
  'surface',
  'text',
  'border',
  'spacing',
  'metric',
  'chart',
  'state',
  'tooltip',
  'focus',
] as const;

@Injectable()
export class DashboardPublishBundleService {
  constructor(
    @InjectRepository(DashboardEntity)
    private readonly dashboardRepository: Repository<DashboardEntity>,
    @InjectRepository(DashboardVersionEntity)
    private readonly dashboardVersionRepository: Repository<DashboardVersionEntity>,
    @InjectRepository(DashboardDefinitionResolutionEntity)
    private readonly resolutionRepository: Repository<DashboardDefinitionResolutionEntity>,
    private readonly dashboardResolutionService: DashboardResolutionService,
    private readonly dashboardRevisionService: DashboardRevisionService,
    @Optional()
    @InjectRepository(DashboardPublishBundleEntity)
    private readonly publishBundleRepository?: Repository<DashboardPublishBundleEntity>,
  ) {}

  async buildCandidate(
    dashboardId: string,
    expectedConfigRevision?: string,
  ): Promise<DashboardPublishCandidate> {
    const dashboard = await this.dashboardRepository.findOne({ where: { id: dashboardId } });
    if (!dashboard) throw new NotFoundException('看板不存在');

    const revisionContext = await this.readRevisionContext(dashboardId);
    if (
      expectedConfigRevision !== undefined
      && revisionContext.dashboardConfigRevision !== expectedConfigRevision
    ) {
      throw new ConflictException({
        currentConfigRevision: revisionContext.dashboardConfigRevision,
        expectedConfigRevision,
      });
    }
    const contextFingerprint = this.contextFingerprint(revisionContext);

    const currentVersion = await this.dashboardVersionRepository.findOne({
      where: { dashboardId, isCurrent: true },
      order: { versionNo: 'DESC' },
    } as never);
    if (!currentVersion) throw new BadRequestException('CURRENT_DASHBOARD_CONFIG_MISSING');

    const dashboardSnapshot = this.normalizeSnapshotForLayout(this.clone(this.coerceSnapshot(currentVersion.configJson)));
    const resolvedDefinitions: Record<string, AnalysisChartDefinition> = {};
    const resolutionSnapshots: Record<string, unknown> = {};
    const queryPlans: Record<string, FrozenComponentQueryPlan> = {};
    const filterOptionPlans: Record<string, FrozenFilterOptionQueryPlan> = {};
    const componentSnapshots: Record<string, DashboardPublishedComponentSnapshot> = {};
    const analysisRevisions: Record<string, string> = {};

    for (const component of dashboardSnapshot.components ?? []) {
      const viewConfig = this.objectValue(component.viewConfig);
      const analysisTableId = this.stringValue(viewConfig.analysisTableId);
      const analysisStepId = this.stringValue(viewConfig.analysisStepId);
      if (!analysisTableId || !analysisStepId) continue;

      const componentId = this.componentId(component);
      const result = await this.dashboardResolutionService.resolveComponent(
        this.resolutionBinding(dashboardId, componentId, viewConfig, analysisTableId, analysisStepId),
        this.dashboardOwnedDefinitionState(viewConfig),
        this.objectValue(dashboardSnapshot.canvasStyle) as never,
      ) as any;
      if (result?.status === 'invalidDefinition' || !result?.definition) {
        throw new BadRequestException(result?.issue ?? { code: 'INVALID_DEFINITION', componentId });
      }

      const definition = this.runtimeDefinition(
        componentId,
        result.definition as AnalysisChartDefinition & Record<string, unknown>,
      );
      resolvedDefinitions[componentId] = this.clone(definition);
      analysisRevisions[definition.analysisTableId] = String(definition.sourceRevision ?? '0');
      queryPlans[componentId] = this.buildQueryPlan(componentId, definition, result.projection);
      componentSnapshots[componentId] = this.publishedComponentSnapshot(
        component,
        componentId,
        definition,
        queryPlans[componentId],
        revisionContext,
      );
      component.viewConfig = this.publishedViewConfig(viewConfig, definition, componentSnapshots[componentId]);
      resolutionSnapshots[componentId] = await this.resolutionSnapshot(dashboardId, componentId, {
        ...result,
        definition,
      });
    }

    await this.freezeFilterContracts(
      dashboardSnapshot,
      resolvedDefinitions,
      resolutionSnapshots,
      revisionContext,
      filterOptionPlans,
    );

    const layoutMode = this.resolvePublishedLayoutMode(dashboardSnapshot);
    const canvasStyle = normalizeDashboardCanvasStyleForLayout<Record<string, unknown>>({
      ...this.objectValue(dashboardSnapshot.canvasStyle),
      layoutMode,
    });
    const dashboardOverrides = this.collectDashboardThemeOverrides(dashboardSnapshot);
    const themeTokens = resolveDashboardThemeSnapshot({
      themeId: this.stringValue(canvasStyle.themeId),
      analysisDefaults: this.collectAnalysisThemeDefaults(resolvedDefinitions),
      dashboardOverrides,
    });
    const componentOverrides = normalizeDashboardVisualOverrides(dashboardOverrides).component;
    const themeRuntimeBase: Omit<DashboardThemeRuntimeSnapshot, 'fingerprint'> = {
      id: themeTokens.id,
      version: themeTokens.version,
      mode: themeTokens.mode,
      layoutMode,
      canvas: {
        backgroundColor: this.stringValue(canvasStyle.backgroundColor) || themeTokens.canvas.background,
        backgroundImage: typeof canvasStyle.backgroundImage === 'string' ? canvasStyle.backgroundImage : null,
        backgroundFit: canvasStyle.backgroundFit === 'contain' || canvasStyle.backgroundFit === 'fill'
          ? canvasStyle.backgroundFit
          : 'cover',
        backgroundPosition: this.stringValue(canvasStyle.backgroundPosition) || 'center',
        backgroundOverlay: typeof canvasStyle.backgroundOverlay === 'string' ? canvasStyle.backgroundOverlay : null,
      },
      tokens: themeTokens,
      component: {
        background: themeTokens.surface.component,
        border: themeTokens.panel.innerBorder,
        borderWidth: typeof componentOverrides?.borderWidth === 'number' ? componentOverrides.borderWidth : 1,
        radius: themeTokens.panel.radius,
        shadow: themeTokens.panel.shadow,
      },
    };
    const themeFingerprint = dashboardThemeRuntimeFingerprint(themeRuntimeBase);
    const themeRuntimeSnapshot: DashboardThemeRuntimeSnapshot = {
      ...themeRuntimeBase,
      fingerprint: themeFingerprint,
    };
    const currentContext = await this.readRevisionContext(dashboardId);
    if (this.contextFingerprint(currentContext) !== contextFingerprint) {
      throw new ConflictException({
        currentRevisionContext: currentContext,
        expectedRevisionContext: revisionContext,
      });
    }

    return {
      dashboardId,
      dashboardConfigRevision: revisionContext.dashboardConfigRevision,
      layoutMode,
      dashboardSnapshot,
      components: componentSnapshots,
      runtimeMappings: this.collectRuntimeMappings(dashboardSnapshot),
      resolvedDefinitions,
      resolutionSnapshots,
      queryPlans,
      filterOptionPlans,
      analysisRevisions,
      dataRevision: revisionContext.dataRevision,
      permissionRevision: revisionContext.permissionRevision,
      themeSnapshot: themeRuntimeSnapshot,
      themeFingerprint,
      presentationPolicyVersion: DASHBOARD_PRESENTATION_POLICY_VERSION,
      presentationPolicyFingerprint: stableFingerprint(DASHBOARD_PRESENTATION_POLICY),
      presentationPolicySnapshot: this.clone(DASHBOARD_PRESENTATION_POLICY),
      revisionContext,
      contextFingerprint,
    };
  }

  async assertCandidateStillCurrent(
    candidate: DashboardPublishCandidate,
    manager?: EntityManager,
  ): Promise<void> {
    const current = await this.readRevisionContext(candidate.dashboardId, manager);
    const currentFingerprint = this.contextFingerprint(current);
    if (currentFingerprint !== candidate.contextFingerprint) {
      throw new ConflictException({
        currentRevisionContext: current,
        expectedRevisionContext: candidate.revisionContext,
      });
    }
  }

  async insertBundle(
    manager: EntityManager | undefined,
    candidate: DashboardPublishCandidate,
    publishRevision: string,
    publishedAt: Date,
  ): Promise<DashboardPublishBundleEntity> {
    const repository = manager?.getRepository(DashboardPublishBundleEntity) ?? this.publishBundleRepository;
    if (!repository) throw new Error('DashboardPublishBundle repository unavailable');
    const bundleJson = this.createBundleJson(candidate, publishRevision, publishedAt);
    const entity = repository.create({
      dashboardId: candidate.dashboardId,
      publishRevision,
      themeFingerprint: candidate.themeFingerprint,
      bundleJson: bundleJson as unknown as Record<string, unknown>,
    });
    return repository.save(entity);
  }

  createBundleJson(
    candidate: DashboardPublishCandidate,
    publishRevision: string,
    publishedAt: Date,
  ): DashboardPublishBundle {
    return {
      dashboardId: candidate.dashboardId,
      publishRevision,
      dashboardConfigRevision: candidate.dashboardConfigRevision,
      layoutMode: this.resolvePublishedLayoutMode(candidate.dashboardSnapshot),
      dashboardSnapshot: this.clone(candidate.dashboardSnapshot),
      components: this.clone(candidate.components),
      runtimeMappings: this.clone(candidate.runtimeMappings),
      resolvedDefinitions: this.clone(candidate.resolvedDefinitions),
      resolutionSnapshots: this.clone(candidate.resolutionSnapshots),
      queryPlans: this.clone(candidate.queryPlans),
      filterOptionPlans: this.clone(candidate.filterOptionPlans),
      analysisRevisions: this.clone(candidate.analysisRevisions),
      dataRevision: candidate.dataRevision,
      permissionRevision: candidate.permissionRevision,
      themeSnapshot: this.clone(candidate.themeSnapshot),
      themeFingerprint: candidate.themeFingerprint,
      presentationPolicyVersion: candidate.presentationPolicyVersion,
      presentationPolicyFingerprint: candidate.presentationPolicyFingerprint,
      presentationPolicySnapshot: this.clone(candidate.presentationPolicySnapshot),
      createdAt: publishedAt.toISOString(),
    };
  }

  contextFingerprint(context: DashboardRevisionContext): string {
    return stableFingerprint({
      dashboardConfigRevision: context.dashboardConfigRevision,
      analysisSetFingerprint: context.analysisSetFingerprint,
      dataRevision: context.dataRevision,
      permissionRevision: context.permissionRevision,
      components: [...context.components].sort((left, right) => left.componentId.localeCompare(right.componentId)),
    });
  }

  private async readRevisionContext(
    dashboardId: string,
    manager?: EntityManager,
  ): Promise<DashboardRevisionContext> {
    if (!manager) return this.dashboardRevisionService.getRevisionContext(dashboardId);

    const state = await manager.getRepository(DashboardRevisionStateEntity).findOne({ where: { dashboardId } });
    const permission = await manager.getRepository(PermissionRevisionEntity).findOne({ where: { scopeKey: 'global' } });
    const components = await manager.getRepository(DashboardComponentRevisionEntity).find({ where: { dashboardId } });
    return {
      dashboardId,
      dashboardConfigRevision: state?.configRevision ?? '1',
      journalRevision: state?.journalRevision ?? '0',
      analysisSetFingerprint: state?.analysisSetFingerprint ?? '',
      dataRevision: state?.dataRevision ?? '0',
      permissionRevision: permission?.permissionRevision ?? '0',
      components: components.map((component) => ({
        componentId: component.componentId,
        definitionRevision: component.definitionRevision,
        dataDependencyRevision: component.dataDependencyRevision,
      })),
    };
  }

  private async resolutionSnapshot(dashboardId: string, componentId: string, result: any): Promise<unknown> {
    const stored = await this.resolutionRepository.findOne({ where: { dashboardId, componentId } });
    if (stored) {
      return this.clone({
        resolvedDefinition: stored.resolvedDefinition,
        lastGoodDefinition: stored.lastGoodDefinition,
        sourceRevision: stored.sourceRevision,
        sourceFingerprint: stored.sourceFingerprint,
        status: stored.status,
        issues: stored.issues,
        availableFilterFields: stored.availableFilterFields,
        availableFilterFieldsComplete: result.projection?.outputFieldsComplete !== false,
        lastSuccessAt: stored.lastSuccessAt?.toISOString?.() ?? null,
      });
    }
    return this.clone({
      resolvedDefinition: result.definition ?? null,
      status: result.status ?? 'ready',
      issues: result.issue ? [result.issue] : [],
      availableFilterFields: Array.isArray(result.projection?.outputFields) ? result.projection.outputFields : [],
      availableFilterFieldsComplete: result.projection?.outputFieldsComplete !== false,
    });
  }

  private buildQueryPlan(
    componentId: string,
    definition: AnalysisChartDefinition,
    projection: any,
  ): FrozenComponentQueryPlan {
    const legacyDefinition = definition as AnalysisChartDefinition & Record<string, unknown>;
    const runtimeQueryPlan = this.objectValue(legacyDefinition.queryPlan);
    const legacySort = definition.sortField
      ? normalizeQuerySort({ field: definition.sortField, direction: definition.sortDirection || legacyDefinition.sortOrder })
      : null;
    const dimensions = Array.isArray(runtimeQueryPlan.dimensions) && runtimeQueryPlan.dimensions.length > 0
      ? runtimeQueryPlan.dimensions
      : (Array.isArray(definition.xField) ? definition.xField : []).map((field) => ({ field }));
    const runtimeOrderBy = Array.isArray(runtimeQueryPlan.orderBy) ? runtimeQueryPlan.orderBy : undefined;
    const orderBy = buildQueryOrderBy(dimensions, {
      orderBy: runtimeOrderBy,
      sort: runtimeQueryPlan.sort || legacySort,
    }, {
      allowExplicitWithoutDimensions: definition.chartType === 'table',
    });
    return {
      componentId,
      analysisTableId: definition.analysisTableId,
      inputNodeId: this.stringValue(projection?.inputNodeId) || definition.inputNodeId,
      flowSnapshot: this.clone(projection?.frozenFlowSnapshot ?? null),
      requiredFields: Array.isArray(runtimeQueryPlan.requiredFields)
        ? runtimeQueryPlan.requiredFields.map((field) => this.stringValue(field)).filter(Boolean)
        : this.requiredFields(definition),
      analysisFilters: this.clone(definition.analysisFilters ?? []),
      ...(orderBy.length > 0 ? { orderBy: this.clone(orderBy), sort: this.clone(orderBy[0]) } : {}),
    };
  }

  private resolutionBinding(
    dashboardId: string,
    componentId: string,
    viewConfig: Record<string, unknown>,
    analysisTableId: string,
    analysisStepId: string,
  ): Record<string, unknown> {
    return {
      ...this.clone(viewConfig),
      dashboardId,
      componentId,
      analysisTableId,
      analysisStepId,
    };
  }

  private publishedComponentSnapshot(
    component: Record<string, unknown>,
    componentId: string,
    definition: AnalysisChartDefinition & Record<string, unknown>,
    frozenQueryPlan: FrozenComponentQueryPlan,
    revisionContext: DashboardRevisionContext,
  ): DashboardPublishedComponentSnapshot {
    const viewConfig = this.objectValue(component.viewConfig);
    const chartSpecSnapshot = this.objectValue(definition.chartSpecSnapshot).version === 2
      ? definition.chartSpecSnapshot as ChartSpec
      : definition.chartSpec as ChartSpec | undefined;
    const queryPlanSnapshot = this.objectValue(definition.queryPlanSnapshot).fingerprint
      ? definition.queryPlanSnapshot as QueryPlan
      : definition.queryPlan as QueryPlan | undefined;
    const dashboardOverrides = this.isNonEmptyRecord(definition.dashboardOverrides)
      ? definition.dashboardOverrides as never
      : this.isNonEmptyRecord(viewConfig.dashboardOverrides)
        ? viewConfig.dashboardOverrides as never
        : undefined;
    return {
      componentId,
      sourceRef: this.clone(definition.sourceRef),
      sourceRevision: this.stringValue(definition.sourceRevision),
      sourceFingerprint: this.stringValue(definition.sourceFingerprint),
      analysisTableId: this.stringValue(definition.analysisTableId),
      analysisStepId: this.stringValue(definition.analysisStepId),
      ...(chartSpecSnapshot ? { chartSpecSnapshot: this.clone(chartSpecSnapshot) } : {}),
      ...(queryPlanSnapshot ? { queryPlanSnapshot: this.clone(queryPlanSnapshot) } : {}),
      frozenQueryPlan: this.clone(frozenQueryPlan),
      ...(dashboardOverrides ? { dashboardOverrides: this.clone(dashboardOverrides) } : {}),
      filterBindings: Array.isArray(viewConfig.dashboardFilterBindings)
        ? this.clone(viewConfig.dashboardFilterBindings)
        : [],
      ...(viewConfig.clickLinkage !== undefined ? { clickLinkage: this.clone(viewConfig.clickLinkage) } : {}),
      ...(viewConfig.drilldown !== undefined ? { drilldown: this.clone(viewConfig.drilldown) } : {}),
      dataRevision: revisionContext.dataRevision,
      permissionRevision: revisionContext.permissionRevision,
    };
  }

  private publishedViewConfig(
    viewConfig: Record<string, unknown>,
    definition: AnalysisChartDefinition & Record<string, unknown>,
    snapshot: DashboardPublishedComponentSnapshot,
  ): Record<string, unknown> {
    const viewConfigWithoutDashboardSort = { ...viewConfig };
    delete viewConfigWithoutDashboardSort.sortField;
    delete viewConfigWithoutDashboardSort.sortDirection;
    return {
      ...viewConfigWithoutDashboardSort,
      analysisTableId: definition.analysisTableId,
      analysisStepId: definition.analysisStepId,
      datasetId: definition.datasetId,
      inputNodeId: definition.inputNodeId,
      chartInputNodeId: definition.inputNodeId,
      chartType: definition.chartType,
      title: definition.title,
      xField: this.clone(definition.xField),
      yFields: this.clone(definition.yFields),
      barMeasures: this.clone(definition.barMeasures),
      lineMeasures: this.clone(definition.lineMeasures),
      tableFields: this.clone(definition.tableFields),
      metricItems: this.clone(definition.metricItems),
      metricCardLayout: definition.metricCardLayout,
      analysisFilters: this.clone(definition.analysisFilters),
      analysisVisualDefaults: this.clone(definition.analysisVisualDefaults),
      sourceRef: this.clone(snapshot.sourceRef),
      sourceRevision: snapshot.sourceRevision,
      sourceFingerprint: snapshot.sourceFingerprint,
      chartSpec: snapshot.chartSpecSnapshot ? this.clone(snapshot.chartSpecSnapshot) : undefined,
      chartSpecSnapshot: snapshot.chartSpecSnapshot ? this.clone(snapshot.chartSpecSnapshot) : undefined,
      queryPlan: snapshot.queryPlanSnapshot ? this.clone(snapshot.queryPlanSnapshot) : undefined,
      queryPlanSnapshot: snapshot.queryPlanSnapshot ? this.clone(snapshot.queryPlanSnapshot) : undefined,
      ...(snapshot.dashboardOverrides ? { dashboardOverrides: this.clone(snapshot.dashboardOverrides) } : {}),
    };
  }

  private async freezeFilterContracts(
    snapshot: DashboardSnapshot,
    resolvedDefinitions: Record<string, AnalysisChartDefinition>,
    resolutionSnapshots: Record<string, unknown>,
    revisionContext: DashboardRevisionContext,
    output: Record<string, FrozenFilterOptionQueryPlan>,
  ): Promise<void> {
    const components = snapshot.components ?? [];
    const componentMap = new Map<string, Record<string, unknown>>();
    for (const component of components) {
      for (const alias of this.componentAliases(component)) componentMap.set(alias, component);
    }

    for (const component of components) {
      if (!this.isFilterComponent(component)) continue;
      const filterId = this.componentId(component);
      if (!filterId) throw new BadRequestException('筛选器组件标识缺失');
      const rawConfig = this.objectValue(component.filterConfig);
      const targetMappings = this.materializeFilterTargetMappings(rawConfig, component, components, componentMap);
      const canonical = canonicalDashboardFilterConfig({ ...rawConfig, targetMappings });

      for (const mapping of canonical.targetMappings) {
        const target = componentMap.get(mapping.componentId);
        if (!target || !this.isDataComponent(target)) {
          throw new BadRequestException(`筛选器 ${filterId}：目标组件不存在（${mapping.componentId}）`);
        }
        if (mapping.status === 'missing' || !mapping.field) {
          throw new BadRequestException(`筛选器 ${filterId}：目标字段未配置（${mapping.componentId}）`);
        }
        const targetId = this.componentId(target);
        const availableFields = this.componentAvailableFields(
          target,
          resolvedDefinitions[targetId],
          resolutionSnapshots[targetId],
        );
        const availableFieldsComplete = this.objectValue(resolutionSnapshots[targetId]).availableFilterFieldsComplete !== false;
        if (availableFieldsComplete && !availableFields.has(mapping.field)) {
          throw new BadRequestException(`筛选器 ${filterId}：目标字段不存在（${mapping.componentId}.${mapping.field}）`);
        }
      }

      if (canonical.filterType === 'select' || canonical.filterType === 'checkbox') {
        const source = canonical.optionSource;
        if (source.mode === 'static') {
          if (source.options.length === 0) {
            throw new BadRequestException(`筛选器 ${filterId}：固定选项不能为空`);
          }
        } else {
          if (!source.sourceId || !source.field) {
            throw new BadRequestException(`筛选器 ${filterId}：字段选项来源不完整`);
          }
          output[filterId] = await this.freezeFilterOptionPlan(
            filterId,
            source,
            revisionContext,
          );
        }
      }
      component.filterConfig = canonical;
    }
  }

  private materializeFilterTargetMappings(
    config: Record<string, unknown>,
    filter: Record<string, unknown>,
    components: Array<Record<string, unknown>>,
    componentMap: Map<string, Record<string, unknown>>,
  ): unknown[] {
    if (Object.prototype.hasOwnProperty.call(config, 'targetMappings')) {
      if (!Array.isArray(config.targetMappings)) return [];
      return this.clone(config.targetMappings).map((value: unknown) => {
        const mapping = this.objectValue(value);
        const componentId = this.stringValue(mapping.componentId);
        const field = this.stringValue(mapping.field);
        const target = componentMap.get(componentId);
        return {
          ...mapping,
          componentId,
          field,
          status: target && this.isDataComponent(target) && field ? 'ok' : 'missing',
        };
      });
    }
    const configuredIds = Array.isArray(config.linkageTargets)
      ? config.linkageTargets.map((id) => this.stringValue(id)).filter(Boolean)
      : [];
    const filterPageId = this.stringValue(filter.pageId) || 'page_1';
    const targetIds = configuredIds.length > 0
      ? configuredIds
      : components
          .filter((component) => this.isDataComponent(component))
          .filter((component) => (this.stringValue(component.pageId) || 'page_1') === filterPageId)
          .map((component) => this.componentId(component))
          .filter(Boolean);
    const fieldMapping = this.objectValue(config.fieldMapping);
    return [...new Set(targetIds)].map((targetId) => {
      const target = componentMap.get(targetId);
      const viewConfig = this.objectValue(target?.viewConfig);
      const analysisTableId = this.stringValue(viewConfig.analysisTableId);
      const datasetId = this.stringValue(viewConfig.datasetId);
      const sourceTableName = this.stringValue(viewConfig.sourceTableName);
      return {
        componentId: targetId,
        field: this.stringValue(fieldMapping[targetId]) || this.stringValue(config.field),
        ...(analysisTableId
          ? { sourceType: 'analysis', sourceId: analysisTableId }
          : datasetId
            ? { sourceType: 'dataset', sourceId: datasetId }
            : {}),
        ...(sourceTableName ? { sourceTableName } : {}),
        status: target ? 'ok' : 'missing',
      };
    });
  }

  private async freezeFilterOptionPlan(
    filterId: string,
    source: Extract<ReturnType<typeof canonicalDashboardFilterConfig>['optionSource'], { mode: 'field' }>,
    revisionContext: DashboardRevisionContext,
  ): Promise<FrozenFilterOptionQueryPlan> {
    if (source.sourceType === 'dataset') {
      return {
        filterId,
        sourceType: source.sourceType,
        sourceId: source.sourceId,
        ...(source.sourceTableName ? { sourceTableName: source.sourceTableName } : {}),
        ...(source.inputNodeId ? { inputNodeId: source.inputNodeId } : {}),
        field: source.field,
        sourceRevision: revisionContext.dataRevision,
      };
    }

    let resolved;
    try {
      resolved = await this.dashboardResolutionService.resolveFilterOptionSource(source);
    } catch (error: any) {
      if (error?.code === 'REFERENCE_MISSING') {
        throw new BadRequestException(`筛选器 ${filterId}：字段选项来源不存在（${source.sourceId}）`);
      }
      if (error?.code === 'SOURCE_AMBIGUOUS') {
        throw new BadRequestException(`筛选器 ${filterId}：字段选项来源不明确，请选择分析步骤或输入节点`);
      }
      if (error?.code === 'FIELD_MISSING') {
        throw new BadRequestException(`筛选器 ${filterId}：选项来源字段不存在（${source.field}）`);
      }
      throw new BadRequestException(`筛选器 ${filterId}：字段选项来源无法冻结（${source.sourceId}）`);
    }
    return {
      filterId,
      sourceType: source.sourceType,
      sourceId: source.sourceId,
      ...(resolved.datasetId ? { datasetId: resolved.datasetId } : {}),
      ...(source.sourceTableName ? { sourceTableName: source.sourceTableName } : {}),
      ...(resolved.analysisStepId ? { analysisStepId: resolved.analysisStepId } : {}),
      inputNodeId: resolved.inputNodeId,
      field: source.field,
      ...(resolved.flowSnapshot !== undefined ? { flowSnapshot: this.clone(resolved.flowSnapshot) } : {}),
      sourceRevision: resolved.sourceRevision,
    };
  }

  private componentAvailableFields(
    component: Record<string, unknown> | undefined,
    definition: AnalysisChartDefinition | undefined,
    resolutionSnapshot: unknown,
  ): Set<string> {
    const fields = new Set<string>();
    const add = (value: unknown) => {
      const field = typeof value === 'object' && value && !Array.isArray(value)
        ? this.stringValue((value as Record<string, unknown>).field)
        : this.stringValue(value);
      if (field) fields.add(field);
    };
    const addMany = (value: unknown) => {
      if (Array.isArray(value)) value.forEach(add);
      else add(value);
    };
    const viewConfig = this.objectValue(component?.viewConfig);
    for (const value of [
      viewConfig.xField,
      viewConfig.yFields,
      viewConfig.barMeasures,
      viewConfig.lineMeasures,
      viewConfig.tableFields,
      viewConfig.metricItems,
      viewConfig.availableFilterFields,
    ]) addMany(value);
    if (definition) {
      for (const value of [
        definition.xField,
        definition.yFields,
        definition.barMeasures,
        definition.lineMeasures,
        definition.tableFields,
        definition.metricItems,
        definition.analysisFilters,
      ]) addMany(value);
    }
    addMany(this.objectValue(resolutionSnapshot).availableFilterFields);
    return fields;
  }

  private componentAliases(component: Record<string, unknown>): string[] {
    return [component.id, component.componentCode, component.componentId]
      .map((value) => this.stringValue(value))
      .filter((value, index, aliases) => Boolean(value) && aliases.indexOf(value) === index);
  }

  private componentKind(component: Record<string, unknown>): string {
    return this.stringValue(component.innerType) || this.stringValue(component.componentType);
  }

  private isFilterComponent(component: Record<string, unknown>): boolean {
    return this.componentKind(component) === 'filter';
  }

  private isDataComponent(component: Record<string, unknown>): boolean {
    const kind = this.componentKind(component);
    if (kind === 'chart' || kind === 'metricCard') return true;
    const viewConfig = this.objectValue(component.viewConfig);
    return Boolean(this.stringValue(viewConfig.analysisTableId) && this.stringValue(viewConfig.analysisStepId));
  }

  private collectRuntimeMappings(snapshot: DashboardSnapshot): DashboardPublishedRuntimeMappings {
    const fieldMappings: DashboardPublishedFieldMapping[] = [];
    const componentMap = new Map<string, Record<string, unknown>>();
    for (const component of snapshot.components ?? []) {
      const id = this.componentId(component);
      if (id) componentMap.set(id, component);
      const code = this.stringValue((component as any).componentCode);
      if (code) componentMap.set(code, component);
    }

    for (const component of snapshot.components ?? []) {
      const componentId = this.componentId(component);
      const filterConfig = this.objectValue(component.filterConfig);
      if (Array.isArray(filterConfig.targetMappings)) {
        filterConfig.targetMappings.forEach((mapping: any) => {
          const targetComponentId = this.stringValue(mapping?.componentId);
          const target = componentMap.get(targetComponentId);
          const targetViewConfig = this.objectValue((target as any)?.viewConfig);
          const optionSource = this.objectValue(filterConfig.optionSource);
          const sourceField = this.stringValue(optionSource.field) || this.stringValue(filterConfig.field);
          const targetField = this.stringValue(mapping?.field);
          const targetAnalysisTableId = this.stringValue(targetViewConfig.analysisTableId)
            || (mapping?.sourceType === 'analysis' ? this.stringValue(mapping?.sourceId) : '');
          const targetInputNodeId = this.stringValue(targetViewConfig.inputNodeId)
            || this.stringValue(targetViewConfig.chartInputNodeId);
          const invalidReason = !target
            ? '目标组件不存在'
            : mapping?.status === 'missing'
              ? '字段映射缺失'
              : !targetField
                ? '目标字段未配置'
                : '';
          fieldMappings.push({
            kind: 'filter',
            sourceComponentId: componentId,
            targetComponentId,
            sourceAnalysisTableId: optionSource.sourceType === 'analysis'
              ? this.stringValue(optionSource.sourceId)
              : mapping?.sourceType === 'analysis'
                ? this.stringValue(mapping?.sourceId)
                : targetAnalysisTableId,
            targetAnalysisTableId,
            sourceInputNodeId: this.stringValue(optionSource.inputNodeId) || targetInputNodeId,
            targetInputNodeId,
            sourceField,
            targetField,
            compatibilityStatus: invalidReason ? 'invalid' : 'compatible',
            ...(invalidReason ? { invalidReason } : {}),
            explicit: true,
          });
        });
      }
      const viewConfig = this.objectValue(component.viewConfig);
      const clickLinkage = this.objectValue(viewConfig.clickLinkage);
      if (Array.isArray(clickLinkage.targets)) {
        clickLinkage.targets.forEach((targetConfig: any) => {
          const targetComponentId = this.stringValue(targetConfig?.targetComponentId) || this.stringValue(targetConfig?.componentId);
          const target = componentMap.get(targetComponentId) || componentMap.get(this.stringValue(targetConfig?.componentId));
          const targetViewConfig = this.objectValue((target as any)?.viewConfig);
          const sourceAnalysisTableId = this.stringValue(targetConfig?.sourceAnalysisTableId)
            || this.stringValue(viewConfig.analysisTableId);
          const targetAnalysisTableId = this.stringValue(targetConfig?.targetAnalysisTableId)
            || this.stringValue(targetViewConfig.analysisTableId);
          const sourceInputNodeId = this.stringValue(targetConfig?.sourceInputNodeId)
            || this.stringValue(viewConfig.inputNodeId)
            || this.stringValue(viewConfig.chartInputNodeId);
          const targetInputNodeId = this.stringValue(targetConfig?.targetInputNodeId)
            || this.stringValue(targetViewConfig.inputNodeId)
            || this.stringValue(targetViewConfig.chartInputNodeId);
          const sourceField = this.stringValue(clickLinkage.sourceField);
          const targetField = this.stringValue(targetConfig?.targetField) || sourceField;
          const invalidReason = this.stringValue(targetConfig?.invalidReason)
            || (!target ? '目标组件不存在' : '')
            || (!sourceField ? '来源字段未配置' : '')
            || (!targetField ? '目标字段未配置' : '');
          fieldMappings.push({
            kind: 'click',
            sourceComponentId: this.stringValue(targetConfig?.sourceComponentId) || componentId,
            targetComponentId,
            sourceAnalysisTableId,
            targetAnalysisTableId,
            sourceInputNodeId,
            targetInputNodeId,
            sourceField,
            targetField,
            compatibilityStatus: targetConfig?.compatibilityStatus === 'invalid' || invalidReason
              ? 'invalid'
              : targetConfig?.compatibilityStatus === 'unknown'
                ? 'unknown'
                : 'compatible',
            ...(invalidReason ? { invalidReason } : {}),
            explicit: targetConfig?.explicit === true || clickLinkage.autoGenerated !== true,
          });
        });
      }
      const drilldown = this.objectValue(viewConfig.drilldown);
      if (Array.isArray(drilldown.levels)) {
        drilldown.levels.forEach((level: any) => {
          const field = this.stringValue(level?.field);
          const analysisTableId = this.stringValue(viewConfig.analysisTableId);
          const inputNodeId = this.stringValue(viewConfig.inputNodeId) || this.stringValue(viewConfig.chartInputNodeId);
          fieldMappings.push({
            kind: 'drilldown',
            sourceComponentId: componentId,
            targetComponentId: componentId,
            sourceAnalysisTableId: analysisTableId,
            targetAnalysisTableId: analysisTableId,
            sourceInputNodeId: inputNodeId,
            targetInputNodeId: inputNodeId,
            sourceField: field,
            targetField: field,
            compatibilityStatus: field ? 'compatible' : 'invalid',
            ...(!field ? { invalidReason: '下钻字段未配置' } : {}),
            explicit: true,
          });
        });
      }
    }
    return {
      filters: Array.isArray(snapshot.filters) ? this.clone(snapshot.filters) : [],
      interactions: Array.isArray(snapshot.interactions) ? this.clone(snapshot.interactions) : [],
      drilldowns: Array.isArray(snapshot.drilldowns) ? this.clone(snapshot.drilldowns) : [],
      fieldMappings,
    };
  }

  private resolvePublishedLayoutMode(snapshot: DashboardSnapshot): DashboardLayoutMode {
    return this.objectValue(snapshot.canvasStyle).layoutMode === 'business' ? 'business' : 'commandScreen';
  }

  private normalizeSnapshotForLayout(snapshot: DashboardSnapshot): DashboardSnapshot {
    return {
      ...snapshot,
      canvasStyle: normalizeDashboardCanvasStyleForLayout(this.objectValue(snapshot.canvasStyle)),
    };
  }

  private runtimeDefinition(
    componentId: string,
    definition: AnalysisChartDefinition & Record<string, unknown>,
  ): AnalysisChartDefinition & { chartSpec: ChartSpec; queryPlan: QueryPlan } {
    const existingSpec = this.objectValue(definition.chartSpec);
    const chartSpec = existingSpec.version === 2
      ? this.clone(existingSpec) as ChartSpec
      : migrateLegacyChartConfigToSpec({
          chartId: componentId,
          viewConfig: definition,
          dataSource: {
            kind: 'analysis',
            analysisTableId: definition.analysisTableId,
            inputNodeId: definition.inputNodeId || undefined,
            datasetId: definition.datasetId || undefined,
          },
        });
    const validation = validateChartSpec(chartSpec);
    if (validation.state === 'invalid-config') {
      throw new BadRequestException({
        componentId,
        code: 'INVALID_CHART_CONFIG',
        diagnostics: validation.diagnostics,
      });
    }
    const existingPlan = this.objectValue(definition.queryPlan);
    const queryPlan = existingPlan.fingerprint
      ? this.clone(existingPlan) as QueryPlan
      : buildChartQueryPlan(chartSpec, {
          filters: definition.analysisFilters,
          sort: definition.sortField
            ? { field: definition.sortField, direction: definition.sortDirection }
            : undefined,
        });
    return {
      ...definition,
      chartSpec,
      queryPlan,
    };
  }

  private requiredFields(definition: AnalysisChartDefinition): string[] {
    const fields = [
      ...definition.xField,
      ...definition.yFields.map((measure) => measure.field),
      ...definition.barMeasures.map((measure) => measure.field),
      ...definition.lineMeasures.map((measure) => measure.field),
      ...definition.tableFields,
      ...definition.metricItems.map((measure) => measure.field),
      ...definition.analysisFilters.map((filter) => filter.field),
      definition.sortField,
    ];
    return [...new Set(fields.map((field) => this.stringValue(field)).filter(Boolean))];
  }

  private dashboardOwnedDefinitionState(viewConfig: Record<string, unknown>): Record<string, unknown> {
    const owned: Record<string, unknown> = {};
    for (const key of ['titleOverride', 'dashboardOverrides', 'dashboardFilterBindings', 'dashboardVisualOverrides', 'chartSpecSnapshot', 'queryPlanSnapshot']) {
      if (viewConfig[key] !== undefined) owned[key] = viewConfig[key];
    }
    if (Number(viewConfig.metricCardSchemaVersion) === 2 && viewConfig.metricCardLayout) {
      owned.metricCardLayout = viewConfig.metricCardLayout;
      owned.metricCardSchemaVersion = 2;
    }
    return owned;
  }

  private collectAnalysisThemeDefaults(
    resolvedDefinitions: Record<string, AnalysisChartDefinition>,
  ): DashboardTokenLayer {
    const layer: DashboardTokenLayer = {};
    for (const definition of Object.values(resolvedDefinitions)) {
      const defaults = this.objectValue(definition.analysisVisualDefaults);
      for (const key of TOKEN_LAYER_KEYS) {
        const value = defaults[key];
        if (value && typeof value === 'object' && !Array.isArray(value)) {
          (layer as Record<string, unknown>)[key] = {
            ...(this.objectValue((layer as Record<string, unknown>)[key])),
            ...(value as Record<string, unknown>),
          };
        }
      }
    }
    return layer;
  }

  private collectDashboardThemeOverrides(snapshot: DashboardSnapshot): DashboardVisualOverrides | null {
    const direct = snapshot.dashboardVisualOverrides ?? snapshot.visualOverrides;
    if (direct && typeof direct === 'object') return direct as DashboardVisualOverrides;
    const canvas = this.objectValue(snapshot.canvasStyle);
    const canvasOverrides = canvas.dashboardVisualOverrides ?? canvas.visualOverrides;
    if (canvasOverrides && typeof canvasOverrides === 'object') return canvasOverrides as DashboardVisualOverrides;
    return null;
  }

  private coerceSnapshot(input: unknown): DashboardSnapshot {
    const source = this.objectValue(input);
    return {
      ...source,
      canvasStyle: this.objectValue(source.canvasStyle),
      components: Array.isArray(source.components) ? source.components as Array<Record<string, unknown>> : [],
      layout: Array.isArray(source.layout) ? source.layout : [],
      filters: Array.isArray(source.filters) ? source.filters : [],
      interactions: Array.isArray(source.interactions) ? source.interactions : [],
      drilldowns: Array.isArray(source.drilldowns) ? source.drilldowns : [],
    };
  }

  private componentId(component: Record<string, unknown>): string {
    return this.stringValue(component.id)
      || this.stringValue(component.componentCode)
      || this.stringValue(component.componentId);
  }

  private objectValue(value: unknown): Record<string, unknown> {
    return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
  }

  private isNonEmptyRecord(value: unknown): value is Record<string, unknown> {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
    return Object.keys(value).length > 0;
  }

  private stringValue(value: unknown): string {
    return typeof value === 'string' ? value.trim() : String(value ?? '').trim();
  }

  private clone<T>(value: T): T {
    return value === undefined ? value : structuredClone(value);
  }
}
