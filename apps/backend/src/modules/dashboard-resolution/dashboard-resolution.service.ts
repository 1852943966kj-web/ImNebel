import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  buildChartQueryPlan,
  mergeResolvedDefinition,
  migrateLegacyChartConfigToSpec,
  normalizeAnalysisChartDefinition,
  normalizeStoredDashboardChartOverrides,
  validateDashboardChartOverrides,
  validateChartSpec,
} from '@sanqingqi/schemas';
import type { DashboardChartOverrides, DashboardChartSourceRef, DashboardRenderTokens } from '@sanqingqi/schemas';
import type { Repository } from 'typeorm';
import { AnalysisTableEntity, DashboardComponentDependencyEntity, DashboardDefinitionResolutionEntity } from '../../database/entities';
import { projectAnalysisInput, projectAnalysisInputNode } from './analysis-flow-projection';

type ResolutionDiagnostic = {
  code: string;
  message: string;
  retryable: boolean;
  field?: string;
};

@Injectable()
export class DashboardResolutionService {
  constructor(
    @InjectRepository(AnalysisTableEntity) private readonly analysisRepository: Repository<any>,
    @InjectRepository(DashboardDefinitionResolutionEntity) private readonly resolutionRepository: Repository<any>,
    @InjectRepository(DashboardComponentDependencyEntity) private readonly dependencyRepository: Repository<any>,
  ) {}

  async resolveFilterOptionSource(source: {
    sourceId: string;
    analysisStepId?: string;
    inputNodeId?: string;
    field: string;
  }): Promise<{
    analysisStepId?: string;
    datasetId: string;
    sourceTableName?: string;
    inputNodeId: string;
    availableFields: string[];
    flowSnapshot: unknown;
    sourceRevision: string;
  }> {
    const analysis = await this.analysisRepository.findOne({ where: { id: source.sourceId } });
    if (!analysis) throw Object.assign(new Error('analysis source missing'), { code: 'REFERENCE_MISSING' });

    const analysisStepId = String(source.analysisStepId ?? '').trim();
    const requestedInputNodeId = String(source.inputNodeId ?? '').trim();
    let projection;
    if (analysisStepId) {
      projection = projectAnalysisInput(analysis.flowConfig, analysisStepId);
      if (requestedInputNodeId && projection.inputNodeId !== requestedInputNodeId) {
        throw Object.assign(new Error('analysis source selection mismatch'), { code: 'SOURCE_MISMATCH' });
      }
    } else if (requestedInputNodeId) {
      projection = projectAnalysisInputNode(analysis.flowConfig, requestedInputNodeId);
    } else {
      const chartSteps = this.analysisChartSteps(analysis.flowConfig);
      const inputNodeIds = [...new Set(chartSteps.map((step) => step.inputNodeId).filter(Boolean))];
      if (inputNodeIds.length !== 1) {
        throw Object.assign(new Error('analysis source is ambiguous'), { code: 'SOURCE_AMBIGUOUS' });
      }
      projection = projectAnalysisInputNode(analysis.flowConfig, inputNodeIds[0]);
    }

    const field = String(source.field ?? '').trim();
    if (!field || (projection.outputFieldsComplete && !projection.outputFields.includes(field))) {
      throw Object.assign(new Error('analysis source field missing'), { code: 'FIELD_MISSING', field });
    }
    const sourceRevision = String(analysis.updatedAt?.getTime?.() ?? '').trim();
    if (!sourceRevision) throw Object.assign(new Error('analysis source revision missing'), { code: 'SOURCE_REVISION_MISSING' });
    return {
      ...(analysisStepId ? { analysisStepId } : {}),
      datasetId: String(analysis.datasetId ?? '').trim(),
      inputNodeId: projection.inputNodeId,
      availableFields: [...projection.outputFields],
      flowSnapshot: structuredClone(projection.frozenFlowSnapshot),
      sourceRevision,
    };
  }

  async resolveComponent(binding: Record<string, any>, dashboardOwned: Record<string, unknown>, _theme: DashboardRenderTokens) {
    const previous = await this.resolutionRepository.findOne({ where: { dashboardId: binding.dashboardId, componentId: binding.componentId } });
    const sourceRefResult = this.resolveSourceRef(binding);
    if (!sourceRefResult.sourceRef) {
      return this.failure(binding, previous, sourceRefResult.code, sourceRefResult.missingFields);
    }
    const dashboardOverridesInput = normalizeStoredDashboardChartOverrides(
      this.dashboardChartOverridesInput(binding, dashboardOwned),
    );
    const overrideValidation = validateDashboardChartOverrides(dashboardOverridesInput);
    if (!overrideValidation.valid) {
      return this.failure(
        binding,
        previous,
        'INVALID_DASHBOARD_OVERRIDE',
        overrideValidation.diagnostics.map((item) => item.path),
      );
    }
    const dashboardOverrides = this.isRecord(dashboardOverridesInput)
      ? dashboardOverridesInput as DashboardChartOverrides
      : undefined;
    const sourceRef = sourceRefResult.sourceRef;
    if (sourceRef.chartAssetId !== sourceRef.analysisStepId) {
      return this.failure(binding, previous, 'SOURCE_ASSET_MISMATCH', ['sourceRef.chartAssetId']);
    }
    const lockedDefinition = this.resolveLockedSnapshotDefinition(
      binding,
      dashboardOwned,
      dashboardOverrides,
      sourceRef,
      sourceRefResult.diagnostics,
    );
    if (lockedDefinition) {
      const analysis = await this.analysisRepository.findOne({ where: { id: sourceRef.analysisTableId } });
      if (!analysis) return this.failure(binding, previous, 'REFERENCE_MISSING', []);
      try {
        const projection = projectAnalysisInput(analysis.flowConfig, sourceRef.analysisStepId);
        const requiredFields = Array.isArray(lockedDefinition.queryPlan?.requiredFields)
          ? lockedDefinition.queryPlan.requiredFields.map((field: unknown) => String(field ?? '').trim()).filter(Boolean)
          : [];
        const missingFields = projection.outputFieldsComplete
          ? requiredFields.filter((field: string) => !projection.outputFields.includes(field))
          : [];
        if (missingFields.length) return this.failure(binding, previous, 'FIELD_MISSING', missingFields);

        const lockedDataSource = this.isRecord(lockedDefinition.chartSpec?.dataSource)
          ? lockedDefinition.chartSpec.dataSource
          : {};
        const executableDefinition = {
          ...lockedDefinition,
          datasetId: String(
            lockedDefinition.datasetId
            || lockedDataSource.datasetId
            || analysis.datasetId
            || '',
          ).trim(),
          inputNodeId: String(
            lockedDefinition.inputNodeId
            || lockedDefinition.queryPlan?.inputNodeId
            || projection.inputNodeId
            || '',
          ).trim(),
        };
        const entity = previous ?? this.resolutionRepository.create({ dashboardId: binding.dashboardId, componentId: binding.componentId });
        Object.assign(entity, {
          resolvedDefinition: executableDefinition,
          lastGoodDefinition: executableDefinition,
          sourceRevision: sourceRef.sourceRevision,
          sourceFingerprint: sourceRef.sourceFingerprint,
          status: 'ready',
          issues: [],
          availableFilterFields: projection.outputFields,
          lastSuccessAt: new Date(),
        });
        await this.resolutionRepository.save(entity);
        await this.dependencyRepository.delete({
          dashboardId: String(binding.dashboardId),
          componentId: String(binding.componentId),
          analysisTableId: sourceRef.analysisTableId,
        });
        await this.dependencyRepository.save(this.dependencyRepository.create({
          dashboardId: String(binding.dashboardId),
          componentId: String(binding.componentId),
          analysisTableId: sourceRef.analysisTableId,
          inputNodeId: projection.inputNodeId || null,
          datasetId: executableDefinition.datasetId || projection.datasetIds[0] || null,
          upstreamNodeIds: projection.upstreamNodeIds,
          upstreamFingerprints: projection.nodeFingerprints,
        }));
        return { definition: executableDefinition, status: 'ready', projection };
      } catch (error: any) {
        const code = error?.code === 'STEP_MISSING' ? 'STEP_MISSING' : 'SOURCE_UNAVAILABLE';
        return this.failure(binding, previous, code, []);
      }
    }
    const analysis = await this.analysisRepository.findOne({ where: { id: sourceRef.analysisTableId } });
    if (!analysis) return this.failure(binding, previous, 'REFERENCE_MISSING', []);
    try {
      const projection = projectAnalysisInput(analysis.flowConfig, sourceRef.analysisStepId);
      const definition = normalizeAnalysisChartDefinition({ analysisTableId: sourceRef.analysisTableId, analysisStepId: sourceRef.analysisStepId, datasetId: String(analysis.datasetId ?? ''), sourceRevision: String(analysis.updatedAt?.getTime?.() ?? 0), step: projection.chartStep });
      const chartSpec = migrateLegacyChartConfigToSpec({
        chartId: definition.sourceRef.chartAssetId,
        viewConfig: definition as unknown as Record<string, unknown>,
        dataSource: {
          kind: 'analysis',
          analysisTableId: sourceRef.analysisTableId,
          inputNodeId: projection.inputNodeId || undefined,
          datasetId: String(analysis.datasetId ?? ''),
        },
      });
      const validation = validateChartSpec(chartSpec);
      if (validation.state === 'invalid-config') {
        return this.failure(
          binding,
          previous,
          'INVALID_CHART_CONFIG',
          validation.diagnostics.map((item) => item.field || item.code),
        );
      }
      const queryPlan = buildChartQueryPlan(chartSpec, {
        filters: definition.analysisFilters,
        sort: definition.sortField
          ? { field: definition.sortField, direction: definition.sortDirection }
          : undefined,
      });
      const missingFields = projection.outputFieldsComplete
        ? queryPlan.requiredFields.filter((field) => !projection.outputFields.includes(field))
        : [];
      if (missingFields.length) return this.failure(binding, previous, 'FIELD_MISSING', missingFields);
      const diagnostics = [
        ...sourceRefResult.diagnostics,
        ...this.sourceRefFreshnessDiagnostics(sourceRef, definition.sourceRef),
      ];
      const merged = {
        ...mergeResolvedDefinition(definition, {
          ...binding,
          ...dashboardOwned,
          analysisTableId: sourceRef.analysisTableId,
          analysisStepId: sourceRef.analysisStepId,
          titleOverride: this.titleOverride(binding, dashboardOwned, dashboardOverrides),
          dashboardOverrides,
        }),
        diagnostics,
        chartSpec,
        chartSpecSnapshot: structuredClone(chartSpec),
        queryPlan,
        queryPlanSnapshot: structuredClone(queryPlan),
      };
      const entity = previous ?? this.resolutionRepository.create({ dashboardId: binding.dashboardId, componentId: binding.componentId });
      Object.assign(entity, { resolvedDefinition: merged, lastGoodDefinition: merged, sourceRevision: definition.sourceRevision, sourceFingerprint: definition.sourceFingerprint, status: 'ready', issues: [], availableFilterFields: projection.outputFields, lastSuccessAt: new Date() });
      await this.resolutionRepository.save(entity);
      await this.dependencyRepository.delete({
        dashboardId: String(binding.dashboardId),
        componentId: String(binding.componentId),
        analysisTableId: sourceRef.analysisTableId,
      });
      const dependency = this.dependencyRepository.create({
        dashboardId: String(binding.dashboardId),
        componentId: String(binding.componentId),
        analysisTableId: sourceRef.analysisTableId,
        inputNodeId: projection.inputNodeId || null,
        datasetId: definition.datasetId || projection.datasetIds[0] || null,
        upstreamNodeIds: projection.upstreamNodeIds,
        upstreamFingerprints: projection.nodeFingerprints,
      });
      await this.dependencyRepository.save(dependency);
      return { definition: merged, status: 'ready', projection };
    } catch (error: any) {
      const code = error?.code === 'STEP_MISSING' ? 'STEP_MISSING' : 'SOURCE_UNAVAILABLE';
      return this.failure(binding, previous, code, []);
    }
  }

  private async failure(binding: Record<string, any>, previous: any, code: string, missingFields: string[]) {
    const issue = { componentId: binding.componentId, code, message: code, missingFields, retryable: code === 'SOURCE_UNAVAILABLE' };
    const entity = previous ?? this.resolutionRepository.create({ dashboardId: binding.dashboardId, componentId: binding.componentId, lastGoodDefinition: null });
    Object.assign(entity, { status: code === 'SOURCE_UNAVAILABLE' ? 'stale' : 'invalidDefinition', issues: [issue] });
    await this.resolutionRepository.save(entity);
    return { definition: entity.lastGoodDefinition ?? null, issue, status: entity.status };
  }

  private resolveLockedSnapshotDefinition(
    binding: Record<string, any>,
    dashboardOwned: Record<string, unknown>,
    dashboardOverrides: DashboardChartOverrides | undefined,
    sourceRef: DashboardChartSourceRef,
    diagnostics: ResolutionDiagnostic[],
  ): Record<string, any> | null {
    if (!dashboardOverrides?.lockSourceRevision) return null;
    const chartSpecSnapshot = this.isRecord(binding.chartSpecSnapshot)
      ? structuredClone(binding.chartSpecSnapshot)
      : this.isRecord(dashboardOwned.chartSpecSnapshot)
        ? structuredClone(dashboardOwned.chartSpecSnapshot)
        : null;
    const queryPlanSnapshot = this.isRecord(binding.queryPlanSnapshot)
      ? structuredClone(binding.queryPlanSnapshot)
      : this.isRecord(dashboardOwned.queryPlanSnapshot)
        ? structuredClone(dashboardOwned.queryPlanSnapshot)
        : null;
    if (!chartSpecSnapshot || !queryPlanSnapshot) return null;
    return {
      ...structuredClone(binding),
      ...structuredClone(dashboardOwned),
      analysisTableId: sourceRef.analysisTableId,
      analysisStepId: sourceRef.analysisStepId,
      sourceRef: structuredClone(sourceRef),
      sourceRevision: sourceRef.sourceRevision,
      sourceFingerprint: sourceRef.sourceFingerprint,
      dashboardOverrides,
      chartSpec: structuredClone(chartSpecSnapshot),
      chartSpecSnapshot,
      queryPlan: structuredClone(queryPlanSnapshot),
      queryPlanSnapshot,
      diagnostics: [
        ...diagnostics,
        {
          code: 'SOURCE_UPDATE_AVAILABLE',
          message: '当前看板图表已锁定快照，分析表侧新定义不会自动覆盖。',
          retryable: false,
          field: 'dashboardOverrides.lockSourceRevision',
        },
      ],
    };
  }

  private resolveSourceRef(binding: Record<string, any>): {
    sourceRef: DashboardChartSourceRef | null;
    diagnostics: ResolutionDiagnostic[];
    code: string;
    missingFields: string[];
  } {
    const raw = binding.sourceRef;
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
      if (raw.kind !== 'analysisChart') {
        return { sourceRef: null, diagnostics: [], code: 'SOURCE_REF_INVALID', missingFields: ['sourceRef.kind'] };
      }
      const sourceRef: DashboardChartSourceRef = {
        kind: 'analysisChart',
        analysisTableId: String(raw.analysisTableId ?? '').trim(),
        analysisStepId: String(raw.analysisStepId ?? '').trim(),
        chartAssetId: String(raw.chartAssetId ?? '').trim(),
        sourceRevision: String(raw.sourceRevision ?? '').trim(),
        sourceFingerprint: String(raw.sourceFingerprint ?? '').trim(),
      };
      const missingFields = Object.entries(sourceRef)
        .filter(([key, value]) => key !== 'kind' && !value)
        .map(([key]) => `sourceRef.${key}`);
      if (missingFields.length > 0) {
        return { sourceRef: null, diagnostics: [], code: 'SOURCE_REF_INVALID', missingFields };
      }
      return { sourceRef, diagnostics: [], code: '', missingFields: [] };
    }

    const analysisTableId = String(binding.analysisTableId ?? '').trim();
    const analysisStepId = String(binding.analysisStepId ?? '').trim();
    if (!analysisTableId || !analysisStepId) {
      const missingFields = [
        !analysisTableId ? 'sourceRef.analysisTableId' : '',
        !analysisStepId ? 'sourceRef.analysisStepId' : '',
      ].filter(Boolean);
      return { sourceRef: null, diagnostics: [], code: 'SOURCE_REF_REQUIRED', missingFields: missingFields.length ? missingFields : ['sourceRef'] };
    }

    return {
      sourceRef: {
        kind: 'analysisChart',
        analysisTableId,
        analysisStepId,
        chartAssetId: analysisStepId,
        sourceRevision: String(binding.sourceRevision ?? '').trim(),
        sourceFingerprint: String(binding.sourceFingerprint ?? '').trim(),
      },
      diagnostics: [{
        code: 'SOURCE_REF_MIGRATED',
        message: '旧版分析表字段已转换为图表来源引用',
        retryable: false,
        field: 'sourceRef',
      }],
      code: '',
      missingFields: [],
    };
  }

  private dashboardChartOverridesInput(binding: Record<string, any>, dashboardOwned: Record<string, unknown>): unknown {
    const raw = dashboardOwned.dashboardOverrides ?? binding.dashboardOverrides;
    if (raw !== undefined && raw !== null && !this.isRecord(raw)) return raw;
    const base: Record<string, unknown> = this.isRecord(raw)
      ? structuredClone(raw)
      : {};
    const legacyVisual = dashboardOwned.dashboardVisualOverrides ?? binding.dashboardVisualOverrides;
    if (legacyVisual !== undefined && legacyVisual !== null) {
      if (this.isRecord(legacyVisual)) {
        const legacy = structuredClone(legacyVisual);
        for (const key of ['titleOverride', 'themeRole', 'layoutVariant', 'layoutSlot', 'layoutGeometryCustomized', 'layoutGeometries']) {
          if (!Object.prototype.hasOwnProperty.call(base, key) && Object.prototype.hasOwnProperty.call(legacy, key)) {
            base[key] = legacy[key];
          }
          delete legacy[key];
        }

        // Component surfaces stay in dashboardVisualOverrides; they are not chart visual settings.
        delete legacy.component;
        delete legacy.seriesColorOverrides;
        if (Object.prototype.hasOwnProperty.call(legacy, 'barRadius')) {
          const legacyBar = this.isRecord(legacy.bar) ? legacy.bar : {};
          if (!Object.prototype.hasOwnProperty.call(legacyBar, 'radius')) legacyBar.radius = legacy.barRadius;
          legacy.bar = legacyBar;
          delete legacy.barRadius;
        }

        if (this.isRecord(base.visual)) {
          const canonicalVisual = base.visual;
          const mergedVisual: Record<string, unknown> = { ...legacy, ...canonicalVisual };
          for (const key of ['label', 'legend', 'axis', 'series', 'bar', 'line', 'table', 'metric']) {
            if (this.isRecord(legacy[key]) && this.isRecord(canonicalVisual[key])) {
              mergedVisual[key] = { ...legacy[key], ...canonicalVisual[key] };
            }
          }
          base.visual = mergedVisual;
        } else if (base.visual === undefined) {
          base.visual = legacy;
        }
      } else if (base.visual === undefined) {
        base.visual = legacyVisual;
      }
    }
    const titleOverride = this.titleOverride(binding, dashboardOwned, base as DashboardChartOverrides);
    if (titleOverride !== undefined) (base as DashboardChartOverrides).titleOverride = titleOverride;
    return Object.keys(base).length > 0 ? base as DashboardChartOverrides : undefined;
  }

  private isRecord(value: unknown): value is Record<string, unknown> {
    return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
  }

  private analysisChartSteps(flowConfig: unknown): Array<{ id: string; inputNodeId: string }> {
    let parsed = flowConfig;
    if (typeof parsed === 'string') {
      try {
        parsed = JSON.parse(parsed);
      } catch {
        parsed = [];
      }
    }
    const root = this.isRecord(parsed) ? parsed : {};
    const nodes = (Array.isArray(parsed)
      ? parsed
      : Array.isArray(root.nodes)
        ? root.nodes
        : Array.isArray(root.steps)
          ? root.steps
          : []) as Array<Record<string, unknown>>;
    return nodes.flatMap((node) => {
      const type = String(node?.nodeType ?? node?.stepType ?? node?.type ?? '').trim();
      if (type && type !== 'chart') return [];
      const config = this.isRecord(node?.config) ? node.config : {};
      const id = String(node?.nodeId ?? node?.stepId ?? node?.id ?? '').trim();
      const inputNodeId = String(node?.inputNodeId ?? config.inputNodeId ?? '').trim();
      return id && inputNodeId ? [{ id, inputNodeId }] : [];
    }).sort((left, right) => left.id.localeCompare(right.id));
  }

  private titleOverride(
    binding: Record<string, any>,
    dashboardOwned: Record<string, unknown>,
    dashboardOverrides?: DashboardChartOverrides,
  ): string | undefined {
    const value = dashboardOverrides?.titleOverride ?? dashboardOwned.titleOverride ?? binding.titleOverride;
    return typeof value === 'string' ? value : undefined;
  }

  private sourceRefFreshnessDiagnostics(
    incoming: DashboardChartSourceRef,
    current: DashboardChartSourceRef,
  ): ResolutionDiagnostic[] {
    const diagnostics: ResolutionDiagnostic[] = [];
    if (incoming.sourceRevision && incoming.sourceRevision !== current.sourceRevision) {
      diagnostics.push({
        code: 'SOURCE_REVISION_STALE',
        message: '看板引用的分析图表版本不是最新版本',
        retryable: false,
        field: 'sourceRef.sourceRevision',
      });
    }
    if (incoming.sourceFingerprint && incoming.sourceFingerprint !== current.sourceFingerprint) {
      diagnostics.push({
        code: 'SOURCE_FINGERPRINT_STALE',
        message: '看板引用的分析图表指纹不是最新指纹',
        retryable: false,
        field: 'sourceRef.sourceFingerprint',
      });
    }
    return diagnostics;
  }

}
