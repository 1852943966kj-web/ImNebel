import {
  Optional,
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Logger,
} from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { Client } from "pg";
import { TextDecoder } from "util";
import { In, Like, Repository } from "typeorm";
import {
  buildChartQueryPlan,
  buildQueryOrderBy,
  buildQuerySourceFieldProjection,
  migrateLegacyChartConfigToSpec,
  normalizeAnalysisChartDefinition,
  projectQuerySourceFields,
  stableFingerprint,
  validateChartSpec,
} from "@sanqingqi/schemas";
import type { AnalysisChartAsset } from "@sanqingqi/schemas";
import {
  AnalysisTableEntity,
  DashboardVersionEntity,
  CommonStatus,
  DatasetEntity,
  DatasetFieldEntity,
} from "../../database";
import { CreateAnalysisTableDto } from "./dto/create-analysis-table.dto";
import { QueryAnalysisTablesDto } from "./dto/query-analysis-tables.dto";
import { UpdateAnalysisTableDto } from "./dto/update-analysis-table.dto";
import { PermissionResolverService } from "../permission/permission-resolver.service";
import { canSkipRowPermission, isAiHtmlAccessContext } from "../permission/permission-access-context";
import { PermissionService } from "../permission/permission.service";
import {
  assertFieldReferencesAllowed,
  buildFieldPermissionPolicy,
  fieldDescriptorIdentifiers,
  FieldPermissionPolicy,
  FieldPermissionUsage,
  isFieldHidden,
  normalizeFieldIdentifier,
  readablePhysicalFields,
} from "../permission/field-permission-policy";
import { DashboardRevisionService } from "../dashboard-revision/dashboard-revision.service";
import { AnalysisCacheMetricsService } from "./analysis-cache-metrics.service";
import { assertSafeExpression } from "../../common/utils/expression-safety";
import { projectAnalysisInput } from "../dashboard-resolution/analysis-flow-projection";

type AnalysisFlowNodeType =
  | "source"
  | "computedField"
  | "filter"
  | "groupBy"
  | "fieldSetting"
  | "dataMerge"
  | "timeCompare"
  | "chart";

interface AnalysisFlowNode {
  nodeId: string;
  nodeType: AnalysisFlowNodeType;
  inputNodeId?: string;
  outputNodeId?: string;
  config?: Record<string, any>;
}

interface AnalysisFlowV2 {
  flowVersion: 2;
  nodes: AnalysisFlowNode[];
  chartNodeId?: string;
}

interface FlowPermissionTarget {
  datasetId: string;
  tableAlias: string;
  tableName?: string;
  joinIndex?: number;
  pgTableName?: string;
}

type AnalysisFieldPermissionGuard = {
  assertField: (datasetId: string, field: unknown, usage: FieldPermissionUsage) => void;
  projectionFields: (datasetId: string, tableName?: string | null) => string[] | null;
  isHidden: (datasetId: string, field: unknown) => boolean;
};

type AnalysisBatchCacheEntry = {
  client: Client;
  tableName: string;
  fields: Set<string>;
  dedupeAliases: Map<string, string[]>;
  fieldGranularities: Map<string, string>;
  expiresAt: number;
  timer: ReturnType<typeof setTimeout>;
  queue: Promise<void>;
};

type AnalysisBatchQueryResult = {
  rows: any[];
  total: number;
  sql?: string;
  rowPermission?: any;
  fieldPermission?: any;
  diagnostics?: Array<{ code: string; message: string; field?: string }>;
};

type PublishedAnalysisQuerySnapshot = {
  analysisTableId?: string;
  datasetId?: string;
  selectedTable?: string | null;
  sourceTableName?: string | null;
  tableName?: string | null;
  inputNodeId?: string;
  sourceRevision?: string;
  sourceFingerprint?: string;
  dataRevision?: string;
  permissionRevision?: string;
  userScopeFingerprint?: string;
  flowSnapshot?: unknown;
  flowConfig?: unknown;
  frozenQueryPlan?: { flowSnapshot?: unknown; inputNodeId?: string };
  queryPlanSnapshot?: { flowSnapshot?: unknown; inputNodeId?: string };
};

@Injectable()
export class AnalysisService {
  private readonly logger = new Logger(AnalysisService.name);
  private readonly batchUpstreamCache = new Map<string, Promise<AnalysisBatchCacheEntry>>();
  private batchCacheSequence = 0;
  private readonly batchCacheTtlMs = 5 * 60 * 1000;
  private readonly maxBatchCacheEntries = 8;

  constructor(
    @InjectRepository(AnalysisTableEntity)
    private readonly analysisTableRepository: Repository<AnalysisTableEntity>,
    @InjectRepository(DatasetEntity)
    private readonly datasetRepository: Repository<DatasetEntity>,
    @InjectRepository(DatasetFieldEntity)
    private readonly datasetFieldRepository: Repository<DatasetFieldEntity>,
    private readonly permissionResolverService?: PermissionResolverService,
    private readonly permissionService?: PermissionService,
    private readonly dashboardRevisionService?: DashboardRevisionService,
    @Optional()
    private readonly analysisCacheMetricsService?: AnalysisCacheMetricsService,
    @Optional()
    @InjectRepository(DashboardVersionEntity)
    private readonly dashboardVersionRepository?: Repository<DashboardVersionEntity>,
  ) {}

  getCacheMetricsSnapshot() {
    return this.analysisCacheMetricsService?.snapshot() ?? new AnalysisCacheMetricsService().snapshot();
  }

  resetCacheMetrics() {
    this.analysisCacheMetricsService?.reset();
    return this.getCacheMetricsSnapshot();
  }

  async getAnalysisTables(query: QueryAnalysisTablesDto) {
    const baseWhere: any = { status: CommonStatus.ACTIVE };
    const where = query.keyword
      ? [
          { ...baseWhere, tableCode: Like("%" + query.keyword + "%") },
          { ...baseWhere, tableName: Like("%" + query.keyword + "%") },
        ]
      : baseWhere;

    const [list, total] = await this.analysisTableRepository.findAndCount({
      where,
      order: { createdAt: "DESC" },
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
        ...item,
        datasetName: datasetNameMap.get(item.datasetId) ?? "未知数据集",
      })),
      total,
      pageNo: query.pageNo,
      pageSize: query.pageSize,
    };
  }

  async getAnalysisTable(id: string) {
    const entity = await this.analysisTableRepository.findOne({ where: { id } });
    if (!entity) throw new NotFoundException("分析表不存在");

    const dataset = await this.datasetRepository.findOne({ where: { id: entity.datasetId } });

    return {
      ...entity,
      datasetName: dataset?.datasetName ?? "未知数据集",
    };
  }

  async createAnalysisTable(payload: CreateAnalysisTableDto) {
    await this.assertDatasetExists(payload.datasetId);
    await this.assertTableCodeUnique(payload.tableCode);

    const entity = this.analysisTableRepository.create({
      tableCode: payload.tableCode,
      tableName: payload.tableName,
      datasetId: payload.datasetId,
      description: payload.description ?? null,
      flowConfig: payload.flowConfig ?? [],
      chartDefs: payload.chartDefs ?? [],
      status: CommonStatus.ACTIVE,
    });

    const saved = await this.analysisTableRepository.save(entity);
    return { analysisTableId: saved.id };
  }

  async updateAnalysisTable(id: string, payload: UpdateAnalysisTableDto) {
    const entity = await this.getAnalysisTableEntity(id);
    const previousNodeFingerprints = this.analysisFlowNodeFingerprints(entity.flowConfig);

    Object.assign(entity, {
      tableName: payload.tableName ?? entity.tableName,
      description: payload.description ?? entity.description,
      selectedTable: payload.selectedTable ?? entity.selectedTable,
      flowConfig: payload.flowConfig ?? entity.flowConfig,
      chartDefs: payload.chartDefs ?? entity.chartDefs,
      tableRelations: payload.tableRelations ?? entity.tableRelations,
    });
    const saved = await this.analysisTableRepository.save(entity);
    await this.dashboardRevisionService?.recordAnalysisSave({
      analysisTableId: String(saved.id),
      analysisRevision: String((saved as any).updatedAt?.getTime?.() ?? Date.now()),
      previousNodeFingerprints,
      nextNodeFingerprints: this.analysisFlowNodeFingerprints(saved.flowConfig),
    });
    await this.clearAnalysisBatchCache(id);
    return saved;
  }

  async deleteAnalysisTable(id: string) {
    const entity = await this.getAnalysisTableEntity(id);
    await this.analysisTableRepository.remove(entity);
    await this.clearAnalysisBatchCache(id);
    return { success: true };
  }

  // ========================
  // 数据预览
  // ========================

  async previewAnalysisTable(id: string, body?: any) {
    const entity = await this.getAnalysisTableEntity(id);
    const activeRawFlowConfig = body?.flowConfig !== undefined ? body.flowConfig : entity.flowConfig;
    const sourceInfo = await this.resolveFlowSourceTable(
      activeRawFlowConfig,
      entity.datasetId,
      body?.selectedTable || entity.selectedTable,
    );
    const tableName = sourceInfo.tableName;
    const sourceDatasetId = sourceInfo.datasetId;
    this.logger.log("previewAnalysisTable: datasetId=" + sourceDatasetId + ", tableName=" + tableName);

    if (!tableName) {
      return {
        analysisTableId: entity.id,
        columns: [],
        rows: [],
        total: 0,
        generatedSql: "",
        warning: "数据集无可用数据表，请先在数据中心同步数据源",
      };
    }

    const pgTable = this.getPgTableName(sourceDatasetId, tableName);
    const activeFlowConfig = await this.repairFlowConfigFieldEncoding(
      activeRawFlowConfig,
      sourceDatasetId,
    );
    const fieldPermissionGuard = await this.createAnalysisFieldPermissionGuard(
      activeFlowConfig,
      sourceDatasetId,
      body || {},
    );
    if (this.hasFlowConfigSteps(activeFlowConfig)) {
      this.buildAnalysisFlowSQL(activeFlowConfig, pgTable, {
        datasetId: sourceDatasetId,
        dimensions: [],
        measures: [],
        limit: 200,
      }, fieldPermissionGuard);
    } else {
      this.analysisReadProjection(fieldPermissionGuard, sourceDatasetId, tableName, 't0');
    }
    const client = new Client({ connectionString: process.env["DATABASE_URL"] });
    try {
      await client.connect();
      // Check if table exists
      const existsResult = await client.query(
        "SELECT EXISTS (SELECT FROM information_schema.tables WHERE table_name = $1)",
        [pgTable]
      );
      if (!existsResult.rows[0].exists) {
        return {
          analysisTableId: entity.id,
          columns: [],
          rows: [],
          total: 0,
          generatedSql: "",
          warning: "数据表 " + pgTable + " 尚未同步，请先在数据中心执行数据同步",
        };
      }

      let generatedSql = "";
      let rows: any[] = [];
      let total = 0;
      let warning: string | undefined;
      let rowPermission:
        | { denied: boolean; matchedRules: Array<{ ruleId: string; ruleName: string; reason: string }> }
        | undefined;
      let previewDateOrder = await this.getPreviewDateOrder(sourceDatasetId, tableName);
      if (previewDateOrder && fieldPermissionGuard?.isHidden(sourceDatasetId, previewDateOrder.field)) {
        previewDateOrder = null;
      }
      let previewOrderField: string | undefined;
      let previewDate: { field: string; value: string } | undefined;
      const pageNo = this.normalizePositiveInt(body?.pageNo, 1);
      const pageSize = this.normalizePreviewPageSize(body?.pageSize);
      const offset = (pageNo - 1) * pageSize;
      const usePagedPreview = body?.serverPaging === true || body?.previewMode === "latestDate";

      const isV2FlowConfig = this.isFlowV2(activeFlowConfig);
      const aggregatePreviewDateWindow =
        body?.previewMode === "latestDate" && previewDateOrder && isV2FlowConfig
          ? this.findAggregatePreviewDateWindow(activeFlowConfig, previewDateOrder.field)
          : null;
      const useLatestDatePreview =
        body?.previewMode === "latestDate" &&
        !!previewDateOrder &&
        !this.flowContainsAggregateStep(activeFlowConfig);
      const useAggregateDateWindowPreview =
        body?.previewMode === "latestDate" &&
        !!previewDateOrder &&
        !!aggregatePreviewDateWindow;
      const useLightweightAggregatePreview =
        usePagedPreview && this.flowContainsAggregateStep(activeFlowConfig);
      if (this.hasFlowConfigSteps(activeFlowConfig)) {
        const flowPayload: any = {
          datasetId: sourceDatasetId,
          dimensions: [],
          measures: [],
          limit: 200,
        };
        if ((useLatestDatePreview || useAggregateDateWindowPreview) && previewDateOrder && isV2FlowConfig) {
          const latestDate = await this.getLatestPreviewDate(
            client,
            '"' + pgTable + '" AS "t0"',
            [],
            [],
            previewDateOrder,
          );
          if (latestDate) {
            flowPayload.__sourceDateFilter = {
              datasetId: sourceDatasetId,
              tableName,
              field: previewDateOrder.field,
              value: latestDate,
              granularity: aggregatePreviewDateWindow?.granularity || "day",
            };
            previewDate = { field: previewDateOrder.field, value: String(latestDate) };
          }
        }
        const { selectParts, groupByParts, whereParts, params, fromParts, orderByParts, permissionTargets } =
          this.buildAnalysisFlowSQL(activeFlowConfig, pgTable, flowPayload, fieldPermissionGuard);
        rowPermission = await this.applyRowPermissionWhere(
          entity,
          body || {},
          whereParts,
          params,
          permissionTargets,
          fromParts,
        );
        try {
          const fromSql = fromParts && fromParts.length > 0 ? fromParts.join(" ") : '"' + pgTable + '" AS "t0"';
          if (useLatestDatePreview && previewDateOrder && !isV2FlowConfig) {
            const latestDate = await this.getLatestPreviewDate(client, fromSql, whereParts, params, previewDateOrder);
            if (latestDate) {
              params.push(latestDate);
              whereParts.push(previewDateOrder.filterSql(params.length));
              previewDate = { field: previewDateOrder.field, value: String(latestDate) };
            }
          }
          // 防御: 当所有步骤都是 chart 等非SQL步骤时, selectParts 可能为空
          if (selectParts.length === 0) {
            generatedSql = 'SELECT ' + this.analysisReadProjection(
              fieldPermissionGuard,
              sourceDatasetId,
              tableName,
              't0',
            ) + ' FROM "' + pgTable + '" AS "t0"';
          } else {
            generatedSql =
              "SELECT " +
              selectParts.join(", ") +
              " FROM " +
              fromSql;
          }
          if (whereParts.length > 0) generatedSql += " WHERE " + whereParts.join(" AND ");
          if (groupByParts.length > 0) generatedSql += " GROUP BY " + groupByParts.join(", ");
          const hasGroupedResult = groupByParts.length > 0;
          const orderSql = orderByParts.length > 0
            ? orderByParts.join(", ")
            : previewDateOrder && !hasGroupedResult && !isV2FlowConfig
              ? previewDateOrder.orderSql
              : "";
          if (previewDateOrder && orderByParts.length === 0 && !hasGroupedResult && !isV2FlowConfig) previewOrderField = previewDateOrder.field;
          if (usePagedPreview && useLightweightAggregatePreview) {
            const previewLimit = pageSize + 1;
            if (orderSql) generatedSql += " ORDER BY " + orderSql;
            generatedSql += " LIMIT " + previewLimit + " OFFSET " + offset;
            const result = await client.query(generatedSql, params);
            const fetchedRows = result.rows || [];
            rows = fetchedRows.slice(0, pageSize);
            total = offset + rows.length + (fetchedRows.length > pageSize ? 1 : 0);
          } else if (usePagedPreview) {
            const countResult = await client.query(
              "SELECT COUNT(*)::int AS total FROM (" + generatedSql + ") AS preview_count",
              params,
            );
            total = Number(countResult.rows?.[0]?.total || 0);
            if (orderSql) generatedSql += " ORDER BY " + orderSql;
            generatedSql += " LIMIT " + pageSize + " OFFSET " + offset;
            const result = await client.query(generatedSql, params);
            rows = result.rows;
          } else {
            if (orderSql) generatedSql += " ORDER BY " + orderSql;
            generatedSql += " LIMIT 200";
            const result = await client.query(generatedSql, params);
            rows = result.rows;
            total = result.rows.length;
          }
        } catch (err: any) {
          this.logger.warn(
            "previewAnalysisTable flow SQL failed, fallback to base table preview: " +
              (err?.message || "unknown error")
          );
          warning = this.getFlowPreviewFallbackWarning(err);
          previewDate = undefined;
          const fallbackWhereParts: string[] = [];
          const fallbackParams: unknown[] = [];
          rowPermission = await this.applyRowPermissionWhere(
            entity,
            body || {},
            fallbackWhereParts,
            fallbackParams,
          );
          generatedSql = 'SELECT ' + this.analysisReadProjection(
            fieldPermissionGuard,
            sourceDatasetId,
            tableName,
            't0',
          ) + ' FROM "' + pgTable + '" AS "t0"';
          if (useLatestDatePreview && previewDateOrder) {
            const fallbackLatestDate = await this.getLatestPreviewDate(
              client,
              '"' + pgTable + '" AS "t0"',
              fallbackWhereParts,
              fallbackParams,
              previewDateOrder,
            );
            if (fallbackLatestDate) {
              fallbackParams.push(fallbackLatestDate);
              fallbackWhereParts.push(previewDateOrder.filterSql(fallbackParams.length));
              previewDate = { field: previewDateOrder.field, value: String(fallbackLatestDate) };
            }
          }
          if (fallbackWhereParts.length > 0) generatedSql += " WHERE " + fallbackWhereParts.join(" AND ");
          if (usePagedPreview) {
            const countResult = await client.query(
              "SELECT COUNT(*)::int AS total FROM (" + generatedSql + ") AS preview_count",
              fallbackParams,
            );
            total = Number(countResult.rows?.[0]?.total || 0);
            if (previewDateOrder) {
              generatedSql += " ORDER BY " + previewDateOrder.orderSql;
              previewOrderField = previewDateOrder.field;
            }
            generatedSql += " LIMIT " + pageSize + " OFFSET " + offset;
          } else {
            if (previewDateOrder) {
              generatedSql += " ORDER BY " + previewDateOrder.orderSql;
              previewOrderField = previewDateOrder.field;
            }
            generatedSql += " LIMIT 200";
          }
          const fallbackResult = await client.query(generatedSql, fallbackParams);
          rows = fallbackResult.rows;
          if (!usePagedPreview) total = fallbackResult.rows.length;
        }
      } else {
        const whereParts: string[] = [];
        const params: unknown[] = [];
        rowPermission = await this.applyRowPermissionWhere(entity, body || {}, whereParts, params);
        generatedSql = 'SELECT ' + this.analysisReadProjection(
          fieldPermissionGuard,
          sourceDatasetId,
          tableName,
          't0',
        ) + ' FROM "' + pgTable + '" AS "t0"';
        if (useLatestDatePreview && previewDateOrder) {
          const latestDate = await this.getLatestPreviewDate(
            client,
            '"' + pgTable + '" AS "t0"',
            whereParts,
            params,
            previewDateOrder,
          );
          if (latestDate) {
            params.push(latestDate);
            whereParts.push(previewDateOrder.filterSql(params.length));
            previewDate = { field: previewDateOrder.field, value: String(latestDate) };
          }
        }
        if (whereParts.length > 0) generatedSql += " WHERE " + whereParts.join(" AND ");
        if (usePagedPreview) {
          const countResult = await client.query(
            "SELECT COUNT(*)::int AS total FROM (" + generatedSql + ") AS preview_count",
            params,
          );
          total = Number(countResult.rows?.[0]?.total || 0);
          if (previewDateOrder) {
            generatedSql += " ORDER BY " + previewDateOrder.orderSql;
            previewOrderField = previewDateOrder.field;
          }
          generatedSql += " LIMIT " + pageSize + " OFFSET " + offset;
        } else {
          if (previewDateOrder) {
            generatedSql += " ORDER BY " + previewDateOrder.orderSql;
            previewOrderField = previewDateOrder.field;
          }
          generatedSql += " LIMIT 200";
        }
        const result = await client.query(generatedSql, params);
        rows = result.rows;
        if (!usePagedPreview) total = result.rows.length;
      }

      const fieldPermission = await this.applyFieldPermissionsToRows(sourceDatasetId, body || {}, rows);
      const outputRows = this.formatAnalysisRowsForOutput(fieldPermission.rows);
      const columns =
        outputRows.length > 0
          ? Object.keys(outputRows[0]).map((k) => ({ key: k, title: k }))
          : [];

      return {
        analysisTableId: entity.id,
        columns,
        rows: outputRows,
        total,
        generatedSql,
        tableName,
        pgTable,
        warning,
        previewOrderField,
        previewDate,
        pageNo,
        pageSize: usePagedPreview ? pageSize : 200,
        rowPermission,
        fieldPermission: fieldPermission.summary,
      };
    } finally {
      await client.end();
    }
  }

  // ========================
  // 表达式验证
  // ========================

  async validateExpression(
    id: string,
    payload: {
      expression: string;
      fieldName?: string;
      tableName?: string;
      selectedTable?: string;
      datasetId?: string;
      flowConfig?: any;
      inputNodeId?: string;
      userId?: string;
      simulateUserId?: string;
      accessContext?: string;
    }
  ) {
    const entity = await this.getAnalysisTableEntity(id);
    const datasetId2 = payload.datasetId || entity.datasetId;
    const activeRawFlowConfig = payload.flowConfig !== undefined ? payload.flowConfig : entity.flowConfig;
    const sourceInfo = await this.resolveFlowSourceTable(
      activeRawFlowConfig,
      datasetId2,
      payload.tableName || payload.selectedTable || entity.selectedTable,
      payload.inputNodeId,
    );

    // Use the current source table from the editor before falling back to discovery.
    let tableName: string | null | undefined = sourceInfo.tableName;
    if (!tableName) {
      tableName = await this.getAvailableTableName(datasetId2);
    }

    if (!tableName) {
      return {
        valid: false,
        error: "数据集无可用数据表，请先在数据中心同步数据源",
        sampleValue: null,
      };
    }

    const pgTable = this.getPgTableName(sourceInfo.datasetId, tableName);
    const activeFlowConfig = this.resolveValidationFlowConfig(
      activeRawFlowConfig,
      entity.flowConfig,
      payload.expression,
      payload.fieldName,
    );
    const repairedRequest = await this.repairAnalysisRequestFieldEncoding(
      activeFlowConfig,
      payload,
      sourceInfo.datasetId,
    );
    const fieldPermissionGuard = await this.createAnalysisFieldPermissionGuard(
      repairedRequest.flowConfig,
      sourceInfo.datasetId,
      payload,
    );
    let flowContext: ReturnType<AnalysisService['buildAnalysisFlowSQL']>;
    let safeExpr: string;
    try {
      flowContext = this.buildAnalysisFlowSQL(repairedRequest.flowConfig, pgTable, {
        datasetId: sourceInfo.datasetId,
        dimensions: [],
        measures: [],
        inputNodeId: repairedRequest.payload.inputNodeId,
      }, fieldPermissionGuard);
      safeExpr = this.toSafeAnalysisExpression(
        repairedRequest.payload.expression,
        't0',
        (field) => flowContext.fieldExpr(field, { usage: 'derived' }),
      );
    } catch (e: any) {
      return {
        valid: false,
        error: e.message || "表达式语法错误",
        sampleValue: null,
      };
    }
    const client = new Client({ connectionString: process.env["DATABASE_URL"] });
    try {
      await client.connect();
      // Check if table exists
      const existsResult = await client.query(
        "SELECT EXISTS (SELECT FROM information_schema.tables WHERE table_name = $1)",
        [pgTable]
      );
      if (!existsResult.rows[0].exists) {
        return {
          valid: false,
          error: "数据表 " + pgTable + " 尚未同步，请先在数据中心执行数据同步",
          sampleValue: null,
        };
      }
      const whereParts: string[] = [];
      const params: unknown[] = [];
      const fromParts = flowContext.fromParts && flowContext.fromParts.length > 0
        ? flowContext.fromParts
        : ['"' + pgTable + '" AS "t0"'];
      const rowPermission = await this.applyRowPermissionWhere(
        entity,
        payload || {},
        whereParts,
        params,
        flowContext.permissionTargets,
        fromParts,
      );
      let sql =
        'SELECT (' +
        safeExpr +
        ') AS result FROM ' +
        fromParts.join(' ');
      if (whereParts.length > 0) sql += ' WHERE ' + whereParts.join(' AND ');
      sql += ' LIMIT 1';
      const result = await client.query(sql, params);
      const sampleValue =
        result.rows.length > 0 ? result.rows[0].result : null;
      return { valid: true, sampleValue, error: null, rowPermission };
    } catch (e: any) {
      return {
        valid: false,
        error: e.message || "表达式语法错误",
        sampleValue: null,
      };
    } finally {
      await client.end();
    }
  }

  private resolveValidationFlowConfig(
    requestFlowConfig: any,
    savedFlowConfig: any,
    expression?: string,
    fieldName?: string,
  ): any {
    if (this.hasFlowConfigSteps(requestFlowConfig)) {
      return requestFlowConfig;
    }

    const savedFlow = this.normalizeFlowConfig(savedFlowConfig);
    if (savedFlow.length === 0) return [];

    const normalizedExpression = String(expression || "").trim();
    const normalizedFieldName = String(fieldName || "").trim();
    const currentIndex = savedFlow.findIndex((step: any) => {
      if (step?.stepType !== "computedField") return false;
      const cfg = step.config || {};
      if (normalizedFieldName && String(cfg.fieldName || "").trim() === normalizedFieldName) {
        return true;
      }
      return normalizedExpression && String(cfg.expression || "").trim() === normalizedExpression;
    });

    if (currentIndex >= 0) return savedFlow.slice(0, currentIndex);

    const chartIndex = savedFlow.findIndex((step: any) => step?.stepType === "chart");
    const endIndex = chartIndex >= 0 ? chartIndex : savedFlow.length;
    return savedFlow.slice(0, endIndex).filter((step: any) => step?.stepType !== "chart");
  }

  private normalizeFlowConfig(flowConfig: any): any[] {
    const parsed = this.parseFlowConfig(flowConfig);
    if (Array.isArray(parsed)) return parsed;
    if (this.isFlowV2(parsed)) {
      return parsed.nodes
        .filter((node) => node.nodeType !== "source")
        .map((node) => ({
          stepId: node.nodeId,
          stepType: node.nodeType,
          inputNodeId: node.inputNodeId,
          outputNodeId: node.outputNodeId,
          config: node.config || {},
        }));
    }
    return [];
  }

  private analysisFlowNodeFingerprints(flowConfig: any): Record<string, string> {
    const parsed = this.parseFlowConfig(flowConfig);
    const nodes = (Array.isArray(parsed)
      ? parsed
      : Array.isArray(parsed?.nodes)
        ? parsed.nodes
        : Array.isArray(parsed?.steps)
          ? parsed.steps
          : []) as Array<Record<string, unknown>>;
    return Object.fromEntries(nodes.flatMap((node) => {
      const id = String(node?.nodeId ?? node?.stepId ?? node?.id ?? '').trim();
      return id ? [[id, stableFingerprint(node)]] : [];
    }));
  }

  private parseFlowConfig(flowConfig: any): any {
    if (Array.isArray(flowConfig)) return flowConfig;
    if (flowConfig && typeof flowConfig === "object") return flowConfig;
    if (typeof flowConfig === "string") {
      try {
        return JSON.parse(flowConfig);
      } catch {
        return [];
      }
    }
    return [];
  }

  private isFlowV2(flowConfig: any): flowConfig is AnalysisFlowV2 {
    const parsed = this.parseFlowConfig(flowConfig);
    return (
      !!parsed &&
      typeof parsed === "object" &&
      parsed.flowVersion === 2 &&
      Array.isArray(parsed.nodes)
    );
  }

  private hasFlowConfigSteps(flowConfig: any): boolean {
    const parsed = this.parseFlowConfig(flowConfig);
    if (Array.isArray(parsed)) return parsed.length > 0;
    return this.isFlowV2(parsed) && parsed.nodes.some((node) => node.nodeType !== "source");
  }

  private flowContainsAggregateStep(flowConfig: any): boolean {
    const parsed = this.parseFlowConfig(flowConfig);
    const aggregateTypes = new Set(["groupBy", "timeCompare"]);
    if (Array.isArray(parsed)) {
      return parsed.some((step) => aggregateTypes.has(String(step?.stepType || "")));
    }
    return this.isFlowV2(parsed) && parsed.nodes.some((node) => aggregateTypes.has(String(node?.nodeType || "")));
  }

  private async repairAnalysisRequestFieldEncoding(
    flowConfig: any,
    payload: any,
    primaryDatasetId: string,
  ): Promise<{ flowConfig: any; payload: any }> {
    if (
      !this.containsLikelyMojibakeFieldEncoding(flowConfig) &&
      !this.containsLikelyMojibakeFieldEncoding(payload)
    ) {
      return { flowConfig, payload };
    }
    const aliasMap = await this.buildMojibakeFieldAliasMap(flowConfig, primaryDatasetId);
    if (aliasMap.size === 0) {
      return { flowConfig, payload };
    }
    return {
      flowConfig: this.repairValueFieldEncoding(flowConfig, aliasMap),
      payload: this.repairValueFieldEncoding(payload, aliasMap),
    };
  }

  async getAnalysisChartAssets(id: string): Promise<AnalysisChartAsset[]> {
    const entity = await this.getAnalysisTableEntity(id);
    const sourceRevision = this.analysisSourceRevision(entity);
    const flowConfig = entity.flowConfig;
    const chartStepIds = this.analysisChartStepIds(flowConfig);
    const referenceCounts = await this.analysisChartAssetReferenceCounts(String(entity.id));
    const assets: AnalysisChartAsset[] = [];

    for (const analysisStepId of chartStepIds) {
      const projection = projectAnalysisInput(flowConfig, analysisStepId);
      const definition = normalizeAnalysisChartDefinition({
        analysisTableId: String(entity.id),
        analysisStepId,
        datasetId: String(entity.datasetId ?? ""),
        sourceRevision,
        step: projection.chartStep as any,
      });
      const chartSpec = migrateLegacyChartConfigToSpec({
        chartId: definition.analysisStepId,
        viewConfig: definition as unknown as Record<string, unknown>,
        dataSource: {
          kind: "analysis",
          analysisTableId: String(entity.id),
          inputNodeId: projection.inputNodeId || undefined,
          datasetId: String(entity.datasetId ?? ""),
        },
      });
      const queryPlan = buildChartQueryPlan(chartSpec, {
        filters: definition.analysisFilters,
        sort: definition.sortField
          ? { field: definition.sortField, direction: definition.sortDirection }
          : undefined,
      });
      const validation = validateChartSpec(chartSpec);
      assets.push({
        id: definition.analysisStepId,
        title: definition.title || definition.analysisStepId,
        chartType: definition.chartType,
        sourceRef: definition.sourceRef,
        chartSpec,
        queryPlan,
        outputFields: projection.outputFields,
        displayName: definition.title || definition.analysisStepId,
        visualDefaults: definition.analysisVisualDefaults,
        referenceCount: referenceCounts.get(definition.analysisStepId) ?? 0,
        fieldsLockedInDashboard: true,
        previewModes: ["analysis", "dashboard-panel", "dashboard-hero", "compact-card"],
        diagnostics: validation.diagnostics,
      });
    }

    return assets;
  }

  private async analysisChartAssetReferenceCounts(analysisTableId: string): Promise<Map<string, number>> {
    const counts = new Map<string, number>();
    if (!this.dashboardVersionRepository?.find) return counts;
    const versions = await this.dashboardVersionRepository.find({
      where: { isCurrent: true },
      select: ["configJson"],
    });
    for (const version of versions) {
      const components = Array.isArray((version.configJson as any)?.components)
        ? (version.configJson as any).components
        : [];
      for (const component of components) {
        const viewConfig = component?.viewConfig && typeof component.viewConfig === "object"
          ? component.viewConfig
          : {};
        const sourceRef = viewConfig.sourceRef && typeof viewConfig.sourceRef === "object"
          ? viewConfig.sourceRef
          : null;
        const refAnalysisTableId = String(sourceRef?.analysisTableId ?? viewConfig.analysisTableId ?? "").trim();
        if (refAnalysisTableId !== analysisTableId) continue;
        const chartAssetId = String(
          sourceRef?.chartAssetId ??
          sourceRef?.analysisStepId ??
          viewConfig.chartAssetId ??
          viewConfig.analysisStepId ??
          "",
        ).trim();
        if (!chartAssetId) continue;
        counts.set(chartAssetId, (counts.get(chartAssetId) ?? 0) + 1);
      }
    }
    return counts;
  }

  private async repairFlowConfigFieldEncoding(flowConfig: any, primaryDatasetId: string): Promise<any> {
    if (!this.containsLikelyMojibakeFieldEncoding(flowConfig)) return flowConfig;
    const aliasMap = await this.buildMojibakeFieldAliasMap(flowConfig, primaryDatasetId);
    return aliasMap.size > 0 ? this.repairValueFieldEncoding(flowConfig, aliasMap) : flowConfig;
  }

  private containsLikelyMojibakeFieldEncoding(value: any): boolean {
    if (typeof value === "string") {
      return /[\uFFFD\uE000-\uF8FF]|缁|鏃|涓|鍟|鏀|鎴|閲|棰|姹|傚/.test(value);
    }
    if (Array.isArray(value)) return value.some((item) => this.containsLikelyMojibakeFieldEncoding(item));
    if (value && typeof value === "object") {
      return Object.values(value as Record<string, any>).some((item) =>
        this.containsLikelyMojibakeFieldEncoding(item),
      );
    }
    return false;
  }

  private async buildMojibakeFieldAliasMap(flowConfig: any, primaryDatasetId: string): Promise<Map<string, string>> {
    const aliasMap = new Map<string, string>();
    const repository = this.datasetFieldRepository as any;
    if (!repository || typeof repository.find !== "function") return aliasMap;

    const datasetIds = new Set<string>();
    if (primaryDatasetId) datasetIds.add(String(primaryDatasetId));
    this.collectFlowDatasetIds(flowConfig, datasetIds);
    const ids = [...datasetIds].filter(Boolean);
    if (ids.length === 0) return aliasMap;

    let fields: DatasetFieldEntity[] = [];
    try {
      fields = await repository.find({
        where: ids.length === 1 ? { datasetId: ids[0] } : { datasetId: In(ids) },
        select: {
          physicalFieldName: true,
          businessFieldCode: true,
          businessFieldName: true,
        } as any,
      });
    } catch {
      return aliasMap;
    }
    if (!Array.isArray(fields)) return aliasMap;

    for (const field of fields) {
      const physical = String(field.physicalFieldName || "").trim();
      if (!physical) continue;
      const candidates = [
        field.physicalFieldName,
        field.businessFieldCode,
        field.businessFieldName,
      ];
      for (const candidate of candidates) {
        const text = String(candidate || "").trim();
        if (!text) continue;
        const mojibake = this.toGbkMojibake(text);
        if (mojibake && mojibake !== text) aliasMap.set(mojibake, physical);
      }
    }
    return aliasMap;
  }

  private collectFlowDatasetIds(flowConfig: any, datasetIds: Set<string>) {
    const parsed = this.parseFlowConfig(flowConfig);
    const collectFromRelation = (relation: any) => {
      const dsId = String(relation?.rightDatasetId || "").trim();
      if (dsId) datasetIds.add(dsId);
    };

    if (this.isFlowV2(parsed)) {
      for (const node of parsed.nodes) {
        const cfg = node?.config || {};
        const sourceDatasetId = String(cfg.datasetId || "").trim();
        if (sourceDatasetId) datasetIds.add(sourceDatasetId);
        const relations = Array.isArray(cfg.relations) ? cfg.relations : [];
        relations.forEach(collectFromRelation);
      }
      return;
    }

    if (Array.isArray(parsed)) {
      for (const step of parsed) {
        const cfg = step?.config || {};
        const relations = Array.isArray(cfg.relations) ? cfg.relations : [];
        relations.forEach(collectFromRelation);
      }
    }
  }

  private toGbkMojibake(value: string): string {
    if (!value || [...value].every((char) => char.charCodeAt(0) <= 0x7f)) return "";
    try {
      return new TextDecoder("gbk").decode(Buffer.from(value, "utf8"));
    } catch {
      return "";
    }
  }

  private repairValueFieldEncoding<T>(value: T, aliasMap: Map<string, string>): T {
    if (typeof value === "string") {
      return this.repairFieldString(value, aliasMap) as T;
    }
    if (Array.isArray(value)) {
      return value.map((item) => this.repairValueFieldEncoding(item, aliasMap)) as T;
    }
    if (value && typeof value === "object") {
      const result: Record<string, any> = {};
      for (const [key, item] of Object.entries(value as Record<string, any>)) {
        result[key] = this.repairValueFieldEncoding(item, aliasMap);
      }
      return result as T;
    }
    return value;
  }

  private repairFieldString(value: string, aliasMap: Map<string, string>): string {
    const exact = aliasMap.get(value);
    if (exact) return exact;
    if (!value.includes("`")) return value;
    return value.replace(/`([^`]*)`/g, (_match, fieldName: string) => {
      const trimmed = String(fieldName || "").trim();
      return "`" + (aliasMap.get(trimmed) || fieldName) + "`";
    });
  }

  private async resolveFlowSourceTable(
    flowConfig: any,
    fallbackDatasetId: string,
    fallbackTableName?: string | null,
    preferredInputNodeId?: string,
  ): Promise<{ datasetId: string; tableName: string | null }> {
    const parsed = this.parseFlowConfig(flowConfig);
    if (this.isFlowV2(parsed)) {
      const targetInputNodeId = this.resolveFlowV2TargetInputNodeId(parsed, preferredInputNodeId);
      const sourceNode = this.findSourceNodeForInput(parsed, targetInputNodeId) || parsed.nodes.find((node) => node.nodeType === "source");
      const cfg = sourceNode?.config || {};
      const tableName = String(cfg.tableName || "").trim();
      if (tableName) {
        return {
          datasetId: String(cfg.datasetId || fallbackDatasetId),
          tableName,
        };
      }
    }
    return {
      datasetId: fallbackDatasetId,
      tableName: fallbackTableName || (await this.getAvailableTableName(fallbackDatasetId)),
    };
  }

  private resolveFlowV2TargetInputNodeId(flow: AnalysisFlowV2, preferredInputNodeId?: string): string | undefined {
    if (preferredInputNodeId) return preferredInputNodeId;
    const chartNode =
      (flow.chartNodeId ? flow.nodes.find((node) => node.nodeId === flow.chartNodeId) : undefined) ||
      [...flow.nodes].reverse().find((node) => node.nodeType === "chart");
    if (chartNode?.inputNodeId) return chartNode.inputNodeId;
    const nonChartNodes = flow.nodes.filter((node) => node.nodeType !== "chart");
    if (nonChartNodes.length > 0 && nonChartNodes.every((node) => node.nodeType === "source")) {
      return nonChartNodes[0].nodeId;
    }
    const lastNonChart = [...flow.nodes].reverse().find((node) => node.nodeType !== "chart");
    return lastNonChart?.outputNodeId || lastNonChart?.nodeId;
  }

  private findSourceNodeForInput(flow: AnalysisFlowV2, inputNodeId?: string): AnalysisFlowNode | undefined {
    const byNodeId = new Map(flow.nodes.map((node) => [node.nodeId, node]));
    const byOutputId = new Map(
      flow.nodes
        .filter((node) => !!node.outputNodeId)
        .map((node) => [node.outputNodeId as string, node]),
    );
    let currentId = inputNodeId;
    const seen = new Set<string>();
    while (currentId && !seen.has(currentId)) {
      seen.add(currentId);
      const node = byNodeId.get(currentId) || byOutputId.get(currentId);
      if (!node) break;
      if (node.nodeType === "source") return node;
      const cfg = node.config || {};
      currentId = String(cfg.leftInputNodeId || node.inputNodeId || "").trim();
    }
    return undefined;
  }

  private findAggregatePreviewDateWindow(
    flowConfig: any,
    dateField?: string,
  ): { field: string; granularity: string } | null {
    const parsed = this.parseFlowConfig(flowConfig);
    if (!this.isFlowV2(parsed) || !dateField) return null;
    const normalizedDateField = String(dateField).trim();
    if (!normalizedDateField) return null;

    for (const node of [...parsed.nodes].reverse()) {
      const cfg = node?.config || {};
      if (node.nodeType === "groupBy") {
        const groupFields = Array.isArray(cfg.groupFields)
          ? cfg.groupFields.map((item: any) => this.normalizeGroupFieldConfig(item)).filter((item) => item.field)
          : [];
        const match = groupFields.find((item) => String(item.field || "").trim() === normalizedDateField);
        if (match) {
          const granularity = String(match.granularity || "day").toLowerCase();
          return {
            field: normalizedDateField,
            granularity: !granularity || granularity === "none" ? "day" : granularity,
          };
        }
      }
      if (node.nodeType === "timeCompare") {
        const timeField = String(cfg.dateField || cfg.timeField || "").trim();
        if (timeField === normalizedDateField) {
          const granularity = String(cfg.granularity || cfg.period || "day").toLowerCase();
          return {
            field: normalizedDateField,
            granularity: !granularity || granularity === "none" ? "day" : granularity,
          };
        }
      }
    }

    return null;
  }

  // ========================
  // 字段获取
  // ========================

  async getAnalysisFields(id: string) {
    const entity = await this.getAnalysisTableEntity(id);
    const fields = await this.datasetFieldRepository.find({
      where: { datasetId: entity.datasetId },
      order: { sortNo: "ASC", createdAt: "ASC" },
    });
    const mapped: Array<{ code: string; name: string; type: string; origin: string; sourceTable: string | null }> = fields.map((f) => ({
      code: f.businessFieldCode || f.physicalFieldName,
      name:
        f.businessFieldName || f.businessFieldCode || f.physicalFieldName,
      type: f.fieldType || "string",
      origin: "dataset" as const,
      sourceTable: f.sourceTableName,
    }));
    for (const step of this.normalizeFlowConfig(entity.flowConfig)) {
      if (step.stepType === "computedField") {
        const cfg = step.config as any;
        if (cfg.fieldName) {
          mapped.push({
            code: cfg.fieldName,
            name: cfg.fieldName,
            type: "number",
            origin: "computed" as const,
            sourceTable: null,
          });
        }
      }
      if (step.stepType === "dataMerge") {
        const cfg = step.config as any;
        const relations = Array.isArray(cfg?.relations) ? cfg.relations : [cfg];
        for (const rel of relations) {
          const selectedFields = Array.isArray(rel?.selectedFields)
            ? rel.selectedFields
            : Array.isArray(rel?.fields)
              ? rel.fields
              : [];
          for (const selected of selectedFields) {
            const field = typeof selected === "string" ? selected : selected?.field;
            if (!field) continue;
            const alias = typeof selected === "string"
              ? rel?.fieldAliases?.[selected] || selected
              : selected.alias || selected.name || field;
            if (mapped.some((item) => item.code === alias)) continue;
            mapped.push({
              code: alias,
              name: alias,
              type: typeof selected === "string" ? "string" : selected.type || "string",
              origin: "merged" as const,
              sourceTable: rel?.rightTableName || null,
            });
          }
        }
      }
    }
    const tables = await this.getAvailableTables(entity.datasetId);
    const seenFieldCodes = new Set<string>();
    const dedupedFields = mapped.filter((field) => {
      const code = String(field.code || '').trim();
      if (!code) return false;
      if (seenFieldCodes.has(code)) return false;
      seenFieldCodes.add(code);
      return true;
    });
    return {
      analysisTableId: id,
      fields: dedupedFields,
      tables,
      flowConfig: entity.flowConfig,
    };
  }

  // ========================
  // 数据查询
  // ========================

  private normalizeChartRuntimeQueryPayload(payload: any): any {
    const source = payload && typeof payload === 'object' ? payload : {};
    const queryPlan = source.queryPlan && typeof source.queryPlan === 'object'
      ? source.queryPlan
      : undefined;
    if (!queryPlan) return source;

    const dimensions = (Array.isArray(queryPlan.dimensions) ? queryPlan.dimensions : [])
      .map((dimension: any) => {
        if (typeof dimension === 'string') return dimension;
        const field = String(dimension?.field || '').trim();
        return field ? { ...dimension, field } : null;
      })
      .filter(Boolean);
    const measures = (Array.isArray(queryPlan.measures) ? queryPlan.measures : [])
      .map((measure: any) => {
        const id = String(measure?.id || measure?.field || '').trim();
        if (!id) return null;
        if (measure.kind === 'ratio') {
          return {
            field: id,
            alias: id,
            aggregation: 'RATIO',
            metricKind: 'ratio',
            numeratorField: String(measure.numerator?.field || '').trim(),
            denominatorField: String(measure.denominator?.field || '').trim(),
            numeratorAggregation: measure.numerator?.aggregation || 'SUM',
            denominatorAggregation: measure.denominator?.aggregation || 'SUM',
            ratioMultiplier: Number.isFinite(Number(measure.multiplier)) ? Number(measure.multiplier) : 100,
          };
        }
        const field = String(measure.field || '').trim();
        return field
          ? {
              field,
              alias: id,
              aggregation: measure.aggregation || 'SUM',
            }
          : null;
      })
      .filter(Boolean);
    const planFilters = Array.isArray(queryPlan.filters) ? queryPlan.filters : [];
    const filters = Array.isArray(source.filters) && source.filters.length > 0
      ? source.filters
      : planFilters;
    const queryPlanOrderBy = buildQueryOrderBy(dimensions, {
      orderBy: queryPlan.orderBy,
      sort: queryPlan.sort,
    }, {
      allowExplicitWithoutDimensions: source.chartType === 'table',
    });
    const orderBy = Array.isArray(source.orderBy) && source.orderBy.length > 0
      ? source.orderBy
      : queryPlanOrderBy.length > 0
        ? queryPlanOrderBy
        : undefined;
    const cacheFields = [...new Set([
      ...(Array.isArray(queryPlan.cacheFields) ? queryPlan.cacheFields : []),
      ...(Array.isArray(source.cacheFields) ? source.cacheFields : []),
    ].map((field) => String(field || '').trim()).filter(Boolean))];

    return {
      ...source,
      chartId: source.chartId || queryPlan.chartId,
      inputNodeId: queryPlan.inputNodeId || source.inputNodeId || source.chartInputNodeId,
      chartInputNodeId: queryPlan.inputNodeId || source.chartInputNodeId || source.inputNodeId,
      dimensions,
      measures,
      filters,
      orderBy,
      cacheFields,
    };
  }

  async queryAnalysisDataBatch(
    id: string,
    requests: Array<{ key: string; payload: any }>,
  ): Promise<Record<string, AnalysisBatchQueryResult>> {
    const entity = await this.getAnalysisTableEntity(id);
    return this.queryAnalysisDataBatchForEntity(entity, id, requests);
  }

  async queryPublishedAnalysisDataBatch(
    snapshot: PublishedAnalysisQuerySnapshot,
    requests: Array<{ key: string; payload: any }>,
  ): Promise<Record<string, AnalysisBatchQueryResult>> {
    const entity = this.publishedAnalysisEntity(snapshot);
    return this.queryAnalysisDataBatchForEntity(
      entity as AnalysisTableEntity,
      this.publishedAnalysisCacheIdentity(snapshot),
      requests,
    );
  }

  private async queryAnalysisDataBatchForEntity(
    entity: AnalysisTableEntity,
    cacheIdentity: string,
    requests: Array<{ key: string; payload: any }>,
  ): Promise<Record<string, AnalysisBatchQueryResult>> {
    const normalizedRequests = (requests || []).filter((request) => request?.key && request?.payload);
    if (normalizedRequests.length === 0) return {};

    const output: Record<string, AnalysisBatchQueryResult> = {};
    try {
      const prepared: Array<any> = [];

      for (const request of normalizedRequests) {
        const payload = this.normalizeChartRuntimeQueryPayload(request.payload);
        const activeRawFlowConfig = payload.flowConfig !== undefined ? payload.flowConfig : entity.flowConfig;
        const sourceInfo = await this.resolveFlowSourceTable(
          activeRawFlowConfig,
          entity.datasetId,
          payload.tableName || payload.selectedTable || entity.selectedTable,
          payload.inputNodeId || payload.chartInputNodeId,
        );
        if (!sourceInfo.tableName) {
          output[request.key] = { rows: [], total: 0 };
          continue;
        }
        const pgTable = this.getPgTableName(sourceInfo.datasetId, sourceInfo.tableName);
        let queryPayload = { ...payload, __queryMode: true, datasetId: sourceInfo.datasetId };
        const repairedRequest = await this.repairAnalysisRequestFieldEncoding(
          activeRawFlowConfig,
          queryPayload,
          sourceInfo.datasetId,
        );
        queryPayload = repairedRequest.payload;
        const fieldPermissionGuard = await this.createAnalysisFieldPermissionGuard(
          repairedRequest.flowConfig,
          sourceInfo.datasetId,
          payload,
        );
        const flowContext = this.buildAnalysisFlowSQL(
          repairedRequest.flowConfig,
          pgTable,
          queryPayload,
          fieldPermissionGuard,
        );
        this.assertAnalysisRuntimeFieldPermissions(flowContext, queryPayload);
        queryPayload = this.withBatchCacheSourceFieldsProjected(queryPayload);
        const whereParts = [...flowContext.whereParts];
        const params = [...flowContext.params];
        const fromParts = [...flowContext.fromParts];
        const rowPermission = await this.applyRowPermissionWhere(
          entity,
          payload,
          whereParts,
          params,
          flowContext.permissionTargets,
          fromParts,
        );
        const cacheVersionIdentity = this.batchCacheVersionIdentity(entity, payload, queryPayload);
        const signature = this.stableBatchValue({
          pgTable,
          inputNodeId: payload.inputNodeId || payload.chartInputNodeId || '',
          fromParts,
          whereParts,
          params,
          cacheVersionIdentity,
          userId: payload.simulateUserId || payload.userId || payload.currentUserId || '',
          accessContext: payload.accessContext || '',
          dashboardId: payload.dashboardId || '',
        });
        prepared.push({
          key: request.key,
          payload: queryPayload,
          sourceDatasetId: sourceInfo.datasetId,
          flowContext,
          fromParts,
          whereParts,
          params,
          rowPermission,
          signature,
        });
      }

      const groups = new Map<string, any[]>();
      for (const request of prepared) {
        groups.set(request.signature, [...(groups.get(request.signature) || []), request]);
      }

      for (const group of groups.values()) {
        const cacheKey = cacheIdentity + ':' + group[0].signature;
        if (group.length === 1) {
          const request = group[0];
          const cacheEntry = await this.lookupBatchCache(cacheKey, this.collectBatchRequestedFields(group));
          if (cacheEntry) {
            Object.assign(output, await this.executeCachedBatchGroup(group, cacheEntry));
          } else {
            output[request.key] = await this.queryAnalysisDataForEntity(entity, request.payload);
          }
          continue;
        }
        const cacheEntry = await this.getOrCreateBatchCache(cacheKey, group);
        Object.assign(output, await this.executeCachedBatchGroup(group, cacheEntry));
      }
      return output;
    } catch (err: any) {
      this.logger.error("queryAnalysisDataBatch failed", err.message);
      if (err instanceof ForbiddenException) throw err;
      throw new BadRequestException(err.message || "批量查询失败");
    }
  }

  private async getOrCreateBatchCache(cacheKey: string, group: Array<any>): Promise<AnalysisBatchCacheEntry> {
    const requiredFields = this.collectBatchRequestedFields(group);
    const existingPromise = this.batchUpstreamCache.get(cacheKey);
    if (existingPromise) {
      try {
        const existing = await existingPromise;
        const hasAllFields = [...requiredFields].every((field) => existing.fields.has(field));
        if (existing.expiresAt > Date.now() && hasAllFields) {
          this.recordBatchCacheMetric('warmHit');
          this.refreshBatchCacheMetrics();
          return existing;
        }
        this.recordBatchCacheMetric(existing.expiresAt <= Date.now() ? 'expiredMiss' : 'coverageMiss');
        await this.releaseBatchCache(cacheKey, existingPromise, existing);
      } catch {
        this.batchUpstreamCache.delete(cacheKey);
      }
    }

    this.recordBatchCacheMetric('admittedBuild');
    const operation = this.createBatchCache(cacheKey, group, requiredFields);
    this.batchUpstreamCache.set(cacheKey, operation);
    this.refreshBatchCacheMetrics();
    await this.trimBatchCache();
    try {
      const entry = await operation;
      this.refreshBatchCacheMetrics();
      return entry;
    } catch (error) {
      if (this.batchUpstreamCache.get(cacheKey) === operation) this.batchUpstreamCache.delete(cacheKey);
      this.refreshBatchCacheMetrics();
      throw error;
    }
  }

  private async lookupBatchCache(
    cacheKey: string,
    requiredFields: Set<string>,
  ): Promise<AnalysisBatchCacheEntry | undefined> {
    const existingPromise = this.batchUpstreamCache.get(cacheKey);
    if (!existingPromise) {
      this.recordBatchCacheMetric('singleColdMiss');
      this.refreshBatchCacheMetrics();
      return undefined;
    }
    try {
      const existing = await existingPromise;
      if (existing.expiresAt <= Date.now()) {
        this.recordBatchCacheMetric('expiredMiss');
        await this.releaseBatchCache(cacheKey, existingPromise, existing);
        return undefined;
      }
      const hasAllFields = [...requiredFields].every((field) => existing.fields.has(field));
      if (!hasAllFields) {
        this.recordBatchCacheMetric('coverageMiss');
        this.refreshBatchCacheMetrics();
        return undefined;
      }
      this.batchUpstreamCache.delete(cacheKey);
      this.batchUpstreamCache.set(cacheKey, existingPromise);
      this.recordBatchCacheMetric('warmHit');
      this.refreshBatchCacheMetrics();
      return existing;
    } catch {
      this.batchUpstreamCache.delete(cacheKey);
      this.refreshBatchCacheMetrics();
      return undefined;
    }
  }

  private async createBatchCache(
    cacheKey: string,
    group: Array<any>,
    requestedFields: Set<string>,
  ): Promise<AnalysisBatchCacheEntry> {
    const first = group[0];
    const client = new Client({ connectionString: process.env["DATABASE_URL"] });
    await client.connect();
    try {
      const sourceTables = [...new Set(
        first.fromParts
          .join(' ')
          .match(/"(ds_[^"]+)"/g)
          ?.map((value: string) => value.slice(1, -1)) || [],
      )];
      for (const tableName of sourceTables) {
        const existsResult = await client.query(
          "SELECT EXISTS (SELECT FROM information_schema.tables WHERE table_name = $1)",
          [tableName],
        );
        if (!existsResult.rows[0]?.exists) throw new Error('数据表 ' + tableName + ' 尚未同步');
      }

      const dedupeAliases = new Map<string, string[]>();
      const fieldGranularities = new Map<string, string>();
      const baseSelects = [...requestedFields].map((field) =>
        first.flowContext.fieldExpr(field) + ' AS ' + this.quoteIdent(field),
      );
      for (const field of requestedFields) {
        const meta = first.flowContext.fieldMeta?.(field) || {};
        const granularity = this.normalizeDateFilterGranularity((meta as any).granularity);
        if (granularity) fieldGranularities.set(field, granularity);
        const keyExprs = Array.isArray(meta.aggregateKeyExprs)
          ? [...new Set(meta.aggregateKeyExprs.filter((expr: unknown) => typeof expr === 'string' && expr))] as string[]
          : [];
        const aliases = keyExprs.map((expr, index) => {
          const alias = '__dashboard_dedupe_' + dedupeAliases.size + '_' + index;
          baseSelects.push(expr + ' AS ' + this.quoteIdent(alias));
          return alias;
        });
        if (aliases.length > 0) dedupeAliases.set(field, aliases);
      }
      if (baseSelects.length === 0) baseSelects.push('1 AS "__dashboard_batch_value"');
      const tableName = '__dashboard_batch_' + (++this.batchCacheSequence);
      const fromSql = first.fromParts.join(' ');
      const whereSql = first.whereParts.length > 0 ? ' WHERE ' + first.whereParts.join(' AND ') : '';
      await client.query(
        'CREATE TEMP TABLE ' + this.quoteIdent(tableName) + ' ON COMMIT PRESERVE ROWS AS SELECT ' +
          baseSelects.join(', ') + ' FROM ' + fromSql + whereSql,
        first.params,
      );
      await client.query('ANALYZE ' + this.quoteIdent(tableName));
      const entryPromise = this.batchUpstreamCache.get(cacheKey);
      const timer = setTimeout(() => {
        const cached = this.batchUpstreamCache.get(cacheKey);
        if (!cached || cached !== entryPromise) return;
        cached.then((entry) => this.releaseBatchCache(cacheKey, cached, entry)).catch(() => undefined);
      }, this.batchCacheTtlMs);
      timer.unref?.();
      return {
        client,
        tableName,
        fields: requestedFields,
        dedupeAliases,
        fieldGranularities,
        expiresAt: Date.now() + this.batchCacheTtlMs,
        timer,
        queue: Promise.resolve(),
      };
    } catch (error) {
      await client.end().catch(() => undefined);
      throw error;
    }
  }

  private collectBatchRequestedFields(group: Array<any>): Set<string> {
    const requestedFields = new Set<string>();
    for (const request of group) {
      const payload = request.payload || {};
      (payload.cacheFields || []).forEach((field: unknown) => field && requestedFields.add(String(field)));
      (payload.fields || []).forEach((field: unknown) => field && requestedFields.add(String(field)));
      (payload.dimensions || []).forEach((dimension: any) => {
        const field = typeof dimension === 'string' ? dimension : dimension?.field;
        if (field) requestedFields.add(String(field));
      });
      (payload.filters || []).forEach((filter: any) => filter?.field && requestedFields.add(String(filter.field)));
      (payload.measures || []).forEach((measure: any) => {
        [measure?.field, measure?.numeratorField, measure?.denominatorField]
          .filter(Boolean)
          .forEach((field) => requestedFields.add(String(field)));
      });
    }
    return requestedFields;
  }

  private batchProjectionParts(payload: any): { detailFields: string[]; dimensions: any[]; measures: any[] } {
    const detailFields = Array.isArray(payload?.fields)
      ? payload.fields.filter(Boolean).map(String)
      : [];
    return {
      detailFields,
      dimensions: detailFields.length > 0
        ? []
        : (Array.isArray(payload?.dimensions) ? payload.dimensions : [])
            .map((dimension: any) => typeof dimension === 'string' ? { field: dimension } : dimension)
            .filter((dimension: any) => dimension?.field),
      measures: detailFields.length > 0
        ? []
        : (Array.isArray(payload?.measures) ? payload.measures.filter((measure: any) => measure?.field) : []),
    };
  }

  private buildQueryOrderProjection(
    detailFields: string[],
    dimensions: any[],
    measures: any[],
  ): { orderFields: Map<string, string>; fallbackOrderField: string } {
    const orderFields = new Map<string, string>();
    for (const field of detailFields) {
      const normalized = String(field || '').trim();
      if (normalized) orderFields.set(normalized, normalized);
    }
    let fallbackOrderField = '';
    for (const dimension of dimensions) {
      const field = String(dimension?.field || '').trim();
      const alias = String(dimension?.alias || dimension?.field || '').trim();
      const id = String(dimension?.id || '').trim();
      if (!fallbackOrderField && (alias || field)) fallbackOrderField = alias || field;
      if (field) orderFields.set(field, alias || field);
      if (id) orderFields.set(id, alias || field);
      if (alias) orderFields.set(alias, alias);
    }
    for (const measure of measures) {
      const field = String(measure?.field || '').trim();
      const alias = this.measureAlias(measure);
      const id = String(measure?.id || '').trim();
      if (id && id !== field) orderFields.set(id, alias);
      if (alias) orderFields.set(alias, alias);
      if (field && !orderFields.has(field)) orderFields.set(field, alias);
    }
    return { orderFields, fallbackOrderField };
  }

  private withBatchCacheSourceFieldsProjected(payload: any): any {
    if (!Array.isArray(payload?.cacheFields)) return payload;
    const { detailFields, dimensions, measures } = this.batchProjectionParts(payload);
    const { orderFields } = this.buildQueryOrderProjection(detailFields, dimensions, measures);
    const sourceFieldsByKey = buildQuerySourceFieldProjection({ detailFields, dimensions, measures });
    const unavailableOrderFields = new Set(
      (Array.isArray(payload.orderBy) ? payload.orderBy : [])
        .map((order: any) => String(order?.field || '').trim())
        .filter((field: string) => field && !orderFields.has(field)),
    );
    const cacheFields = payload.cacheFields
      .flatMap((field: unknown) => {
        const normalized = String(field || '').trim();
        if (!normalized) return [];
        return projectQuerySourceFields([normalized], sourceFieldsByKey);
      })
      .filter((field: string) => field && !unavailableOrderFields.has(field));
    const projectedCacheFields = [...new Set(cacheFields)];
    if (
      unavailableOrderFields.size === 0
      && projectedCacheFields.length === payload.cacheFields.length
      && projectedCacheFields.every((field, index) => field === String(payload.cacheFields[index] || '').trim())
    ) {
      return payload;
    }
    return { ...payload, cacheFields: projectedCacheFields };
  }

  private resolveOrderByParts(
    orderBy: any,
    orderFields: Map<string, string>,
    fallbackOrderField?: string,
  ): {
    orderByParts: string[];
    orderByItems: Array<{ field: string; direction: 'ASC' | 'DESC' }>;
    diagnostics: Array<{ code: string; message: string; field: string }>;
  } {
    const orderByParts: string[] = [];
    const orderByItems: Array<{ field: string; direction: 'ASC' | 'DESC' }> = [];
    const diagnostics: Array<{ code: string; message: string; field: string }> = [];
    const resolvedFields = new Set<string>();
    if (Array.isArray(orderBy)) {
      for (const ob of orderBy) {
        const orderField = String(ob?.field || '').trim();
        if (!orderField) continue;
        const expr = orderFields.get(orderField);
        if (expr) {
          const direction = String(ob?.direction || '').toLowerCase() === 'desc' ? 'DESC' : 'ASC';
          orderByParts.push(this.quoteIdent(expr) + ' ' + direction);
          orderByItems.push({ field: expr, direction });
          resolvedFields.add(orderField);
          resolvedFields.add(expr);
          continue;
        }
        diagnostics.push({
          code: 'SORT_FIELD_UNAVAILABLE',
          field: orderField,
          message: '排序字段“' + orderField + '”不在当前图表查询投影中，已回退到稳定维度排序',
        });
      }
    }
    if (diagnostics.length > 0) {
      const fallbackKey = String(fallbackOrderField || '').trim();
      const fallbackExpr = fallbackKey ? orderFields.get(fallbackKey) : undefined;
      if (fallbackExpr && !resolvedFields.has(fallbackKey) && !resolvedFields.has(fallbackExpr)) {
        orderByParts.push(this.quoteIdent(fallbackExpr) + ' ASC');
        orderByItems.push({ field: fallbackExpr, direction: 'ASC' });
      }
    }
    return { orderByParts, orderByItems, diagnostics };
  }

  private buildCachedBatchSql(
    group: Array<any>,
    cacheEntry: AnalysisBatchCacheEntry,
  ): { sql: string; params: unknown[]; diagnosticsByKey: Record<string, Array<{ code: string; message: string; field: string }>> } {
    const ctes: string[] = [];
    const jsonEntries: string[] = [];
    const params: unknown[] = [];
    const diagnosticsByKey: Record<string, Array<{ code: string; message: string; field: string }>> = {};
    group.forEach((request, index) => {
      const payload = request.payload || {};
      const filteredName = '__dashboard_batch_filtered_' + index;
      const queryName = '__dashboard_batch_query_' + index;
      const filterParts = this.buildFilterSQL(
        payload.filters || [],
        params.length,
        {},
        (field) => this.quoteIdent(field),
        (field) => ({ granularity: cacheEntry.fieldGranularities.get(field) }),
      );
      params.push(...filterParts.values);
      ctes.push(
        this.quoteIdent(filteredName) + ' AS (SELECT * FROM ' + this.quoteIdent(cacheEntry.tableName) +
          (filterParts.sql ? ' WHERE ' + filterParts.sql : '') + ')',
      );
      const detailFields = Array.isArray(payload.fields) ? payload.fields.filter(Boolean).map(String) : [];
      const dimensions = detailFields.length > 0
        ? []
        : (Array.isArray(payload.dimensions) ? payload.dimensions : [])
            .map((dimension: any) => typeof dimension === 'string' ? { field: dimension } : dimension)
            .filter((dimension: any) => dimension?.field);
      const measures = detailFields.length > 0
        ? []
        : (Array.isArray(payload.measures) ? payload.measures.filter((measure: any) => measure?.field) : []);
      const selectParts: string[] = [];
      const groupByParts: string[] = [];
      let scalarSubqueryCount = 0;
      for (const dimension of dimensions) {
        const field = String(dimension.field);
        const alias = String(dimension.alias || field);
        const expr = this.applyDateGranularity(this.quoteIdent(field), dimension.granularity);
        selectParts.push(expr + ' AS ' + this.quoteIdent(alias));
        groupByParts.push(expr);
      }
      for (const measure of measures) {
        const field = String(measure.field || '');
        const aggregation = this.normalizeMeasureAggregation(measure.aggregation, 'SUM');
        const keys = dimensions.length === 0 && aggregation === 'SUM' && !this.isRatioMeasure(measure)
          ? (cacheEntry.dedupeAliases.get(field) || [])
          : [];
        const valueSql = keys.length > 0
          ? '(SELECT SUM("__dedupe_value") FROM (SELECT MAX(' + this.quoteIdent(field) + ') AS "__dedupe_value" FROM ' + this.quoteIdent(filteredName) + ' GROUP BY ' + keys.map((key) => this.quoteIdent(key)).join(', ') + ') AS "__dashboard_deduped")'
          : this.buildMeasureValueSQL(measure, (measureField) => this.quoteIdent(measureField));
        if (keys.length > 0) scalarSubqueryCount += 1;
        selectParts.push(valueSql + ' AS ' + this.quoteIdent(this.measureAlias(measure)));
      }
      for (const field of detailFields) selectParts.push(this.quoteIdent(field) + ' AS ' + this.quoteIdent(field));
      if (selectParts.length === 0) selectParts.push('*');
      const scalarOnlyQuery = dimensions.length === 0 && detailFields.length === 0 && measures.length > 0 && scalarSubqueryCount === measures.length;
      let querySql = 'SELECT ' + selectParts.join(', ') + (scalarOnlyQuery ? '' : ' FROM ' + this.quoteIdent(filteredName));
      if (groupByParts.length > 0) querySql += ' GROUP BY ' + groupByParts.join(', ');
      const orderByClause = this.buildBatchOrderByClause(payload, detailFields, dimensions, measures);
      querySql += orderByClause.sql;
      if (orderByClause.diagnostics.length > 0) diagnosticsByKey[request.key] = orderByClause.diagnostics;
      querySql += ' LIMIT ' + Math.min(Number(payload.limit) || 500, 5000);
      ctes.push(this.quoteIdent(queryName) + ' AS (' + querySql + ')');
      jsonEntries.push(
        this.sqlStringLiteral(request.key) +
          ', COALESCE((SELECT jsonb_agg(to_jsonb(batch_row)' +
          orderByClause.aggregateOrderBySql +
          ') FROM ' +
          this.quoteIdent(queryName) +
          " AS batch_row), '[]'::jsonb)",
      );
    });
    return {
      sql: 'WITH ' + ctes.join(', ') + ' SELECT jsonb_build_object(' + jsonEntries.join(', ') + ') AS "__dashboard_batch_rows"',
      params,
      diagnosticsByKey,
    };
  }

  private async executeCachedBatchGroup(
    group: Array<any>,
    cacheEntry: AnalysisBatchCacheEntry,
  ): Promise<Record<string, AnalysisBatchQueryResult>> {
    const batchSql = this.buildCachedBatchSql(group, cacheEntry);
    const result = await this.runBatchCacheQuery<any>(
      cacheEntry,
      () => cacheEntry.client.query(batchSql.sql, batchSql.params),
    );
    const groupedRows = result.rows?.[0]?.__dashboard_batch_rows || {};
    const output: Record<string, AnalysisBatchQueryResult> = {};
    for (const request of group) {
      const rawRows = Array.isArray(groupedRows?.[request.key]) ? groupedRows[request.key] : [];
      const fieldPermission = await this.applyFieldPermissionsToRows(request.sourceDatasetId, request.payload, rawRows);
      const rows = this.formatAnalysisRowsForOutput(fieldPermission.rows);
      output[request.key] = {
        rows,
        total: rows.length,
        sql: batchSql.sql,
        rowPermission: request.rowPermission,
        fieldPermission: fieldPermission.summary,
        ...(batchSql.diagnosticsByKey[request.key]?.length > 0
          ? { diagnostics: batchSql.diagnosticsByKey[request.key] }
          : {}),
      };
    }
    return output;
  }

  private async releaseBatchCache(
    cacheKey: string,
    cachePromise: Promise<AnalysisBatchCacheEntry>,
    entry: AnalysisBatchCacheEntry,
  ) {
    if (this.batchUpstreamCache.get(cacheKey) === cachePromise) this.batchUpstreamCache.delete(cacheKey);
    clearTimeout(entry.timer);
    await entry.queue.catch(() => undefined);
    await entry.client.end().catch(() => undefined);
    this.refreshBatchCacheMetrics();
  }

  private async runBatchCacheQuery<T>(entry: AnalysisBatchCacheEntry, task: () => Promise<T>): Promise<T> {
    const previous = entry.queue;
    let release: () => void = () => undefined;
    entry.queue = new Promise<void>((resolve) => { release = resolve; });
    await previous.catch(() => undefined);
    try {
      return await task();
    } finally {
      release();
    }
  }

  private async trimBatchCache() {
    while (this.batchUpstreamCache.size > this.maxBatchCacheEntries) {
      const oldest = this.batchUpstreamCache.entries().next().value as [string, Promise<AnalysisBatchCacheEntry>] | undefined;
      if (!oldest) return;
      const [key, promise] = oldest;
      try {
        await this.releaseBatchCache(key, promise, await promise);
        this.recordBatchCacheMetric('eviction');
      } catch {
        this.batchUpstreamCache.delete(key);
        this.refreshBatchCacheMetrics();
      }
    }
  }

  private recordBatchCacheMetric(name: 'warmHit' | 'coverageMiss' | 'expiredMiss' | 'singleColdMiss' | 'admittedBuild' | 'eviction') {
    this.analysisCacheMetricsService?.increment(name);
  }

  private refreshBatchCacheMetrics() {
    this.analysisCacheMetricsService?.setState({
      entries: this.batchUpstreamCache.size,
      inflightBuilds: [...this.batchUpstreamCache.values()].length,
      bytes: 0,
      oldestEntryAgeMs: 0,
    });
  }

  private async clearAnalysisBatchCache(analysisTableId?: string) {
    const prefix = analysisTableId ? analysisTableId + ':' : '';
    const entries = [...this.batchUpstreamCache.entries()]
      .filter(([key]) => !prefix || key.startsWith(prefix));
    await Promise.all(entries.map(async ([key, promise]) => {
      try {
        const entry = await promise;
        await this.releaseBatchCache(key, promise, entry);
      } catch {
        this.batchUpstreamCache.delete(key);
      }
    }));
  }

  async onModuleDestroy() {
    await this.clearAnalysisBatchCache();
  }

  private buildMaterializedBatchSql(group: Array<any>): { sql: string; params: unknown[] } {
    const first = group[0];
    const requestedFields = new Set<string>();
    for (const request of group) {
      const payload = request.payload || {};
      (payload.fields || []).forEach((field: unknown) => field && requestedFields.add(String(field)));
      (payload.dimensions || []).forEach((dimension: any) => {
        const field = typeof dimension === 'string' ? dimension : dimension?.field;
        if (field) requestedFields.add(String(field));
      });
      (payload.measures || []).forEach((measure: any) => {
        [measure?.field, measure?.numeratorField, measure?.denominatorField]
          .filter(Boolean)
          .forEach((field) => requestedFields.add(String(field)));
      });
    }
    const dedupeAliases = new Map<string, string[]>();
    const baseSelects = [...requestedFields].map((field) =>
      first.flowContext.fieldExpr(field) + ' AS ' + this.quoteIdent(field),
    );
    for (const field of requestedFields) {
      const meta = first.flowContext.fieldMeta?.(field) || {};
      const keyExprs = Array.isArray(meta.aggregateKeyExprs)
        ? [...new Set(meta.aggregateKeyExprs.filter((expr: unknown) => typeof expr === 'string' && expr))]
        : [];
      const aliases = keyExprs.map((expr: string, index: number) => {
        const alias = '__dashboard_dedupe_' + dedupeAliases.size + '_' + index;
        baseSelects.push(expr + ' AS ' + this.quoteIdent(alias));
        return alias;
      });
      if (aliases.length > 0) dedupeAliases.set(field, aliases);
    }
    if (baseSelects.length === 0) baseSelects.push('1 AS "__dashboard_batch_value"');
    const fromSql = first.fromParts.length > 0 ? first.fromParts.join(' ') : '';
    const whereSql = first.whereParts.length > 0 ? ' WHERE ' + first.whereParts.join(' AND ') : '';
    const ctes = [
      '"__dashboard_batch_base" AS MATERIALIZED (SELECT ' + baseSelects.join(', ') + ' FROM ' + fromSql + whereSql + ')',
    ];
    const jsonEntries: string[] = [];

    group.forEach((request, index) => {
      const payload = request.payload || {};
      const cteName = '__dashboard_batch_query_' + index;
      const detailFields = Array.isArray(payload.fields) ? payload.fields.filter(Boolean).map(String) : [];
      const dimensions = detailFields.length > 0
        ? []
        : (Array.isArray(payload.dimensions) ? payload.dimensions : [])
            .map((dimension: any) => typeof dimension === 'string' ? { field: dimension } : dimension)
            .filter((dimension: any) => dimension?.field);
      const measures = detailFields.length > 0
        ? []
        : (Array.isArray(payload.measures) ? payload.measures.filter((measure: any) => measure?.field) : []);
      const selectParts: string[] = [];
      const groupByParts: string[] = [];
      let scalarSubqueryCount = 0;
      for (const dimension of dimensions) {
        const field = String(dimension.field);
        const alias = String(dimension.alias || field);
        const expr = this.applyDateGranularity(this.quoteIdent(field), dimension.granularity);
        selectParts.push(expr + ' AS ' + this.quoteIdent(alias));
        groupByParts.push(expr);
      }
      for (const measure of measures) {
        const field = String(measure.field || '');
        const aggregation = this.normalizeMeasureAggregation(measure.aggregation, 'SUM');
        const keys = dimensions.length === 0 && aggregation === 'SUM' && !this.isRatioMeasure(measure)
          ? (dedupeAliases.get(field) || [])
          : [];
        const valueSql = keys.length > 0
          ? '(SELECT SUM("__dedupe_value") FROM (SELECT MAX(' + this.quoteIdent(field) + ') AS "__dedupe_value" FROM "__dashboard_batch_base" GROUP BY ' + keys.map((key) => this.quoteIdent(key)).join(', ') + ') AS "__dashboard_deduped")'
          : this.buildMeasureValueSQL(measure, (measureField) => this.quoteIdent(measureField));
        if (keys.length > 0) scalarSubqueryCount += 1;
        selectParts.push(valueSql + ' AS ' + this.quoteIdent(this.measureAlias(measure)));
      }
      for (const field of detailFields) {
        selectParts.push(this.quoteIdent(field) + ' AS ' + this.quoteIdent(field));
      }
      if (selectParts.length === 0) selectParts.push('*');
      const scalarOnlyQuery = dimensions.length === 0 && detailFields.length === 0 && measures.length > 0 && scalarSubqueryCount === measures.length;
      let querySql = 'SELECT ' + selectParts.join(', ') + (scalarOnlyQuery ? '' : ' FROM "__dashboard_batch_base"');
      if (groupByParts.length > 0) querySql += ' GROUP BY ' + groupByParts.join(', ');
      const orderByClause = this.buildBatchOrderByClause(payload, detailFields, dimensions, measures);
      querySql += orderByClause.sql;
      querySql += ' LIMIT ' + Math.min(Number(payload.limit) || 500, 5000);
      ctes.push(this.quoteIdent(cteName) + ' AS (' + querySql + ')');
      jsonEntries.push(
        this.sqlStringLiteral(request.key) +
        ", COALESCE((SELECT jsonb_agg(to_jsonb(batch_row)" +
        orderByClause.aggregateOrderBySql +
        ") FROM " +
        this.quoteIdent(cteName) +
        " AS batch_row), '[]'::jsonb)",
      );
    });

    return {
      sql: 'WITH ' + ctes.join(', ') + ' SELECT jsonb_build_object(' + jsonEntries.join(', ') + ') AS "__dashboard_batch_rows"',
      params: first.params,
    };
  }

  private buildBatchOrderBySql(
    payload: any,
    detailFields: string[],
    dimensions: any[],
    measures: any[],
  ): string {
    return this.buildBatchOrderByClause(payload, detailFields, dimensions, measures).sql;
  }

  private buildBatchOrderByClause(
    payload: any,
    detailFields: string[],
    dimensions: any[],
    measures: any[],
  ): {
    sql: string;
    aggregateOrderBySql: string;
    diagnostics: Array<{ code: string; message: string; field: string }>;
  } {
    if (!Array.isArray(payload.orderBy) || payload.orderBy.length === 0) {
      return { sql: '', aggregateOrderBySql: '', diagnostics: [] };
    }
    const { orderFields, fallbackOrderField } = this.buildQueryOrderProjection(detailFields, dimensions, measures);
    const resolved = this.resolveOrderByParts(payload.orderBy, orderFields, fallbackOrderField);
    return {
      sql: resolved.orderByParts.length > 0 ? ' ORDER BY ' + resolved.orderByParts.join(', ') : '',
      aggregateOrderBySql: resolved.orderByItems.length > 0
        ? ' ORDER BY ' + resolved.orderByItems.map((item) =>
            this.quoteIdent('batch_row') + '.' + this.quoteIdent(item.field) + ' ' + item.direction,
          ).join(', ')
        : '',
      diagnostics: resolved.diagnostics,
    };
  }

  private batchCacheVersionIdentity(
    entity: Partial<AnalysisTableEntity>,
    payload: Record<string, any>,
    queryPayload?: Record<string, any>,
  ) {
    return {
      sourceRevision: this.firstBatchIdentityValue(
        queryPayload?.sourceRevision,
        payload?.sourceRevision,
        (entity as any)?.sourceRevision,
        this.analysisSourceRevision(entity as Record<string, any>),
      ),
      dataRevision: this.firstBatchIdentityValue(queryPayload?.dataRevision, payload?.dataRevision),
      permissionRevision: this.firstBatchIdentityValue(queryPayload?.permissionRevision, payload?.permissionRevision),
      userScopeFingerprint: this.batchUserScopeFingerprint(queryPayload, payload),
    };
  }

  private batchUserScopeFingerprint(
    queryPayload?: Record<string, any>,
    payload?: Record<string, any>,
  ): string {
    const explicit = this.firstBatchIdentityValue(
      queryPayload?.userScopeFingerprint,
      payload?.userScopeFingerprint,
    );
    if (explicit !== '0') return explicit;
    return this.stableBatchValue({
      userId: queryPayload?.simulateUserId || queryPayload?.userId || queryPayload?.currentUserId ||
        payload?.simulateUserId || payload?.userId || payload?.currentUserId || '',
      accessContext: queryPayload?.accessContext || payload?.accessContext || '',
      dashboardId: queryPayload?.dashboardId || payload?.dashboardId || '',
      dataRuleMode: queryPayload?.dataRuleMode || payload?.dataRuleMode || '',
    });
  }

  private firstBatchIdentityValue(...values: unknown[]): string {
    for (const value of values) {
      if (value === undefined || value === null) continue;
      const normalized = String(value).trim();
      if (normalized) return normalized;
    }
    return '0';
  }

  private stableBatchValue(value: unknown): string {
    if (Array.isArray(value)) return '[' + value.map((item) => this.stableBatchValue(item)).join(',') + ']';
    if (value && typeof value === 'object') {
      const record = value as Record<string, unknown>;
      return '{' + Object.keys(record).sort().map((key) => JSON.stringify(key) + ':' + this.stableBatchValue(record[key])).join(',') + '}';
    }
    return JSON.stringify(value) ?? String(value);
  }

  private sqlStringLiteral(value: unknown): string {
    return "'" + String(value ?? '').replace(/'/g, "''") + "'";
  }

  async queryAnalysisData(id: string, payload: any) {
    const entity = await this.getAnalysisTableEntity(id);
    return this.queryAnalysisDataForEntity(entity, payload);
  }

  async queryPublishedAnalysisData(snapshot: PublishedAnalysisQuerySnapshot, payload: any) {
    const entity = this.publishedAnalysisEntity(snapshot);
    return this.queryAnalysisDataForEntity(entity as AnalysisTableEntity, payload);
  }

  private async queryAnalysisDataForEntity(entity: AnalysisTableEntity, payload: any) {
    payload = this.normalizeChartRuntimeQueryPayload(payload);
    const activeRawFlowConfig = payload.flowConfig !== undefined ? payload.flowConfig : entity.flowConfig;
    const sourceInfo = await this.resolveFlowSourceTable(
      activeRawFlowConfig,
      entity.datasetId,
      payload.tableName || payload.selectedTable || entity.selectedTable,
      payload.inputNodeId || payload.chartInputNodeId,
    );
    const tableName = sourceInfo.tableName;
    const sourceDatasetId = sourceInfo.datasetId;
    if (!tableName) return { rows: [], total: 0 };

    const pgTable = this.getPgTableName(sourceDatasetId, tableName);
    let queryPayload = { ...payload, __queryMode: true, datasetId: sourceDatasetId };
    const repairedRequest = await this.repairAnalysisRequestFieldEncoding(
      activeRawFlowConfig,
      queryPayload,
      sourceDatasetId,
    );
    queryPayload = repairedRequest.payload;
    const fieldPermissionGuard = await this.createAnalysisFieldPermissionGuard(
      repairedRequest.flowConfig,
      sourceDatasetId,
      payload,
    );
    const flowContext = this.buildAnalysisFlowSQL(
      repairedRequest.flowConfig,
      pgTable,
      queryPayload,
      fieldPermissionGuard,
    );
    this.assertAnalysisRuntimeFieldPermissions(flowContext, queryPayload);
    const {
      selectParts,
      groupByParts,
      whereParts,
      params,
      fromParts,
      orderByParts,
      orderByDiagnostics,
      computedFields,
      permissionTargets,
      fieldExpr,
      fieldMeta,
    } = flowContext;
    const queryDiagnostics = Array.isArray(orderByDiagnostics) ? orderByDiagnostics : [];
    const client = new Client({ connectionString: process.env["DATABASE_URL"] });
    try {
      await client.connect();
      // 检查 PG 表是否存在
      const existsResult = await client.query(
        "SELECT EXISTS (SELECT FROM information_schema.tables WHERE table_name = $1)",
        [pgTable]
      );
      if (!existsResult.rows[0].exists) {
        return { rows: [], total: 0, warning: "数据表 " + pgTable + " 尚未同步" };
      }
      const rowPermission = await this.applyRowPermissionWhere(
        entity,
        payload || {},
        whereParts,
        params,
        permissionTargets,
        fromParts,
      );
      // 注入看板筛选器条件
      const filterParts = this.buildFilterSQL(
        payload.filters || [],
        params.length,
        computedFields,
        fieldExpr,
        fieldMeta,
      );
      if (filterParts.sql) {
        whereParts.push(filterParts.sql);
        params.push(...filterParts.values);
      }
      const fromSql = fromParts && fromParts.length > 0 ? fromParts.join(" ") : '"' + pgTable + '" AS "t0"';
      const whereSql = whereParts.length > 0 ? " WHERE " + whereParts.join(" AND ") : "";
      const payloadDimensions = Array.isArray(queryPayload.dimensions)
        ? queryPayload.dimensions.filter((field: string) => !!field)
        : [];
      const payloadMeasures = Array.isArray(queryPayload.measures)
        ? queryPayload.measures.filter((measure: any) => measure && measure.field)
        : [];
      const hasDedupeMeasure =
        typeof fieldMeta === "function" &&
        payloadMeasures.some((measure: any) => {
          const agg = String(measure.aggregation || "SUM").toUpperCase();
          const meta: any = fieldMeta(String(measure.field)) || {};
          return agg === "SUM" && Array.isArray(meta.aggregateKeyExprs) && meta.aggregateKeyExprs.length > 0;
        });
      const canUseScalarMeasureQuery =
        payloadDimensions.length === 0 &&
        payloadMeasures.length > 0 &&
        typeof fieldExpr === "function" &&
        hasDedupeMeasure;

      let sql: string;
      if (canUseScalarMeasureQuery) {
        const scalarSelectParts = payloadMeasures.map((measure: any, index: number) => {
          const field = String(measure.field);
          const agg = this.normalizeMeasureAggregation(measure.aggregation, "SUM");
          const alias = String(measure.alias || measure.name || measure.outputName || measure.field);
          if (this.isRatioMeasure(measure)) {
            return (
              "(SELECT " +
              this.buildMeasureValueSQL(measure, (ratioField) => fieldExpr(String(ratioField))) +
              " FROM " +
              fromSql +
              whereSql +
              ") AS " +
              this.quoteIdent(alias)
            );
          }
          const meta: any = fieldMeta(field) || {};
          const expr = fieldExpr(field);
          const dedupeKeys = agg === "SUM" && Array.isArray(meta.aggregateKeyExprs)
            ? [...new Set(meta.aggregateKeyExprs.filter((item: string) => !!item))]
            : [];
          if (dedupeKeys.length > 0) {
            const keySelects = dedupeKeys.map((keyExpr: string, keyIndex: number) =>
              keyExpr + " AS " + this.quoteIdent("__dedupe_key_" + keyIndex),
            );
            return (
              '(SELECT SUM("__dedupe_value") FROM (SELECT ' +
              [...keySelects, "MAX(" + (meta.rawExpr || expr) + ') AS "__dedupe_value"'].join(", ") +
              " FROM " +
              fromSql +
              whereSql +
              " GROUP BY " +
              dedupeKeys.join(", ") +
              ') AS "__dedupe_' +
              index +
              '") AS ' +
              this.quoteIdent(alias)
            );
          }
          return (
            "(SELECT " +
            agg +
            "(" +
            expr +
            ") FROM " +
            fromSql +
            whereSql +
            ") AS " +
            this.quoteIdent(alias)
          );
        });
        sql = "SELECT " + scalarSelectParts.join(", ");
      } else if (selectParts.length === 0) {
        // 防御: selectParts 为空时回退到全表查询
        sql = 'SELECT ' + this.analysisReadProjection(
          fieldPermissionGuard,
          sourceDatasetId,
          tableName,
          't0',
        ) + ' FROM "' + pgTable + '" AS "t0"';
      } else {
        sql =
          "SELECT " +
          selectParts.join(", ") +
          " FROM " +
          fromSql;
      }
      if (canUseScalarMeasureQuery) {
        const result = await client.query(sql, params);
        const fieldPermission = await this.applyFieldPermissionsToRows(sourceDatasetId, payload || {}, result.rows);
        const outputRows = this.formatAnalysisRowsForOutput(fieldPermission.rows);
        const total = outputRows.length;
        return {
          rows: outputRows,
          total,
          sql,
          rowPermission,
          fieldPermission: fieldPermission.summary,
          ...(queryDiagnostics.length > 0 ? { diagnostics: queryDiagnostics } : {}),
        };
      }
      if (whereSql) sql += whereSql;
      if (groupByParts.length > 0)
        sql += " GROUP BY " + groupByParts.join(", ");
      if (orderByParts.length > 0)
        sql += " ORDER BY " + orderByParts.join(", ");
      const limitVal = Math.min(payload.limit || 500, 5000);
      sql += " LIMIT " + limitVal;
      const result = await client.query(sql, params);
      const fieldPermission = await this.applyFieldPermissionsToRows(sourceDatasetId, payload || {}, result.rows);
      const outputRows = this.formatAnalysisRowsForOutput(fieldPermission.rows);
      const total = outputRows.length;
      return {
        rows: outputRows,
        total,
        sql,
        rowPermission,
        fieldPermission: fieldPermission.summary,
        ...(queryDiagnostics.length > 0 ? { diagnostics: queryDiagnostics } : {}),
      };
    } catch (err: any) {
      this.logger.error("queryAnalysisData failed", err.message);
      if (err instanceof ForbiddenException) throw err;
      throw new BadRequestException(err.message || "查询失败");
    } finally {
      await client.end();
    }
  }

  private publishedAnalysisEntity(snapshot: PublishedAnalysisQuerySnapshot): Partial<AnalysisTableEntity> {
    const flowConfig =
      snapshot.flowSnapshot ??
      snapshot.flowConfig ??
      snapshot.frozenQueryPlan?.flowSnapshot ??
      snapshot.queryPlanSnapshot?.flowSnapshot;
    const inputNodeId =
      snapshot.inputNodeId ||
      snapshot.frozenQueryPlan?.inputNodeId ||
      snapshot.queryPlanSnapshot?.inputNodeId ||
      '';
    return {
      id: String(snapshot.analysisTableId || ''),
      datasetId: String(snapshot.datasetId || ''),
      selectedTable: snapshot.selectedTable || snapshot.sourceTableName || snapshot.tableName || null,
      flowConfig: flowConfig as any,
      ...(inputNodeId ? { inputNodeId } as any : {}),
    };
  }

  private publishedAnalysisCacheIdentity(snapshot: PublishedAnalysisQuerySnapshot): string {
    return 'published:' + this.stableBatchValue({
      analysisTableId: snapshot.analysisTableId || '',
      datasetId: snapshot.datasetId || '',
      inputNodeId: snapshot.inputNodeId || snapshot.frozenQueryPlan?.inputNodeId || snapshot.queryPlanSnapshot?.inputNodeId || '',
      sourceRevision: snapshot.sourceRevision || '',
      sourceFingerprint: snapshot.sourceFingerprint || '',
      dataRevision: snapshot.dataRevision || '',
      permissionRevision: snapshot.permissionRevision || '',
      userScopeFingerprint: snapshot.userScopeFingerprint || '',
      flowSnapshot: snapshot.flowSnapshot || snapshot.flowConfig || snapshot.frozenQueryPlan?.flowSnapshot || snapshot.queryPlanSnapshot?.flowSnapshot || null,
    });
  }

  // ========================
  // Private helpers
  // ========================

  private async getAnalysisTableEntity(id: string) {
    const entity = await this.analysisTableRepository.findOne({ where: { id } });
    if (!entity) throw new NotFoundException("分析表不存在");
    return entity;
  }

  private analysisSourceRevision(entity: Record<string, any>): string {
    const updatedAt = entity.updatedAt;
    if (updatedAt instanceof Date) return String(updatedAt.getTime());
    if (updatedAt && typeof updatedAt.getTime === "function") return String(updatedAt.getTime());
    if (typeof updatedAt === "string" || typeof updatedAt === "number") {
      const parsed = new Date(updatedAt);
      if (Number.isFinite(parsed.getTime())) return String(parsed.getTime());
    }
    return "0";
  }

  private analysisChartStepIds(flowConfig: any): string[] {
    const parsed = this.parseFlowConfig(flowConfig);
    const nodes = (Array.isArray(parsed)
      ? parsed
      : Array.isArray(parsed?.nodes)
        ? parsed.nodes
        : Array.isArray(parsed?.steps)
          ? parsed.steps
          : []) as Array<Record<string, unknown>>;
    return [...new Set(nodes.flatMap((node) => {
      const type = String(node?.nodeType ?? node?.stepType ?? node?.type ?? "").trim();
      if (type !== "chart") return [];
      const id = String(node?.nodeId ?? node?.stepId ?? node?.id ?? "").trim();
      return id ? [id] : [];
    }))];
  }

  private async assertDatasetExists(datasetId: string) {
    const dataset = await this.datasetRepository.findOne({ where: { id: datasetId } });
    if (!dataset) throw new NotFoundException("数据集不存在");
  }

  private async assertTableCodeUnique(tableCode: string, excludeId?: string) {
    const exists = await this.analysisTableRepository.findOne({ where: { tableCode } });
    if (exists && exists.id !== excludeId) {
      if (exists.status === CommonStatus.INACTIVE) {
        await this.analysisTableRepository.remove(exists);
        return;
      }
      throw new ConflictException("分析表编码已存在");
    }
  }

  // ========================
  // Table name discovery (NEW - use DatasetFieldEntity, not configJson)
  // ========================

  /**
   * 从 DatasetFieldEntity 获取数据集下的可用表名
   * 替代了之前从 configJson.tables 读取的不可靠方式
   */
  private async getAvailableTableName(datasetId: string): Promise<string | null> {
    const tables = await this.getAvailableTables(datasetId);
    return tables.length > 0 ? tables[0] : null;
  }

  private async getAvailableTables(datasetId: string): Promise<string[]> {
    const fields = await this.datasetFieldRepository.find({
      where: { datasetId },
      select: { sourceTableName: true },
    });
    const tableNames = [
      ...new Set(
        fields.map((f) => f.sourceTableName).filter(Boolean)
      ),
    ] as string[];
    return tableNames;
  }

  private async getPreviewDateOrder(
    datasetId: string,
    tableName?: string,
  ): Promise<{ field: string; orderSql: string; maxSql: string; filterSql: (paramIndex: number) => string } | null> {
    if (!tableName) return null;
    const repository = this.datasetFieldRepository as any;
    if (!repository || typeof repository.find !== "function") return null;
    let fields: DatasetFieldEntity[] = [];
    const fieldSelect = {
      physicalFieldName: true,
      businessFieldName: true,
      businessFieldCode: true,
      fieldType: true,
      sourceTableName: true,
      sortNo: true,
    } as any;
    const fieldOrder = { sortNo: "ASC", createdAt: "ASC" } as any;
    try {
      fields = await repository.find({
        where: { datasetId, sourceTableName: tableName },
        select: fieldSelect,
        order: fieldOrder,
      });
      if (fields.length === 0) {
        const datasetFields = await repository.find({
          where: { datasetId },
          select: fieldSelect,
          order: fieldOrder,
        });
        fields = datasetFields.filter((field: DatasetFieldEntity) => {
          return !field.sourceTableName || field.sourceTableName === tableName;
        });
      }
    } catch {
      return null;
    }
    const candidates = fields.filter((field) => !!field.physicalFieldName);
    const typed = candidates.find((field) => {
      const type = String(field.fieldType || "").toUpperCase();
      return ["DATE", "DATETIME", "TIMESTAMP", "TIME"].some((token) => type.includes(token));
    });
    const named = candidates.find((field) => {
      const names = [
        field.physicalFieldName,
        field.businessFieldCode,
        field.businessFieldName,
      ].filter(Boolean).join(" ").toLowerCase();
      return /日期|date|time|month|月份|统计日期/.test(names);
    });
    const target = typed || named;
    if (!target?.physicalFieldName) return null;
    const field = target.physicalFieldName;
    return {
      field,
      orderSql: '"t0".' + this.quoteIdent(field) + "::date DESC NULLS LAST",
      maxSql: 'MAX("t0".' + this.quoteIdent(field) + "::date) AS latest_date",
      filterSql: (paramIndex: number) => '"t0".' + this.quoteIdent(field) + "::date = $" + paramIndex + "::date",
    };
  }

  private normalizePositiveInt(value: unknown, fallback: number): number {
    const parsed = Number(value);
    if (!Number.isFinite(parsed) || parsed < 1) return fallback;
    return Math.floor(parsed);
  }

  private normalizePreviewPageSize(value: unknown): number {
    const parsed = this.normalizePositiveInt(value, 50);
    return Math.min(Math.max(parsed, 20), 500);
  }

  private async getLatestPreviewDate(
    client: Client,
    fromSql: string,
    whereParts: string[],
    params: unknown[],
    previewDateOrder: { maxSql: string },
  ): Promise<string | null> {
    let sql = "SELECT " + previewDateOrder.maxSql + " FROM " + fromSql;
    if (whereParts.length > 0) sql += " WHERE " + whereParts.join(" AND ");
    const result = await client.query(sql, params);
    const value = result.rows?.[0]?.latest_date;
    return this.normalizePreviewDateValue(value);
  }

  private normalizePreviewDateValue(value: unknown): string | null {
    if (value === undefined || value === null || value === "") return null;
    if (value instanceof Date) {
      if (Number.isNaN(value.getTime())) return null;
      const year = value.getFullYear();
      const month = String(value.getMonth() + 1).padStart(2, "0");
      const day = String(value.getDate()).padStart(2, "0");
      return year + "-" + month + "-" + day;
    }
    const text = String(value).trim();
    const dateOnly = text.match(/^(\d{4}-\d{2}-\d{2})/);
    return dateOnly ? dateOnly[1] : text;
  }

  private formatAnalysisRowsForOutput(rows: any[]): any[] {
    if (!Array.isArray(rows) || rows.length === 0) return rows;
    return rows.map((row) => {
      const formatted: Record<string, unknown> = {};
      for (const [key, value] of Object.entries(row || {})) {
        formatted[key] = this.formatAnalysisCellForOutput(value);
      }
      return formatted;
    });
  }

  private formatAnalysisCellForOutput(value: unknown): unknown {
    if (value === undefined || value === null || value === "") return value;
    if (value instanceof Date) return this.formatAnalysisDateValue(value);
    if (typeof value === "string") {
      const text = value.trim();
      if (/^\d{4}-\d{2}-\d{2}T/.test(text)) {
        const parsed = new Date(text);
        if (!Number.isNaN(parsed.getTime())) return this.formatAnalysisDateValue(parsed);
      }
    }
    return value;
  }

  private formatAnalysisDateValue(date: Date): string | null {
    if (Number.isNaN(date.getTime())) return null;
    const year = String(date.getFullYear());
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    const hour = String(date.getHours()).padStart(2, "0");
    const minute = String(date.getMinutes()).padStart(2, "0");
    const second = String(date.getSeconds()).padStart(2, "0");
    const dateText = year + "-" + month + "-" + day;
    if (hour === "00" && minute === "00" && second === "00") return dateText;
    return dateText + " " + hour + ":" + minute + ":" + second;
  }

  private async getAvailableFieldIndex(datasetId: string): Promise<{
    availableFields: string[];
    fieldMap: Record<string, string>;
  }> {
    const fields = await this.datasetFieldRepository.find({
      where: { datasetId },
      select: { physicalFieldName: true, businessFieldCode: true, businessFieldName: true } as any,
    });
    const fieldCodes = new Set<string>();
    const fieldMap: Record<string, string> = {};
    for (const field of fields) {
      const physicalField = field.physicalFieldName;
      if (!physicalField) continue;
      fieldCodes.add(physicalField);
      fieldMap[physicalField] = physicalField;
      if (field.businessFieldCode) {
        fieldCodes.add(field.businessFieldCode);
        fieldMap[field.businessFieldCode] = physicalField;
      }
      if (field.businessFieldName) {
        fieldCodes.add(field.businessFieldName);
        fieldMap[field.businessFieldName] = physicalField;
      }
    }
    return { availableFields: [...fieldCodes], fieldMap };
  }

  private async createAnalysisFieldPermissionGuard(
    flowConfig: any,
    primaryDatasetId: string,
    payload: any,
  ): Promise<AnalysisFieldPermissionGuard | undefined> {
    const userId = payload?.simulateUserId || payload?.userId || payload?.currentUserId;
    if (!userId || !this.permissionService) return undefined;

    const datasetIds = new Set<string>([String(primaryDatasetId || '').trim()].filter(Boolean));
    this.collectFlowDatasetIds(flowConfig, datasetIds);
    const ids = [...datasetIds].filter(Boolean);
    if (!ids.length) return undefined;

    const repository = this.datasetFieldRepository as any;
    const allFields: DatasetFieldEntity[] = repository && typeof repository.find === 'function'
      ? await repository.find({
          where: ids.length === 1 ? { datasetId: ids[0] } : { datasetId: In(ids) },
        })
      : [];
    const policies = new Map<string, FieldPermissionPolicy>();
    await Promise.all(ids.map(async (datasetId) => {
      const resolved = await this.permissionService!.resolveFieldPermissions({ datasetId, userId });
      const fields = allFields.filter((field) => String(field.datasetId) === datasetId);
      policies.set(datasetId, buildFieldPermissionPolicy(resolved.hiddenFields || [], fields));
    }));

    return {
      assertField: (datasetId, field, usage) => {
        const policy = policies.get(String(datasetId));
        if (!policy) return;
        assertFieldReferencesAllowed(policy, [{ field: String(field ?? ''), usage }]);
      },
      projectionFields: (datasetId, tableName) => {
        const policy = policies.get(String(datasetId));
        if (!policy || policy.hiddenIdentifiers.size === 0) return null;
        return readablePhysicalFields(policy, tableName);
      },
      isHidden: (datasetId, field) => {
        const policy = policies.get(String(datasetId));
        return policy ? isFieldHidden(policy, field) : false;
      },
    };
  }

  private analysisReadProjection(
    guard: AnalysisFieldPermissionGuard | undefined,
    datasetId: string,
    tableName: string | null | undefined,
    tableAlias: string,
  ): string {
    const fields = guard?.projectionFields(datasetId, tableName);
    if (fields === null || fields === undefined) return `"${tableAlias}".*`;
    if (!fields.length) {
      throw new ForbiddenException('字段权限拒绝：当前用户没有可读取字段');
    }
    return fields
      .map((field) => `"${tableAlias}".${this.quoteIdent(field)}`)
      .join(', ');
  }

  private assertAnalysisRuntimeFieldPermissions(flowContext: any, payload: any): void {
    const assertField = (field: unknown, usage: FieldPermissionUsage) => {
      const normalized = String(field ?? '').trim();
      if (!normalized) return;
      flowContext.fieldExpr(normalized, { usage });
    };

    (Array.isArray(payload?.fields) ? payload.fields : [])
      .forEach((field: unknown) => assertField(field, 'select'));
    (Array.isArray(payload?.dimensions) ? payload.dimensions : [])
      .forEach((dimension: any) => assertField(
        typeof dimension === 'string' ? dimension : dimension?.field,
        'select',
      ));
    (Array.isArray(payload?.measures) ? payload.measures : []).forEach((measure: any) => {
      if (this.isRatioMeasure(measure)) {
        assertField(measure?.numeratorField, 'aggregate');
        assertField(measure?.denominatorField, 'aggregate');
        return;
      }
      assertField(measure?.field, 'aggregate');
    });
    (Array.isArray(payload?.filters) ? payload.filters : [])
      .forEach((filter: any) => assertField(filter?.field, 'filter'));
    (Array.isArray(payload?.orderBy) ? payload.orderBy : [])
      .forEach((order: any) => assertField(order?.field, 'sort'));
    (Array.isArray(payload?.cacheFields) ? payload.cacheFields : [])
      .forEach((field: unknown) => assertField(field, 'select'));
  }

  private async getAvailableFieldIndexForTable(datasetId: string, tableName?: string): Promise<{
    availableFields: string[];
    fieldMap: Record<string, string>;
  }> {
    if (!tableName) return this.getAvailableFieldIndex(datasetId);

    const tableFields = await this.datasetFieldRepository.find({
      where: { datasetId, sourceTableName: tableName },
      select: { physicalFieldName: true, businessFieldCode: true, businessFieldName: true } as any,
    });
    if (!tableFields.length) return this.getAvailableFieldIndex(datasetId);
    const fieldCodes = new Set<string>();
    const fieldMap: Record<string, string> = {};
    for (const field of tableFields) {
      const physicalField = field.physicalFieldName;
      if (!physicalField) continue;
      fieldCodes.add(physicalField);
      fieldMap[physicalField] = physicalField;
      if (field.businessFieldCode) {
        fieldCodes.add(field.businessFieldCode);
        fieldMap[field.businessFieldCode] = physicalField;
      }
      if (field.businessFieldName) {
        fieldCodes.add(field.businessFieldName);
        fieldMap[field.businessFieldName] = physicalField;
      }
    }
    return { availableFields: [...fieldCodes], fieldMap };
  }

  private async applyRowPermissionWhere(
    entity: AnalysisTableEntity,
    payload: any,
    whereParts: string[],
    params: unknown[],
    permissionTargets: Array<{
      datasetId: string;
      tableAlias: string;
      tableName?: string;
      joinIndex?: number;
      pgTableName?: string;
    }> = [],
    fromParts?: string[],
  ) {
    if (canSkipRowPermission(payload)) {
      return { denied: false, matchedRules: [] };
    }
    const userId = payload?.simulateUserId || payload?.userId || payload?.currentUserId;
    if (!userId) {
      if (!isAiHtmlAccessContext(payload?.accessContext)) return undefined;
      whereParts.push('1 = 0');
      return { denied: true, matchedRules: [] };
    }
    if (!this.permissionResolverService) {
      throw new Error("行权限解析服务未初始化，已拒绝返回未授权数据");
    }

    const matchedRules: Array<{ ruleId: string; ruleName: string; reason: string }> = [];
    let denied = false;
    const targets: Array<{
      datasetId: string;
      tableAlias: string;
      tableName?: string;
      joinIndex?: number;
      pgTableName?: string;
    }> = [
      { datasetId: entity.datasetId, tableAlias: "t0", tableName: payload?.tableName || payload?.selectedTable },
      ...permissionTargets,
    ];

    for (const target of targets) {
      const fieldIndex = await this.getAvailableFieldIndexForTable(target.datasetId, target.tableName);
      const resolved = await this.permissionResolverService.resolveRowPermission({
        userId,
        datasetId: target.datasetId,
        analysisTableId: entity.id,
        dashboardId: payload?.dashboardId,
        chartId: payload?.chartId || payload?.componentId,
        tableAlias: target.tableAlias,
        availableFields: fieldIndex.availableFields,
        fieldMap: fieldIndex.fieldMap,
        startParamIndex: params.length + 1,
        accessContext: payload?.accessContext,
      });

      if (resolved.whereSql) {
        const injectedIntoNestedSource = fromParts
          ? this.wrapNestedSourceWithPermission(
              fromParts,
              target.tableAlias,
              resolved.whereSql,
            )
          : false;
        if (injectedIntoNestedSource) {
          // The source alias was captured inside a derived flow node, so the
          // permission predicate must stay inside that source's SQL scope.
        } else if (target.joinIndex !== undefined && fromParts?.[target.joinIndex + 1]) {
          if (target.pgTableName) {
            fromParts[target.joinIndex + 1] = this.wrapJoinWithPermissionSubquery(
              fromParts[target.joinIndex + 1],
              target.pgTableName,
              target.tableAlias,
              resolved.whereSql,
            );
          } else {
            fromParts[target.joinIndex + 1] += " AND " + resolved.whereSql;
          }
        } else {
          whereParts.push(resolved.whereSql);
        }
      }
      params.push(...resolved.params);
      matchedRules.push(...resolved.matchedRules);
      denied = denied || resolved.denied;
    }

    return {
      denied,
      matchedRules,
    };
  }

  private wrapNestedSourceWithPermission(
    fromParts: string[],
    tableAlias: string,
    permissionSql: string,
  ): boolean {
    const quotedAlias = this.quoteIdent(tableAlias);
    const escapedAlias = quotedAlias.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const sourcePattern = new RegExp('"([^"]+)"\\s+AS\\s+' + escapedAlias);
    for (let index = 0; index < fromParts.length; index += 1) {
      const part = fromParts[index];
      const match = sourcePattern.exec(part);
      if (!match) continue;
      const directSource = match[0];
      if (part.trim() === directSource) return false;
      const wrapped = this.wrapJoinWithPermissionSubquery(
        part,
        match[1],
        tableAlias,
        permissionSql,
      );
      if (wrapped === part) continue;
      fromParts[index] = wrapped;
      return true;
    }
    return false;
  }

  private async applyFieldPermissionsToRows(
    datasetId: string,
    payload: any,
    rows: any[],
  ): Promise<{
    rows: any[];
    summary?: { hiddenFields: string[]; maskRules: Array<{ fieldCode: string; maskPattern?: string | null }> };
  }> {
    const userId = payload?.simulateUserId || payload?.userId || payload?.currentUserId;
    if (!userId || !this.permissionService || rows.length === 0) {
      return { rows };
    }

    const resolved = await this.permissionService.resolveFieldPermissions({
      datasetId,
      userId,
    });
    const fields = await this.datasetFieldRepository.find({ where: { datasetId } });
    const policy = buildFieldPermissionPolicy(resolved.hiddenFields || [], fields);
    const maskRules = resolved.maskRules || [];
    if (policy.hiddenIdentifiers.size === 0 && maskRules.length === 0) {
      return {
        rows,
        summary: { hiddenFields: [], maskRules: [] },
      };
    }

    const maskRuleMap = new Map<string, { fieldCode: string; maskPattern?: string | null }>();
    for (const rule of maskRules) {
      const ruleIdentifier = normalizeFieldIdentifier(rule.fieldCode);
      const identifiers = new Set<string>([rule.fieldCode]);
      for (const field of fields) {
        const descriptorIdentifiers = fieldDescriptorIdentifiers(field);
        if (!descriptorIdentifiers.some((identifier) => normalizeFieldIdentifier(identifier) === ruleIdentifier)) {
          continue;
        }
        descriptorIdentifiers.forEach((identifier) => identifiers.add(identifier));
      }
      identifiers.forEach((identifier) => maskRuleMap.set(normalizeFieldIdentifier(identifier), rule));
    }

    const nextRows = rows.map((row) => {
      const next: Record<string, unknown> = {};
      for (const [key, value] of Object.entries(row)) {
        if (isFieldHidden(policy, key)) continue;
        const maskRule = maskRuleMap.get(normalizeFieldIdentifier(key));
        next[key] = maskRule ? this.maskFieldValue(value, maskRule.maskPattern) : value;
      }
      return next;
    });

    return {
      rows: nextRows,
      summary: {
        hiddenFields: policy.hiddenFields,
        maskRules,
      },
    };
  }

  private maskFieldValue(value: unknown, pattern?: string | null) {
    if (value === undefined || value === null) return value;
    const text = String(value);
    if (!text) return text;
    const normalized = String(pattern || '').toLowerCase();
    const keepMatch = normalized.match(/keep(\d+)_(\d+)/);
    if (keepMatch) {
      return this.maskWithKeep(text, Number(keepMatch[1]), Number(keepMatch[2]));
    }
    if (/^\d{11}$/.test(text)) return this.maskWithKeep(text, 3, 4);
    if (text.length <= 2) return '*'.repeat(text.length);
    return this.maskWithKeep(text, 1, 1);
  }

  private maskWithKeep(text: string, keepStart: number, keepEnd: number) {
    if (text.length <= keepStart + keepEnd) return '*'.repeat(text.length);
    const middleLength = text.length - keepStart - keepEnd;
    return text.slice(0, keepStart) + '*'.repeat(middleLength) + text.slice(text.length - keepEnd);
  }

  /**
   * Build PG table name: ds_<datasetId>__<sanitizedTableName>
   * Consistent with ingestion.service.ts naming convention
   */
  private getPgTableName(datasetId: string, tableName: string): string {
    const safe = tableName
      .replace(/[^a-zA-Z0-9_\u4e00-\u9fff]/g, "_")
      .replace(/_+/g, "_")
      .replace(/^_|_$/g, "")
      .toLowerCase() || "default";
    return "ds_" + datasetId + "__" + safe;
  }

  private quoteIdent(value: string): string {
    return '"' + String(value).replace(/"/g, '""') + '"';
  }

  private wrapJoinWithPermissionSubquery(
    joinSql: string,
    pgTableName: string,
    tableAlias: string,
    permissionSql: string,
  ) {
    const quoteIdent = (value: string) => '"' + String(value).replace(/"/g, '""') + '"';
    const source = quoteIdent(pgTableName) + ' AS ' + quoteIdent(tableAlias);
    const subAlias = tableAlias + '_perm';
    const rewrittenPermissionSql = permissionSql.replace(
      new RegExp(quoteIdent(tableAlias).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\.', 'g'),
      quoteIdent(subAlias) + '.',
    );
    const replacement =
      '(SELECT * FROM ' +
      quoteIdent(pgTableName) +
      ' AS ' +
      quoteIdent(subAlias) +
      ' WHERE ' +
      rewrittenPermissionSql +
      ') AS ' +
      quoteIdent(tableAlias);
    return joinSql.replace(source, replacement);
  }

  private normalizeMeasureAggregation(value: unknown, fallback = "SUM") {
    const agg = String(value || fallback).trim().toUpperCase();
    return ["SUM", "COUNT", "AVG", "MAX", "MIN"].includes(agg) ? agg : fallback;
  }

  private measureAlias(measure: any) {
    return String(measure?.alias || measure?.id || measure?.name || measure?.outputName || measure?.field || "value");
  }

  private isRatioMeasure(measure: any) {
    const kind = String(measure?.metricKind || "").toLowerCase();
    const aggregation = String(measure?.aggregation || "").toUpperCase();
    return (kind === "ratio" || aggregation === "RATIO")
      && !!measure?.numeratorField
      && !!measure?.denominatorField;
  }

  private isIncompleteRatioMeasure(measure: any) {
    const kind = String(measure?.metricKind || "").toLowerCase();
    const aggregation = String(measure?.aggregation || "").toUpperCase();
    return (kind === "ratio" || aggregation === "RATIO") && !this.isRatioMeasure(measure);
  }

  private ratioMultiplier(measure: any) {
    const explicit = Number(measure?.ratioMultiplier);
    if (Number.isFinite(explicit)) return explicit;
    const unit = String(measure?.unit || measure?.unitSuffix || "");
    return unit.includes("%") ? 100 : 1;
  }

  private sqlNumberLiteral(value: number) {
    return Number.isFinite(value) ? String(value) : "1";
  }

  private buildMeasureValueSQL(measure: any, fieldExpr: (field: string) => string) {
    if (this.isRatioMeasure(measure)) {
      const numeratorAgg = this.normalizeMeasureAggregation(measure.numeratorAggregation, "SUM");
      const denominatorAgg = this.normalizeMeasureAggregation(measure.denominatorAggregation, "SUM");
      const numeratorExpr = numeratorAgg + "(" + fieldExpr(String(measure.numeratorField)) + ")";
      const denominatorExpr = denominatorAgg + "(" + fieldExpr(String(measure.denominatorField)) + ")";
      const baseExpr = "(" + numeratorExpr + ") / NULLIF((" + denominatorExpr + "), 0)";
      const multiplier = this.ratioMultiplier(measure);
      return multiplier === 1 ? baseExpr : baseExpr + " * " + this.sqlNumberLiteral(multiplier);
    }
    if (this.isIncompleteRatioMeasure(measure)) {
      return "NULL";
    }
    const agg = this.normalizeMeasureAggregation(measure?.aggregation, "SUM");
    return agg + "(" + fieldExpr(String(measure.field)) + ")";
  }

  private buildMeasureSelectSQL(measure: any, fieldExpr: (field: string) => string) {
    return this.buildMeasureValueSQL(measure, fieldExpr) + " AS " + this.quoteIdent(this.measureAlias(measure));
  }

  // ========================
  // Flow SQL builder (expanded)
  // ========================

  private buildAnalysisFlowSQL(
    flowConfig: any,
    pgTable: string,
    payload: any,
    fieldPermissionGuard?: AnalysisFieldPermissionGuard,
  ) {
    const parsed = this.parseFlowConfig(flowConfig);
    if (this.isFlowV2(parsed)) {
      return this.buildDataFlowSQL(parsed, payload, fieldPermissionGuard);
    }
    return this.buildFlowSQL(this.normalizeFlowConfig(parsed), pgTable, payload, fieldPermissionGuard);
  }

  private buildDataFlowSQL(
    flow: AnalysisFlowV2,
    payload: any,
    fieldPermissionGuard?: AnalysisFieldPermissionGuard,
  ) {
    type FieldMeta = { expr: string; rawExpr?: string; type?: string; granularity?: string; aggregateKeyExprs?: string[] };
    type DataFlowState = {
      alias: string;
      datasetId: string;
      tableName?: string;
      fromParts: string[];
      whereParts: string[];
      params: unknown[];
      wildcardAlias?: string;
      extraSelects: Array<{ name: string; expr: string }>;
      fieldExprs: Record<string, FieldMeta>;
      computedFields: Record<string, string>;
      visibleFields: string[] | null;
      permissionProjectionFields: string[] | null;
      permissionTargets: FlowPermissionTarget[];
    };

    const quoteIdent = (field: string) => this.quoteIdent(field);
    const normalizeFieldType = (type: unknown) => String(type || '').trim().toLowerCase();
    const isNumericFieldType = (type: unknown) => {
      const normalized = normalizeFieldType(type);
      return [
        'number',
        'numeric',
        'decimal',
        'integer',
        'int',
        'bigint',
        'float',
        'double',
        'real',
        'money',
      ].some((keyword) => normalized === keyword || normalized.includes(keyword));
    };
    const isTextFieldType = (type: unknown) => {
      const normalized = normalizeFieldType(type);
      return ['string', 'text', 'varchar', 'char', 'nvarchar'].some((keyword) =>
        normalized === keyword || normalized.includes(keyword),
      );
    };
    const withMergedDefaultValue = (expr: string, type: unknown, matchExpr?: string) => {
      const fallback = isNumericFieldType(type)
        ? '0'
        : isTextFieldType(type)
          ? "'-'"
          : '';
      if (!fallback) return expr;
      if (!matchExpr) return 'COALESCE(' + expr + ', ' + fallback + ')';
      return 'CASE WHEN ' + matchExpr + ' IS NULL THEN ' + fallback + ' ELSE ' + expr + ' END';
    };
    const joinMatchExpr = (alias: string, rightField: unknown) => {
      const field = String(rightField || '').trim();
      if (!field) return undefined;
      return '"' + alias + '".' + quoteIdent(field);
    };
    const collapsedJoinMatchExpr = (alias: string, keyAliases: string[]) => {
      const keyAlias = keyAliases.find((item) => !!item);
      if (!keyAlias) return undefined;
      return '"' + alias + '".' + quoteIdent(keyAlias);
    };
    const fieldTypeFromState = (state: DataFlowState | undefined, field: unknown) => {
      const fieldName = String(field || '').trim();
      if (!state || !fieldName) return undefined;
      return state.fieldExprs[fieldName]?.type;
    };
    const defaultValueExpr = (type: unknown) => {
      if (isNumericFieldType(type)) return '0';
      if (isTextFieldType(type)) return "'-'";
      return 'NULL';
    };
    const isDateFieldType = (type: unknown) => {
      const normalized = normalizeFieldType(type);
      return ['date', 'datetime', 'timestamp', 'time'].some((keyword) =>
        normalized === keyword || normalized.includes(keyword),
      );
    };
    const isBooleanFieldType = (type: unknown) => {
      const normalized = normalizeFieldType(type);
      return ['boolean', 'bool'].some((keyword) => normalized === keyword || normalized.includes(keyword));
    };
    const normalizeAggregateMethod = (method: unknown) => {
      const normalized = String(method || '').trim().toUpperCase();
      return ['SUM', 'AVG', 'MIN', 'MAX', 'COUNT'].includes(normalized) ? normalized : '';
    };
    const castUnionValueExpr = (expr: string, type: unknown) => {
      const trimmed = expr.trim();
      const wrap = (sqlType: string) => (trimmed.startsWith("'") || trimmed === 'NULL')
        ? trimmed + '::' + sqlType
        : '(' + expr + ')::' + sqlType;
      if (isNumericFieldType(type)) return wrap('numeric');
      if (isTextFieldType(type)) return wrap('text');
      if (isDateFieldType(type)) return wrap('date');
      if (isBooleanFieldType(type)) return wrap('boolean');
      return expr;
    };
    const safeAlias = (value: string | undefined, fallback: string) => {
      const normalized = String(value || fallback)
        .replace(/[^a-zA-Z0-9_]/g, '_')
        .replace(/_+/g, '_')
        .replace(/^_|_$/g, '');
      if (!normalized) return fallback;
      return /^[a-zA-Z_]/.test(normalized) ? normalized : 'n_' + normalized;
    };
    const fieldExpr = (
      state: DataFlowState,
      field: string,
      options: { rawMerged?: boolean; usage?: FieldPermissionUsage } = {},
    ) => {
      if (state.computedFields[field]) return '(' + state.computedFields[field] + ')';
      const meta = state.fieldExprs[field];
      if (meta) return options.rawMerged && meta.rawExpr ? meta.rawExpr : meta.expr;
      fieldPermissionGuard?.assertField(state.datasetId, field, options.usage || 'select');
      return '"' + state.alias + '".' + quoteIdent(field);
    };
    const cloneState = (state: DataFlowState): DataFlowState => ({
      ...state,
      fromParts: [...state.fromParts],
      whereParts: [...state.whereParts],
      params: [...state.params],
      extraSelects: [...state.extraSelects],
      fieldExprs: { ...state.fieldExprs },
      computedFields: { ...state.computedFields },
      visibleFields: state.visibleFields ? [...state.visibleFields] : null,
      permissionProjectionFields: state.permissionProjectionFields
        ? [...state.permissionProjectionFields]
        : state.permissionProjectionFields,
      permissionTargets: [...state.permissionTargets],
    });
    const stateSelectParts = (state: DataFlowState) => {
      const parts: string[] = [];
      if (state.visibleFields && state.visibleFields.length > 0) {
        for (const field of state.visibleFields) {
          parts.push(fieldExpr(state, field) + ' AS ' + quoteIdent(field));
        }
        return parts;
      }
      if (state.wildcardAlias) {
        if (state.permissionProjectionFields !== null) {
          if (!state.permissionProjectionFields.length) {
            throw new ForbiddenException('字段权限拒绝：当前用户没有可读取字段');
          }
          for (const field of state.permissionProjectionFields) {
            parts.push(fieldExpr(state, field) + ' AS ' + quoteIdent(field));
          }
        } else {
          parts.push('"' + state.wildcardAlias + '".*');
        }
      }
      for (const selected of state.extraSelects) {
        parts.push(selected.expr + ' AS ' + quoteIdent(selected.name));
      }
      if (parts.length === 0) parts.push('"' + state.alias + '".*');
      return parts;
    };
    const buildStateSql = (state: DataFlowState, selectParts: string[], groupByParts: string[] = []) => {
      let sql = 'SELECT ' + selectParts.join(', ') + ' FROM ' + state.fromParts.join(' ');
      if (state.whereParts.length > 0) sql += ' WHERE ' + state.whereParts.join(' AND ');
      if (groupByParts.length > 0) sql += ' GROUP BY ' + groupByParts.join(', ');
      return sql;
    };
    const offsetSqlParams = (sql: string, offset: number) =>
      offset > 0 ? sql.replace(/\$(\d+)/g, (_, index) => '$' + (Number(index) + offset)) : sql;
    const buildStateSqlForFields = (state: DataFlowState, fields: string[], paramOffset = 0) => {
      const uniqueFields = [...new Set(fields.map((field) => String(field || '').trim()).filter(Boolean))];
      const selectParts = uniqueFields.length > 0
        ? uniqueFields.map((field) => fieldExpr(state, field) + ' AS ' + quoteIdent(field))
        : stateSelectParts(state);
      return offsetSqlParams(buildStateSql(state, selectParts), paramOffset);
    };
    const toFilterArrayValue = (value: any) => {
      if (Array.isArray(value)) return value;
      return String(value)
        .split(',')
        .map((item) => item.trim())
        .filter((item) => item !== '');
    };
    const hasJoinInState = (state: DataFlowState) =>
      state.fromParts.some((part) => /\bJOIN\b/i.test(part));
    const isLikelyMonthlySnapshotState = (state: DataFlowState) => {
      if (hasJoinInState(state)) return false;
      const searchable = [state.tableName, ...state.fromParts].join(' ').toLowerCase();
      return ['target', '目标', '预算', 'budget', '计划', 'goal'].some((keyword) =>
        searchable.includes(keyword),
      );
    };
    const pushMonthlyDashboardRangeFilters = (
      state: DataFlowState,
      groupFields: Array<{ field: string; alias: string; granularity: string }>,
    ) => {
      if (!Array.isArray(payload.filters) || payload.filters.length === 0) return;
      if (isLikelyMonthlySnapshotState(state)) return;
      for (const groupField of groupFields) {
        const granularity = this.normalizeDateFilterGranularity(groupField.granularity);
        if (granularity !== 'month') continue;
        const candidateFields = new Set([groupField.field, groupField.alias].filter(Boolean));
        for (const filter of payload.filters) {
          const filterField = String(filter?.field || '').trim();
          if (!candidateFields.has(filterField)) continue;
          if (String(filter.operator || 'eq') !== 'between') continue;
          const range = toFilterArrayValue(filter.value);
          if (range.length < 2) continue;
          const idx = state.params.length + 1;
          state.whereParts.push(fieldExpr(state, groupField.field) + ' BETWEEN $' + idx + ' AND $' + (idx + 1));
          state.params.push(range[0], range[1]);
        }
      }
    };
    const states = new Map<string, DataFlowState>();
    const resolveState = (id?: string) => (id ? states.get(id) : undefined);
    const rememberState = (node: AnalysisFlowNode, state: DataFlowState) => {
      states.set(node.nodeId, state);
      if (node.outputNodeId) states.set(node.outputNodeId, state);
    };
    let tableAliasIndex = 0;
    let resultAliasIndex = 1;
    let lastState: DataFlowState | undefined;

    for (const node of flow.nodes || []) {
      if (!node || typeof node !== 'object') continue;
      const cfg = node.config || {};

      if (node.nodeType === 'source') {
        const tableName = String(cfg.tableName || '').trim();
        if (!tableName) continue;
        const datasetId = String(cfg.datasetId || payload.datasetId);
        const alias = tableAliasIndex === 0 ? 't0' : 's' + tableAliasIndex;
        tableAliasIndex += 1;
        const pgTableName = this.getPgTableName(datasetId, tableName);
        const state: DataFlowState = {
          alias,
          datasetId,
          tableName,
          fromParts: ['"' + pgTableName + '" AS "' + alias + '"'],
          whereParts: [],
          params: [],
          wildcardAlias: alias,
          extraSelects: [],
          fieldExprs: {},
          computedFields: {},
          visibleFields: null,
          permissionProjectionFields: fieldPermissionGuard?.projectionFields(datasetId, tableName) ?? null,
          permissionTargets: [],
        };
        const sourceDateFilter = payload.__sourceDateFilter;
        const sourceDateDatasetId = String(sourceDateFilter?.datasetId || '').trim();
        const sourceDateTableName = String(sourceDateFilter?.tableName || '').trim();
        const shouldApplySourceDateFilter =
          sourceDateFilter?.field &&
          sourceDateFilter.value !== undefined &&
          sourceDateFilter.value !== null &&
          (!sourceDateDatasetId || sourceDateDatasetId === datasetId) &&
          (!sourceDateTableName || sourceDateTableName === tableName);
        if (shouldApplySourceDateFilter) {
          fieldPermissionGuard?.assertField(datasetId, sourceDateFilter.field, 'filter');
          state.params.push(sourceDateFilter.value);
          const granularity = String(sourceDateFilter.granularity || 'day').toLowerCase();
          const sourceDateExpr = this.applyDateGranularity(
            '"' + alias + '".' + quoteIdent(String(sourceDateFilter.field)),
            granularity === 'none' ? 'day' : granularity,
          );
          const paramDateExpr = this.applyDateGranularity(
            '$' + state.params.length,
            granularity === 'none' ? 'day' : granularity,
          );
          state.whereParts.push(sourceDateExpr + ' = ' + paramDateExpr);
        }
        rememberState(node, state);
        lastState = state;
        continue;
      }

      const inputNodeId = String(cfg.leftInputNodeId || node.inputNodeId || '').trim();
      const inputState = resolveState(inputNodeId) || lastState;
      if (!inputState) continue;
      let nextState = cloneState(inputState);

      if (node.nodeType === 'computedField' && cfg.fieldName && cfg.expression) {
        const fieldName = String(cfg.fieldName);
        const expr = this.toSafeAnalysisExpression(
          String(cfg.expression),
          nextState.alias,
          (field) => fieldExpr(nextState, field, { usage: 'derived' }),
        );
        nextState.computedFields[fieldName] = expr;
        nextState.fieldExprs[fieldName] = { expr: '(' + expr + ')', rawExpr: '(' + expr + ')', type: 'number' };
        nextState.extraSelects = nextState.extraSelects.filter((item) => item.name !== fieldName);
        nextState.extraSelects.push({ name: fieldName, expr: '(' + expr + ')' });
        if (inputNodeId) {
          states.set(inputNodeId, nextState);
        }
      } else if (node.nodeType === 'filter') {
        const conditions = Array.isArray(cfg.conditions)
          ? cfg.conditions
          : cfg.field
            ? [{ field: cfg.field, operator: cfg.operator || 'eq', value: cfg.value }]
            : [];
        const filterParts = this.buildFilterSQL(
          conditions,
          nextState.params.length,
          nextState.computedFields,
          (field) => fieldExpr(nextState, field, { usage: 'filter' }),
          (field) => nextState.fieldExprs[field],
        );
        if (filterParts.sql) {
          nextState.whereParts.push(filterParts.sql);
          nextState.params.push(...filterParts.values);
        }
      } else if (node.nodeType === 'fieldSetting') {
        const visibleFields = Array.isArray(cfg.visibleFields)
          ? cfg.visibleFields.filter((field: string) => !!field)
          : nextState.visibleFields;
        visibleFields?.forEach((field: string) => fieldExpr(nextState, field, { usage: 'select' }));
        nextState.visibleFields = visibleFields;
      } else if (node.nodeType === 'groupBy') {
        const groupFields = Array.isArray(cfg.groupFields)
          ? cfg.groupFields.map((item: any) => this.normalizeGroupFieldConfig(item)).filter((item) => item.field)
          : [];
        const aggregations = Array.isArray(cfg.aggregations) ? cfg.aggregations : [];
        let groupInputState = nextState;
        if (cfg.deduplicateRows === true || cfg.distinctBeforeAggregate === true) {
          const distinctFields = [
            ...groupFields.map((field: any) => field.field),
            ...aggregations.map((aggregation: any) => aggregation?.field),
          ]
            .map((field) => String(field || '').trim())
            .filter(Boolean);
          const uniqueDistinctFields = [...new Set(distinctFields)];
          if (uniqueDistinctFields.length > 0) {
            const dedupeAlias = safeAlias((node.outputNodeId || node.nodeId) + '_dedupe', 'r' + resultAliasIndex + '_dedupe');
            const distinctSelectParts = uniqueDistinctFields.map((field) =>
              fieldExpr(nextState, field, { usage: 'select' }) + ' AS ' + quoteIdent(field),
            );
            const distinctSql = 'SELECT DISTINCT ' + distinctSelectParts.join(', ') + ' FROM ' + nextState.fromParts.join(' ') +
              (nextState.whereParts.length > 0 ? ' WHERE ' + nextState.whereParts.join(' AND ') : '');
            const dedupeFieldExprs: Record<string, FieldMeta> = {};
            for (const field of uniqueDistinctFields) {
              dedupeFieldExprs[field] = {
                expr: '"' + dedupeAlias + '".' + quoteIdent(field),
                rawExpr: '"' + dedupeAlias + '".' + quoteIdent(field),
                type: nextState.fieldExprs[field]?.type,
                granularity: nextState.fieldExprs[field]?.granularity,
              };
            }
            groupInputState = {
              alias: dedupeAlias,
              datasetId: nextState.datasetId,
              tableName: nextState.tableName,
              fromParts: ['(' + distinctSql + ') AS "' + dedupeAlias + '"'],
              whereParts: [],
              params: [...nextState.params],
              wildcardAlias: dedupeAlias,
              extraSelects: [],
              fieldExprs: dedupeFieldExprs,
              computedFields: {},
              visibleFields: null,
              permissionProjectionFields: null,
              permissionTargets: [],
            };
          }
        }
        pushMonthlyDashboardRangeFilters(groupInputState, groupFields);
        const selectParts: string[] = [];
        const groupByParts: string[] = [];
        const outputFieldExprs: Record<string, FieldMeta> = {};

        for (const groupField of groupFields) {
          const normalizedGranularity = String(groupField.granularity || 'none').toLowerCase();
          const expr = this.applyDateGranularity(
            fieldExpr(groupInputState, groupField.field, { usage: 'select' }),
            normalizedGranularity,
          );
          const alias = groupField.alias || groupField.field;
          selectParts.push(expr + ' AS ' + quoteIdent(alias));
          groupByParts.push(expr);
          outputFieldExprs[alias] = {
            expr: '"' + safeAlias(node.outputNodeId || node.nodeId, 'r' + resultAliasIndex) + '".' + quoteIdent(alias),
            rawExpr: '"' + safeAlias(node.outputNodeId || node.nodeId, 'r' + resultAliasIndex) + '".' + quoteIdent(alias),
            type: normalizedGranularity !== 'none' ? 'date' : groupInputState.fieldExprs[groupField.field]?.type,
            granularity: normalizedGranularity !== 'none' ? normalizedGranularity : groupInputState.fieldExprs[groupField.field]?.granularity,
          };
        }
        for (const aggregation of aggregations) {
          if (!aggregation?.field) continue;
          const method = this.normalizeMeasureAggregation(aggregation.method || aggregation.aggregation, 'SUM');
          const alias = String(aggregation.alias || aggregation.name || aggregation.outputName || aggregation.field);
          selectParts.push(method + '(' + fieldExpr(groupInputState, String(aggregation.field), { usage: 'aggregate' }) + ') AS ' + quoteIdent(alias));
          outputFieldExprs[alias] = {
            expr: '"' + safeAlias(node.outputNodeId || node.nodeId, 'r' + resultAliasIndex) + '".' + quoteIdent(alias),
            rawExpr: '"' + safeAlias(node.outputNodeId || node.nodeId, 'r' + resultAliasIndex) + '".' + quoteIdent(alias),
            type: 'number',
          };
        }
        if (selectParts.length > 0) {
          const resultAlias = safeAlias(node.outputNodeId || node.nodeId, 'r' + resultAliasIndex++);
          const groupSql = buildStateSql(groupInputState, selectParts, groupByParts);
          nextState = {
            alias: resultAlias,
            datasetId: groupInputState.datasetId,
            tableName: groupInputState.tableName,
            fromParts: ['(' + groupSql + ') AS "' + resultAlias + '"'],
            whereParts: [],
            params: [...groupInputState.params],
            wildcardAlias: resultAlias,
            extraSelects: [],
            fieldExprs: outputFieldExprs,
            computedFields: {},
            visibleFields: null,
            permissionProjectionFields: null,
            permissionTargets: [],
          };
        }
      } else if (node.nodeType === 'timeCompare') {
        const dateField = String(cfg.dateField || cfg.timeField || '').trim();
        const measureFields = (Array.isArray(cfg.measureFields)
          ? cfg.measureFields
          : Array.isArray(cfg.measures)
            ? cfg.measures
            : [])
          .map((item: any) => {
            const field = typeof item === 'string' ? item : item?.field;
            if (!field) return null;
            const alias = typeof item === 'string'
              ? String(item)
              : String(item.alias || item.name || item.field);
            return { field: String(field), alias: alias || String(field) };
          })
          .filter(Boolean) as Array<{ field: string; alias: string }>;
        const compareTypes = new Set(
          (Array.isArray(cfg.compareTypes) && cfg.compareTypes.length > 0
            ? cfg.compareTypes
            : ['mom', 'yoy'])
            .map((item: any) => String(item).toLowerCase()),
        );
        if (dateField && measureFields.length > 0) {
          fieldExpr(nextState, dateField, { usage: 'sort' });
          measureFields.forEach((measure) => fieldExpr(nextState, measure.field, { usage: 'aggregate' }));
          const permissionPartitionFields = Array.isArray(cfg.partitionFields)
            ? cfg.partitionFields.map((field: any) => String(field || '').trim()).filter(Boolean)
            : [];
          permissionPartitionFields.forEach((field: string) => fieldExpr(nextState, field, { usage: 'join' }));
          const resultAlias = safeAlias(node.outputNodeId || node.nodeId, 'r' + resultAliasIndex++);
          const baseAlias = resultAlias + '_base';
          const baseSql = buildStateSql(nextState, stateSelectParts(nextState));
          const partitionFields = Array.isArray(cfg.partitionFields)
            ? cfg.partitionFields.map((field: any) => String(field || '').trim()).filter(Boolean)
            : [];
          const normalizedGranularity = String(cfg.granularity || cfg.period || 'month').toLowerCase();
          const previousInterval = normalizedGranularity === 'day'
            ? "INTERVAL '1 day'"
            : normalizedGranularity === 'quarter'
              ? "INTERVAL '3 months'"
              : normalizedGranularity === 'year'
                ? "INTERVAL '1 year'"
                : "INTERVAL '1 month'";
          const previousAliasName = resultAlias + '_previous';
          const previousYearAliasName = resultAlias + '_previous_year';
          const quotedBaseAlias = '"' + baseAlias + '"';
          const quotedPreviousAlias = '"' + previousAliasName + '"';
          const quotedPreviousYearAlias = '"' + previousYearAliasName + '"';
          const dateColumn = quoteIdent(dateField);
          const partitionJoin = (targetAlias: string) => partitionFields
            .map((field: string) => targetAlias + '.' + quoteIdent(field) + ' IS NOT DISTINCT FROM ' + quotedBaseAlias + '.' + quoteIdent(field));
          const previousJoinConditions = [
            ...partitionJoin(quotedPreviousAlias),
            quotedPreviousAlias + '.' + dateColumn + '::date = ' + quotedBaseAlias + '.' + dateColumn + '::date - ' + previousInterval,
          ];
          const previousYearJoinConditions = [
            ...partitionJoin(quotedPreviousYearAlias),
            quotedPreviousYearAlias + '.' + dateColumn + '::date = ' + quotedBaseAlias + '.' + dateColumn + "::date - INTERVAL '1 year'",
          ];
          const selectParts = ['"' + baseAlias + '".*'];
          const outputFieldExprs: Record<string, FieldMeta> = {};
          const rememberOutputField = (field: string) => {
            outputFieldExprs[field] = {
              expr: '"' + resultAlias + '".' + quoteIdent(field),
              rawExpr: '"' + resultAlias + '".' + quoteIdent(field),
              type: 'number',
            };
          };
          for (const measure of measureFields) {
            const currentExpr = '"' + baseAlias + '".' + quoteIdent(measure.field);
            const previousExpr = quotedPreviousAlias + '.' + quoteIdent(measure.field);
            const yoyExpr = quotedPreviousYearAlias + '.' + quoteIdent(measure.field);
            const previousAlias = measure.alias + '_上期';
            const yoyAlias = measure.alias + '_去年同期';
            const momRatioAlias = measure.alias + '_环比';
            const yoyRatioAlias = measure.alias + '_同比';

            if (compareTypes.has('mom') || compareTypes.has('period') || compareTypes.has('previous')) {
              selectParts.push(previousExpr + ' AS ' + quoteIdent(previousAlias));
              selectParts.push(
                'CASE WHEN ' + previousExpr + ' IS NULL OR ' + previousExpr + ' = 0 THEN NULL ELSE ((' +
                  currentExpr +
                  ') - (' +
                  previousExpr +
                  ')) / (' +
                  previousExpr +
                  ') END AS ' +
                  quoteIdent(momRatioAlias),
              );
              rememberOutputField(previousAlias);
              rememberOutputField(momRatioAlias);
            }
            if (compareTypes.has('yoy') || compareTypes.has('year')) {
              selectParts.push(yoyExpr + ' AS ' + quoteIdent(yoyAlias));
              selectParts.push(
                'CASE WHEN ' + yoyExpr + ' IS NULL OR ' + yoyExpr + ' = 0 THEN NULL ELSE ((' +
                  currentExpr +
                  ') - (' +
                  yoyExpr +
                  ')) / (' +
                  yoyExpr +
                  ') END AS ' +
                  quoteIdent(yoyRatioAlias),
              );
              rememberOutputField(yoyAlias);
              rememberOutputField(yoyRatioAlias);
            }
          }
          nextState = {
            alias: resultAlias,
            datasetId: nextState.datasetId,
            tableName: nextState.tableName,
            fromParts: [
              '(SELECT ' + selectParts.join(', ') +
              ' FROM (' + baseSql + ') AS ' + quotedBaseAlias +
              ' LEFT JOIN (' + baseSql + ') AS ' + quotedPreviousAlias + ' ON ' + previousJoinConditions.join(' AND ') +
              ' LEFT JOIN (' + baseSql + ') AS ' + quotedPreviousYearAlias + ' ON ' + previousYearJoinConditions.join(' AND ') +
              ') AS "' + resultAlias + '"',
            ],
            whereParts: [],
            params: [...nextState.params],
            wildcardAlias: resultAlias,
            extraSelects: [],
            fieldExprs: outputFieldExprs,
            computedFields: {},
            visibleFields: null,
            permissionProjectionFields: null,
            permissionTargets: [],
          };
        }
      } else if (node.nodeType === 'dataMerge') {
        const relations = Array.isArray(cfg.relations) ? cfg.relations : [cfg];
        for (const rel of relations) {
          const mergeMode = String(rel?.mergeMode || cfg.mergeMode || 'leftRight');
          if (mergeMode === 'upDown') {
            const selectedFields = Array.isArray(rel.selectedFields)
              ? rel.selectedFields
              : Array.isArray(rel.fields)
                ? rel.fields
                : [];
            if (selectedFields.length === 0) continue;

            const rightAlias = 't' + tableAliasIndex++;
            const rightInputNodeId = String(rel?.rightInputNodeId || '').trim();
            const rightState = rightInputNodeId ? resolveState(rightInputNodeId) : undefined;
            if (rightInputNodeId && !rightState) continue;
            if (!rightState && !rel?.rightTableName) continue;
            const rightDatasetId = String(rel.rightDatasetId || payload.datasetId || nextState.datasetId);
            const rightTable = rightState ? '' : this.getPgTableName(rightDatasetId, rel.rightTableName);
            const resultAlias = safeAlias(node.outputNodeId || node.nodeId, 'r' + resultAliasIndex++);
            const leftSelectParts: string[] = [];
            const rightSelectParts: string[] = [];
            const outputFieldExprs: Record<string, FieldMeta> = {};

            for (const selected of selectedFields) {
              const selectedField = typeof selected === 'string' ? selected : selected?.field;
              const alias = String(
                typeof selected === 'string'
                  ? selected
                  : selected?.alias || selected?.name || selectedField || '',
              ).trim();
              if (!alias) continue;
              const inferredType = fieldTypeFromState(rightState, selectedField);
              const fieldType = typeof selected === 'string'
                ? inferredType
                : inferredType || selected.type || selected.fieldType || selected.dataType;
              const leftField = typeof selected === 'string'
                ? selected
                : selected.leftField !== undefined
                  ? String(selected.leftField || '').trim()
                  : alias;
              const rightField = typeof selected === 'string'
                ? selected
                : selected.rightField !== undefined
                  ? String(selected.rightField || '').trim()
                  : String(selectedField || alias).trim();
              if (!rightState && rightField) {
                fieldPermissionGuard?.assertField(rightDatasetId, rightField, 'select');
              }
              const leftExpr = castUnionValueExpr(
                leftField ? fieldExpr(nextState, leftField, { usage: 'select' }) : defaultValueExpr(fieldType),
                fieldType,
              );
              const rightExpr = castUnionValueExpr(
                rightField ? '"' + rightAlias + '".' + quoteIdent(rightField) : defaultValueExpr(fieldType),
                fieldType,
              );
              leftSelectParts.push(leftExpr + ' AS ' + quoteIdent(alias));
              rightSelectParts.push(rightExpr + ' AS ' + quoteIdent(alias));
              outputFieldExprs[alias] = {
                expr: '"' + resultAlias + '".' + quoteIdent(alias),
                rawExpr: '"' + resultAlias + '".' + quoteIdent(alias),
                type: fieldType,
              };
            }

            if (leftSelectParts.length === 0) continue;
            const leftSql = buildStateSql(nextState, leftSelectParts);
            const rightFromSql = rightState
              ? '(' + buildStateSqlForFields(
                  rightState,
                  selectedFields
                    .map((selected: any) => typeof selected === 'string'
                      ? selected
                      : selected?.rightField || selected?.field || selected?.alias,
                    ),
                  nextState.params.length,
                ) + ') AS "' + rightAlias + '"'
              : '"' + rightTable + '" AS "' + rightAlias + '"';
            const rightSql = 'SELECT ' + rightSelectParts.join(', ') + ' FROM ' + rightFromSql;
            nextState = {
              alias: resultAlias,
              datasetId: nextState.datasetId,
              tableName: nextState.tableName,
              fromParts: ['(' + leftSql + ' UNION ALL ' + rightSql + ') AS "' + resultAlias + '"'],
              whereParts: [],
              params: rightState ? [...nextState.params, ...rightState.params] : [...nextState.params],
              wildcardAlias: resultAlias,
              extraSelects: [],
              fieldExprs: outputFieldExprs,
              computedFields: {},
              visibleFields: null,
              permissionProjectionFields: null,
              permissionTargets: [],
            };
            continue;
          }
          if ((!rel?.rightTableName && !rel?.rightInputNodeId) || !Array.isArray(rel.conditions) || rel.conditions.length === 0) continue;
          const requestedJoinType = String(rel.joinType || 'LEFT').toUpperCase();
          const joinType = ['LEFT', 'INNER', 'RIGHT', 'FULL'].includes(requestedJoinType) ? requestedJoinType : 'LEFT';
          const joinAlias = 't' + tableAliasIndex++;
          const rightInputNodeId = String(rel?.rightInputNodeId || '').trim();
          const rightState = rightInputNodeId ? resolveState(rightInputNodeId) : undefined;
          if (rightInputNodeId && !rightState) continue;
          const rightDatasetId = String(rel.rightDatasetId || payload.datasetId || nextState.datasetId);
          const rightTable = rightState ? '' : this.getPgTableName(rightDatasetId, rel.rightTableName);
          const joinConditions = rel.conditions.filter((condition: any) => condition?.leftField && condition?.rightField);
          const collapseRightRows = ['many_to_one', 'one_to_one'].includes(
            String(rel.cardinality || cfg.cardinality || '').toLowerCase(),
          );
          const joinKeyAliases = joinConditions.map((_: any, index: number) => '__join_key_' + index);
          const aggregateKeyExprs: string[] = [];
          const onConds = joinConditions
            .map((condition: any, index: number) => {
              const leftExpr = this.applyJoinFieldTransform(
                fieldExpr(nextState, String(condition.leftField), { rawMerged: true, usage: 'join' }),
                condition.leftTransform,
              );
              aggregateKeyExprs.push(leftExpr);
              if (!rightState) {
                fieldPermissionGuard?.assertField(rightDatasetId, condition.rightField, 'join');
              }
              const rightExpr = collapseRightRows
                ? '"' + joinAlias + '".' + quoteIdent(joinKeyAliases[index])
                : this.applyJoinFieldTransform(
                    '"' + joinAlias + '".' + quoteIdent(String(condition.rightField)),
                    condition.rightTransform,
                  );
              return this.buildJoinComparison(
                leftExpr,
                rightExpr,
                condition.operator,
                condition.leftTransform,
                condition.rightTransform,
              );
            });
          if (onConds.length === 0) continue;
          const selectedFields = Array.isArray(rel.selectedFields)
            ? rel.selectedFields
            : Array.isArray(rel.fields)
              ? rel.fields
              : [];
          const selectedFieldEntries = selectedFields
            .map((selected: any, index: number) => {
              const field = typeof selected === 'string' ? selected : selected?.field;
              if (!field) return null;
              if (!rightState) {
                fieldPermissionGuard?.assertField(rightDatasetId, field, 'select');
              }
              const alias = typeof selected === 'string'
                ? rel.fieldAliases?.[selected] || selected
                : selected.alias || selected.name || field;
              const inferredType = fieldTypeFromState(rightState, field);
              const fieldType = typeof selected === 'string'
                ? inferredType
                : inferredType || selected.type || selected.fieldType || selected.dataType;
              const aggregate = typeof selected === 'string'
                ? undefined
                : selected.aggregate || selected.aggregation || selected.method;
              return {
                field: String(field),
                alias: String(alias),
                fieldType: fieldType === undefined || fieldType === null ? undefined : String(fieldType),
                aggregate,
                selectedColumn: collapseRightRows ? '__selected_' + index : String(field),
              };
            })
            .filter(Boolean) as Array<{
              field: string;
              alias: string;
              fieldType?: string;
              aggregate?: unknown;
              selectedColumn: string;
            }>;
          const rightFieldsForSubquery = [
            ...joinConditions.map((condition: any) => condition?.rightField),
            ...selectedFieldEntries.map((selected) => selected.field),
          ];
          const rightSourceAlias = collapseRightRows ? joinAlias + '_src' : joinAlias;
          const rightBaseSql = rightState
            ? '(' + buildStateSqlForFields(rightState, rightFieldsForSubquery, nextState.params.length) + ') AS "' + rightSourceAlias + '"'
            : '"' + rightTable + '" AS "' + rightSourceAlias + '"';
          let rightFromSql = rightBaseSql;
          if (collapseRightRows) {
            const aggregateSelectParts: string[] = [];
            const groupByParts: string[] = [];
            const rightKeyFieldSet = new Set(joinConditions.map((condition: any) => String(condition.rightField)));
            for (let index = 0; index < joinConditions.length; index++) {
              const condition = joinConditions[index];
              const rightKeyExpr = this.applyJoinFieldTransform(
                '"' + rightSourceAlias + '".' + quoteIdent(String(condition.rightField)),
                condition.rightTransform,
              );
              aggregateSelectParts.push(rightKeyExpr + ' AS ' + quoteIdent(joinKeyAliases[index]));
              groupByParts.push(rightKeyExpr);
            }
            for (const selected of selectedFieldEntries) {
              const sourceExpr = '"' + rightSourceAlias + '".' + quoteIdent(selected.field);
              const requestedAggregate = normalizeAggregateMethod(selected.aggregate);
              const aggregate = requestedAggregate
                || (isNumericFieldType(selected.fieldType) && !rightKeyFieldSet.has(selected.field) ? 'SUM' : 'MAX');
              aggregateSelectParts.push(
                aggregate + '(' + sourceExpr + ') AS ' + quoteIdent(selected.selectedColumn),
              );
            }
            rightFromSql =
              '(SELECT ' +
              aggregateSelectParts.join(', ') +
              ' FROM ' +
              rightBaseSql +
              ' GROUP BY ' +
              groupByParts.join(', ') +
              ') AS "' +
              joinAlias +
              '"';
          }
          nextState.fromParts.push(joinType + ' JOIN ' + rightFromSql + ' ON ' + onConds.join(' AND '));
          if (rightState) {
            nextState.params.push(...rightState.params);
          } else {
            nextState.permissionTargets.push({
              datasetId: rightDatasetId,
              tableAlias: rightSourceAlias,
              tableName: rel.rightTableName,
              joinIndex: nextState.fromParts.length - 2,
              pgTableName: rightTable,
            });
          }
          for (const selected of selectedFieldEntries) {
            const rawExpr = '"' + joinAlias + '".' + quoteIdent(selected.selectedColumn);
            const matchExpr = collapseRightRows
              ? collapsedJoinMatchExpr(joinAlias, joinKeyAliases)
              : joinMatchExpr(joinAlias, joinConditions[0]?.rightField);
            const expr = withMergedDefaultValue(rawExpr, selected.fieldType, matchExpr);
            nextState.fieldExprs[selected.alias] = {
              expr,
              rawExpr,
              type: selected.fieldType,
              aggregateKeyExprs: collapseRightRows && isNumericFieldType(selected.fieldType)
                ? [...aggregateKeyExprs]
                : undefined,
            };
            nextState.extraSelects = nextState.extraSelects.filter((item) => item.name !== selected.alias);
            nextState.extraSelects.push({ name: selected.alias, expr });
          }
        }
      } else if (node.nodeType === 'chart') {
        // Chart nodes do not change the SQL result; they select which upstream node feeds the visualization.
      }

      rememberState(node, nextState);
      lastState = nextState;
    }

    const targetInputNodeId = this.resolveFlowV2TargetInputNodeId(
      flow,
      payload.inputNodeId || payload.chartInputNodeId,
    );
    const finalState = resolveState(targetInputNodeId) || lastState;
    if (!finalState) {
      throw new Error('数据流缺少可用的数据源节点');
    }

    const selectParts: string[] = [];
    const groupByParts: string[] = [];
    const whereParts = [...finalState.whereParts];
    const params = [...finalState.params];
    const detailFields = Array.isArray(payload.fields)
      ? payload.fields.filter((f: string) => !!f)
      : [];
    const useDetailFields = detailFields.length > 0;
    const explicitQueryMode = payload.__queryMode === true;
    const hasPayloadDimensions = explicitQueryMode && Array.isArray(payload.dimensions);
    const hasPayloadMeasures = explicitQueryMode && Array.isArray(payload.measures);
    const allDims = useDetailFields
      ? []
      : hasPayloadDimensions
        ? payload.dimensions.map((d: any) => this.normalizeGroupFieldConfig(d)).filter((d: any) => d.field)
        : [];
    const allMeasures = useDetailFields
      ? []
      : hasPayloadMeasures
        ? payload.measures.filter((m: any) => m && m.field)
        : [];

    for (const dimension of allDims) {
      const expr = this.applyDateGranularity(
        fieldExpr(finalState, String(dimension.field)),
        dimension.granularity,
      );
      selectParts.push(expr + ' AS ' + quoteIdent(String(dimension.alias || dimension.field)));
      groupByParts.push(expr);
    }

    for (const measure of allMeasures) {
      selectParts.push(this.buildMeasureSelectSQL(
        measure,
        (field) => fieldExpr(finalState, field, { usage: 'aggregate' }),
      ));
    }

    if (useDetailFields) {
      for (const field of detailFields) {
        selectParts.push(fieldExpr(finalState, String(field)) + ' AS ' + quoteIdent(String(field)));
      }
    }

    if (selectParts.length === 0) {
      selectParts.push(...stateSelectParts(finalState));
    }

    const { orderFields, fallbackOrderField } = this.buildQueryOrderProjection(detailFields, allDims, allMeasures);
    const orderByResolution = this.resolveOrderByParts(payload.orderBy, orderFields, fallbackOrderField);

    return {
      selectParts,
      groupByParts,
      whereParts,
      params,
      fromParts: [...finalState.fromParts],
      paramIdx: params.length + 1,
      orderByParts: orderByResolution.orderByParts,
      orderByDiagnostics: orderByResolution.diagnostics,
      computedFields: finalState.computedFields,
      permissionTargets: finalState.permissionTargets,
      fieldExpr: (field: string, options: { rawMerged?: boolean; usage?: FieldPermissionUsage } = {}) =>
        fieldExpr(finalState, field, options),
      fieldMeta: (field: string) => finalState.fieldExprs[field],
    };
  }

  private buildFlowSQL(
    flowConfig: any[] | null,
    pgTable: string,
    payload: any,
    fieldPermissionGuard?: AnalysisFieldPermissionGuard,
  ) {
    const computedFields: Record<string, string> = {};
    const filterConditions: any[] = [];
    const groupFields: any[] = [];
    const aggregations: any[] = [];
    const joins: string[] = [];
    const joinedFieldSelects: string[] = [];
    const mergedFieldExprs: Record<string, string> = {};
    const mergedFieldMeta: Record<string, { rawExpr: string; expr: string; type?: string }> = {};
    const permissionTargets: Array<{
      datasetId: string;
      tableAlias: string;
      tableName?: string;
      joinIndex?: number;
      pgTableName?: string;
    }> = [];
    let visibleFieldList: string[] | null = null;
    const quoteIdent = (field: string) => '"' + String(field).replace(/"/g, '""') + '"';
    const normalizeFieldType = (type: unknown) => String(type || '').trim().toLowerCase();
    const isNumericFieldType = (type: unknown) => {
      const normalized = normalizeFieldType(type);
      return [
        'number',
        'numeric',
        'decimal',
        'integer',
        'int',
        'bigint',
        'float',
        'double',
        'real',
        'money',
      ].some((keyword) => normalized === keyword || normalized.includes(keyword));
    };
    const isTextFieldType = (type: unknown) => {
      const normalized = normalizeFieldType(type);
      return ['string', 'text', 'varchar', 'char', 'nvarchar'].some((keyword) =>
        normalized === keyword || normalized.includes(keyword),
      );
    };
    const withMergedDefaultValue = (expr: string, type: unknown, matchExpr?: string) => {
      const fallback = isNumericFieldType(type)
        ? '0'
        : isTextFieldType(type)
          ? "'-'"
          : '';
      if (!fallback) return expr;
      if (!matchExpr) return 'COALESCE(' + expr + ', ' + fallback + ')';
      return 'CASE WHEN ' + matchExpr + ' IS NULL THEN ' + fallback + ' ELSE ' + expr + ' END';
    };
    const joinMatchExpr = (alias: string, rightField: unknown) => {
      const field = String(rightField || '').trim();
      if (!field) return undefined;
      return '"' + alias + '".' + quoteIdent(field);
    };
    const fieldExpr = (
      field: string,
      options: { rawMerged?: boolean; usage?: FieldPermissionUsage } = {},
    ) => {
      if (computedFields[field]) return "(" + computedFields[field] + ")";
      const mergedMeta = mergedFieldMeta[field];
      if (mergedMeta) return options.rawMerged ? mergedMeta.rawExpr : mergedMeta.expr;
      fieldPermissionGuard?.assertField(String(payload.datasetId || ''), field, options.usage || 'select');
      return '"t0".' + quoteIdent(field);
    };

    const safeFlow = Array.isArray(flowConfig) ? flowConfig : [];
    for (const step of safeFlow) {
      if (!step || typeof step !== "object") continue;
      const cfg =
        step.config && typeof step.config === "object" ? (step.config as any) : {};
      
      // 计算字段
      if (step.stepType === "computedField" && cfg.fieldName && cfg.expression) {
        computedFields[cfg.fieldName] = this.toSafeAnalysisExpression(
          cfg.expression,
          't0',
          (field) => fieldExpr(field, { usage: 'derived' }),
        );
      }
      
      // 筛选
      if (step.stepType === "filter") {
        const conditions = Array.isArray(cfg.conditions)
          ? cfg.conditions
          : cfg.field
            ? [{ field: cfg.field, operator: cfg.operator || "eq", value: cfg.value }]
            : [];
        for (const condition of conditions) {
          if (
            condition?.field &&
            condition.value !== undefined &&
            condition.value !== null &&
            condition.value !== ""
          ) {
            filterConditions.push({
              field: condition.field,
              operator: condition.operator || "eq",
              value: condition.value,
            });
          }
        }
      }
      
      // 分类汇总
      if (step.stepType === "groupBy") {
        if (cfg.groupFields) groupFields.push(...cfg.groupFields);
        if (cfg.aggregations) aggregations.push(...cfg.aggregations);
      }
      
      // 字段设置：仅展示指定字段
      if (step.stepType === "fieldSetting" && cfg.visibleFields && cfg.visibleFields.length > 0) {
        visibleFieldList = cfg.visibleFields;
      }
      
      // 数据合并（JOIN）— 基于表关联配置
      if (step.stepType === "dataMerge" && cfg.relations) {
        let joinIndex = joins.length + 1;
        for (const rel of cfg.relations) {
          if (rel.rightTableName && rel.conditions && rel.conditions.length > 0) {
            const requestedJoinType = String(rel.joinType || "LEFT").toUpperCase();
            const joinType = ["LEFT", "INNER", "RIGHT", "FULL"].includes(requestedJoinType)
              ? requestedJoinType
              : "LEFT";
            const joinAlias = "t" + joinIndex++;
            const rightTable = this.getPgTableName(
              rel.rightDatasetId || payload.datasetId,
              rel.rightTableName
            );
            const rightDatasetId = String(rel.rightDatasetId || payload.datasetId);
            const onConds = rel.conditions
              .filter((c: any) => c.leftField && c.rightField)
              .map((c: any) => {
                const leftExpr = this.applyJoinFieldTransform(
                  fieldExpr(c.leftField, { rawMerged: true, usage: 'join' }),
                  c.leftTransform,
                );
                fieldPermissionGuard?.assertField(rightDatasetId, c.rightField, 'join');
                const rightExpr = this.applyJoinFieldTransform(
                  '"' + joinAlias + '".' + quoteIdent(c.rightField),
                  c.rightTransform,
                );
                return this.buildJoinComparison(
                  leftExpr,
                  rightExpr,
                  c.operator,
                  c.leftTransform,
                  c.rightTransform,
                );
              });
            if (onConds.length > 0) {
              joins.push(joinType + " JOIN \"" + rightTable + "\" AS \"" + joinAlias + "\" ON " + onConds.join(" AND "));
              permissionTargets.push({
                datasetId: String(rel.rightDatasetId || payload.datasetId),
                tableAlias: joinAlias,
                tableName: rel.rightTableName,
                joinIndex: joins.length - 1,
                pgTableName: rightTable,
              });
              const selectedFields = Array.isArray(rel.selectedFields)
                ? rel.selectedFields
                : Array.isArray(rel.fields)
                  ? rel.fields
                  : [];
              for (const selected of selectedFields) {
                const field = typeof selected === "string" ? selected : selected?.field;
                if (!field) continue;
                fieldPermissionGuard?.assertField(rightDatasetId, field, 'select');
                const alias = typeof selected === "string"
                  ? rel.fieldAliases?.[selected] || selected
                  : selected.alias || selected.name || field;
                const rawExpr = "\"" + joinAlias + "\"." + quoteIdent(field);
                const fieldType = typeof selected === "string"
                  ? undefined
                  : selected.type || selected.fieldType || selected.dataType;
                const matchExpr = joinMatchExpr(joinAlias, rel.conditions?.[0]?.rightField);
                const expr = withMergedDefaultValue(rawExpr, fieldType, matchExpr);
                mergedFieldExprs[alias] = expr;
                mergedFieldMeta[alias] = { rawExpr, expr, type: fieldType };
                joinedFieldSelects.push(expr + " AS " + quoteIdent(alias));
              }
            }
          }
        }
      }
      
      // 图表定义：不参与SQL生成，仅存储配置供看板引用
      if (step.stepType === "chart") {
        // chart step is a no-op in SQL pipeline
        // its config is stored separately and consumed by dashboard center
      }
    }
    visibleFieldList?.forEach((field: string) => fieldExpr(field, { usage: 'select' }));
    const selectParts: string[] = [];
    const groupByParts: string[] = [];
    const whereParts: string[] = [];
    const params: unknown[] = [];
    let paramIdx = 1;
    const detailFields = Array.isArray(payload.fields)
      ? payload.fields.filter((f: string) => !!f)
      : [];
    const useDetailFields = detailFields.length > 0;
    const explicitQueryMode = payload.__queryMode === true;
    const hasPayloadDimensions = explicitQueryMode && Array.isArray(payload.dimensions);
    const hasPayloadMeasures = explicitQueryMode && Array.isArray(payload.measures);
    const allDims =
      useDetailFields
        ? []
        : hasPayloadDimensions
          ? payload.dimensions.map((d: any) => this.normalizeGroupFieldConfig(d)).filter((d: any) => d.field)
        : groupFields;

    // Build SELECT and GROUP BY from dimensions
    for (const d of allDims) {
      const groupField = this.normalizeGroupFieldConfig(d);
      if (!groupField.field) continue;
      // Skip if visibleFieldList is set and this dimension is not in it
      if (visibleFieldList && !visibleFieldList.includes(groupField.alias || groupField.field)) continue;
      const expr = this.applyDateGranularity(fieldExpr(groupField.field), groupField.granularity);
      const alias = groupField.alias || groupField.field;
      
      if (groupField.granularity !== 'none') {
        selectParts.push(expr + " AS " + quoteIdent(alias));
      } else if (computedFields[groupField.field]) {
        selectParts.push(
          "(" + computedFields[groupField.field] + ") AS " + quoteIdent(alias)
        );
      } else if (mergedFieldExprs[groupField.field]) {
        selectParts.push(fieldExpr(groupField.field) + " AS " + quoteIdent(alias));
      } else if (alias && alias !== groupField.field) {
        selectParts.push(fieldExpr(groupField.field) + " AS " + quoteIdent(alias));
      } else {
        selectParts.push(fieldExpr(groupField.field));
      }
      groupByParts.push(expr);
    }

    const allMeasures =
      useDetailFields
        ? []
        : hasPayloadMeasures
          ? payload.measures.filter((m: any) => m && m.field)
        : aggregations.map((a: any) => ({
            field: a.field,
            aggregation: a.method || "SUM",
            alias: a.alias,
            name: a.name,
            outputName: a.outputName,
          }));

    for (const m of allMeasures) {
      if (visibleFieldList && !visibleFieldList.includes(m.field)) continue;
      selectParts.push(this.buildMeasureSelectSQL(
        m,
        (field) => fieldExpr(field, { usage: 'aggregate' }),
      ));
    }

    if (useDetailFields) {
      selectParts.length = 0;
      for (const f of detailFields) {
        selectParts.push(fieldExpr(f) + " AS " + quoteIdent(f));
      }
    }

    // If no dims/measures, select all visible fields or all fields
    if (selectParts.length === 0) {
      if (visibleFieldList && visibleFieldList.length > 0) {
        for (const vf of visibleFieldList) {
          if (computedFields[vf]) {
            selectParts.push("(" + computedFields[vf] + ") AS " + quoteIdent(vf));
          } else {
            selectParts.push(fieldExpr(vf));
          }
        }
      } else {
        const permissionProjection = fieldPermissionGuard?.projectionFields(
          String(payload.datasetId || ''),
          payload.tableName || payload.selectedTable,
        );
        if (permissionProjection !== null && permissionProjection !== undefined) {
          if (!permissionProjection.length) {
            throw new ForbiddenException('字段权限拒绝：当前用户没有可读取字段');
          }
          selectParts.push(...permissionProjection.map((field) => fieldExpr(field)));
        } else {
          selectParts.push('"t0".*');
        }
      }
    }
    // 将未在 dimensions/measures 中出现的计算字段加入结果集
    // 避免重复：已在 allDims 或 allMeasures 中处理过的字段不再重复添加
    const addedFields = new Set<string>();
    for (const d of allDims) {
      const groupField = this.normalizeGroupFieldConfig(d);
      if (groupField.field) addedFields.add(groupField.field);
    }
    for (const m of allMeasures) addedFields.add(m.field);
    for (const f of detailFields) addedFields.add(f);
    if (!useDetailFields && allDims.length === 0 && allMeasures.length === 0) {
      for (const [name, expr] of Object.entries(computedFields)) {
        if (!addedFields.has(name)) {
          selectParts.push("(" + expr + ") AS " + quoteIdent(name));
        }
      }
      selectParts.push(...joinedFieldSelects);
    }

    // Flow 内置筛选与外部图表/看板筛选共用同一套操作符处理，避免 in/between 等能力不一致。
    const flowFilterParts = this.buildFilterSQL(
      filterConditions,
      params.length,
      computedFields,
      (field) => fieldExpr(field, { usage: 'filter' }),
    );
    if (flowFilterParts.sql) {
      whereParts.push(flowFilterParts.sql);
      params.push(...flowFilterParts.values);
      paramIdx = params.length + 1;
    }

    // Build FROM (base table + joins)
    const fromParts: string[] = [];
    fromParts.push('"' + pgTable + '" AS "t0"');
    for (const j of joins) {
      fromParts.push(j);
    }

    // Build ORDER BY from payload
    const { orderFields, fallbackOrderField } = this.buildQueryOrderProjection(detailFields, allDims, allMeasures);
    const orderByResolution = this.resolveOrderByParts(payload.orderBy, orderFields, fallbackOrderField);

    return {
      selectParts,
      groupByParts,
      whereParts,
      params,
      fromParts,
      paramIdx,
      orderByParts: orderByResolution.orderByParts,
      orderByDiagnostics: orderByResolution.diagnostics,
      computedFields,
      permissionTargets,
      fieldExpr,
      fieldMeta: (field: string) => mergedFieldMeta[field],
    };

  }

  // 构建看板筛选器 SQL
  private normalizeJoinOperator(operator?: string) {
    const op = String(operator || "=").trim();
    return ["=", "<>", ">", ">=", "<", "<="].includes(op) ? op : "=";
  }

  private buildJoinComparison(
    leftExpr: string,
    rightExpr: string,
    operator?: string,
    leftTransform?: string,
    rightTransform?: string,
  ): string {
    const op = this.normalizeJoinOperator(operator);
    const leftHasTransform = String(leftTransform || 'none').toLowerCase() !== 'none';
    const rightHasTransform = String(rightTransform || 'none').toLowerCase() !== 'none';
    if ((op === '=' || op === '<>') && !leftHasTransform && !rightHasTransform) {
      return leftExpr + '::text ' + op + ' ' + rightExpr + '::text';
    }
    return leftExpr + ' ' + op + ' ' + rightExpr;
  }

  private getFlowPreviewFallbackWarning(err: any): string {
    const message = String(err?.message || "");
    if (err?.code === "22012" || /division by zero/i.test(message)) {
      return "计算字段除法遇到分母为 0，已临时展示原始数据预览。请检查分母字段，或使用安全除法 SAFE_DIVIDE。";
    }
    if (/column .* does not exist|does not exist/i.test(message)) {
      return "当前处理步骤引用的字段在所选数据表中不可用，已临时展示原始数据预览。请检查计算字段、字段设置、筛选或图表字段配置。";
    }
    return "当前处理步骤执行失败，已临时展示原始数据预览。请检查计算字段、字段类型、筛选条件或数据合并配置。";
  }

  private toSafeAnalysisExpression(
    expression: string,
    defaultAlias: string,
    fieldResolver?: (field: string) => string,
  ): string {
    assertSafeExpression(expression);
    const quoteIdent = (value: string) => '"' + String(value).replace(/"/g, '""') + '"';
    const withFields = expression.replace(/`([^`]*)`/g, (_m: string, inner: string) => {
      const trimmed = inner.trim();
      if (!trimmed) return 'NULL';
      if (fieldResolver) return fieldResolver(trimmed);
      return quoteIdent(defaultAlias) + "." + quoteIdent(trimmed);
    });
    const withDateFunctions = withFields.replace(/month_start\s*\(([^()]+)\)/gi, (_m: string, fieldExpr: string) => {
      return "date_trunc('month', " + fieldExpr.trim() + "::date)::date";
    });
    return this.protectDivisionByZero(this.rewriteSafeDivideFunctions(withDateFunctions));
  }

  private rewriteSafeDivideFunctions(expression: string): string {
    const source = String(expression || "");
    let result = "";
    let i = 0;
    while (i < source.length) {
      if (source[i] === '"' || source[i] === "'") {
        const end = this.findQuotedSqlEnd(source, i);
        result += source.slice(i, end);
        i = end;
        continue;
      }

      const token = source.slice(i, i + "SAFE_DIVIDE".length);
      const before = i === 0 ? "" : source[i - 1];
      const afterToken = source[i + "SAFE_DIVIDE".length] || "";
      const isBoundaryBefore = !/[a-zA-Z0-9_]/.test(before);
      const isBoundaryAfter = !/[a-zA-Z0-9_]/.test(afterToken);
      if (isBoundaryBefore && isBoundaryAfter && token.toUpperCase() === "SAFE_DIVIDE") {
        let cursor = i + "SAFE_DIVIDE".length;
        while (/\s/.test(source[cursor] || "")) cursor++;
        if (source[cursor] === "(") {
          const close = this.findMatchingSqlParen(source, cursor);
          if (close > cursor) {
            const args = this.splitTopLevelSqlArgs(source.slice(cursor + 1, close));
            if (args.length >= 2) {
              const left = this.protectDivisionByZero(this.rewriteSafeDivideFunctions(args[0].trim()));
              const right = this.protectDivisionByZero(this.rewriteSafeDivideFunctions(args[1].trim()));
              result += "COALESCE((" + left + ") / NULLIF((" + right + "), 0), 0)";
              i = close + 1;
              continue;
            }
          }
        }
      }

      result += source[i];
      i++;
    }
    return result;
  }

  private protectDivisionByZero(expression: string): string {
    let current = String(expression || "");
    for (let guard = 0; guard < 100; guard++) {
      const next = this.wrapFirstUnsafeDivisionDenominator(current);
      if (next === current) return current;
      current = next;
    }
    return current;
  }

  private wrapFirstUnsafeDivisionDenominator(expression: string): string {
    let i = 0;
    while (i < expression.length) {
      const ch = expression[i];
      if (ch === '"' || ch === "'") {
        i = this.findQuotedSqlEnd(expression, i);
        continue;
      }
      if (ch !== "/") {
        i++;
        continue;
      }

      let start = i + 1;
      while (/\s/.test(expression[start] || "")) start++;
      if (!expression.slice(start).trim()) return expression;
      if (/^NULLIF\s*\(/i.test(expression.slice(start))) {
        i = start + 1;
        continue;
      }

      const end = this.findDivisionDenominatorEnd(expression, start);
      const denominator = expression.slice(start, end).trim();
      if (!denominator) return expression;
      return expression.slice(0, start) + "NULLIF(" + denominator + ", 0)" + expression.slice(end);
    }
    return expression;
  }

  private findDivisionDenominatorEnd(expression: string, start: number): number {
    let depth = 0;
    let i = start;
    while (i < expression.length) {
      const ch = expression[i];
      if (ch === '"' || ch === "'") {
        i = this.findQuotedSqlEnd(expression, i);
        continue;
      }
      if (ch === "(") {
        depth++;
        i++;
        continue;
      }
      if (ch === ")") {
        if (depth === 0) break;
        depth--;
        i++;
        continue;
      }
      if (depth === 0 && [",", "+", "*", "/"].includes(ch)) break;
      if (depth === 0 && ch === "-" && i !== start) break;
      i++;
    }
    return i;
  }

  private findQuotedSqlEnd(value: string, start: number): number {
    const quote = value[start];
    let i = start + 1;
    while (i < value.length) {
      if (value[i] === quote) {
        if (value[i + 1] === quote) {
          i += 2;
          continue;
        }
        return i + 1;
      }
      i++;
    }
    return value.length;
  }

  private findMatchingSqlParen(value: string, openIndex: number): number {
    let depth = 0;
    for (let i = openIndex; i < value.length; i++) {
      const ch = value[i];
      if (ch === '"' || ch === "'") {
        i = this.findQuotedSqlEnd(value, i) - 1;
        continue;
      }
      if (ch === "(") depth++;
      if (ch === ")") {
        depth--;
        if (depth === 0) return i;
      }
    }
    return -1;
  }

  private splitTopLevelSqlArgs(value: string): string[] {
    const args: string[] = [];
    let depth = 0;
    let start = 0;
    for (let i = 0; i < value.length; i++) {
      const ch = value[i];
      if (ch === '"' || ch === "'") {
        i = this.findQuotedSqlEnd(value, i) - 1;
        continue;
      }
      if (ch === "(") depth++;
      else if (ch === ")" && depth > 0) depth--;
      else if (ch === "," && depth === 0) {
        args.push(value.slice(start, i));
        start = i + 1;
      }
    }
    args.push(value.slice(start));
    return args;
  }

  private applyJoinFieldTransform(fieldExpr: string, transform?: string): string {
    const normalized = String(transform || 'none').toLowerCase();
    if (normalized === 'month_start') {
      return "date_trunc('month', " + fieldExpr + "::date)::date";
    }
    if (normalized === 'date') {
      return fieldExpr + "::date";
    }
    return fieldExpr;
  }

  private normalizeGroupFieldConfig(raw: any): { field: string; alias: string; granularity: string } {
    if (typeof raw === 'string') {
      const field = raw.trim();
      return { field, alias: field, granularity: 'none' };
    }
    const field = String(raw?.field || raw?.code || raw?.name || '').trim();
    const alias = String(raw?.alias || raw?.outputName || raw?.name || field).trim() || field;
    const granularity = String(raw?.granularity || raw?.dateGranularity || 'none').toLowerCase();
    return { field, alias, granularity };
  }

  private applyDateGranularity(fieldExpr: string, granularity?: string): string {
    const normalized = String(granularity || 'none').toLowerCase();
    if (normalized === 'day') return fieldExpr + '::date';
    if (normalized === 'month' || normalized === 'month_start') {
      return "date_trunc('month', " + fieldExpr + "::date)::date";
    }
    if (normalized === 'quarter') {
      return "date_trunc('quarter', " + fieldExpr + "::date)::date";
    }
    if (normalized === 'year') {
      return "date_trunc('year', " + fieldExpr + "::date)::date";
    }
    return fieldExpr;
  }

  private normalizeDateFilterGranularity(granularity: unknown): string {
    const normalized = String(granularity || '').trim().toLowerCase();
    if (normalized === 'monthly' || normalized === 'month_start') return 'month';
    return normalized;
  }

  private buildFilterSQL(
    filters: any[],
    paramOffset: number,
    computedFields: Record<string, string> = {},
    fieldResolver?: (field: string) => string,
    fieldMetaResolver?: (field: string) => { type?: string; granularity?: string } | undefined,
  ): { sql: string; values: any[] } {
    if (!filters || filters.length === 0) return { sql: '', values: [] };
    const parts: string[] = [];
    const values: any[] = [];
    const quoteIdent = (field: string) => '"' + String(field).replace(/"/g, '""') + '"';
    const colExpr = (field: string) =>
      fieldResolver
        ? fieldResolver(field)
        : computedFields[field]
          ? '(' + computedFields[field] + ')'
          : '"t0".' + quoteIdent(field);
    const toArrayValue = (value: any) => {
      if (Array.isArray(value)) return value;
      return String(value)
        .split(',')
        .map((item) => item.trim())
        .filter((item) => item !== '');
    };
    for (let i = 0; i < filters.length; i++) {
      const f = filters[i];
      if (!f.field) continue;
      if (f.value === undefined || f.value === '') continue;
      const col = colExpr(f.field);
      const idx = paramOffset + values.length + 1;
      const op = f.operator || 'eq';
      if (f.value === null) {
        if (op === 'ne') {
          parts.push(col + ' IS NOT NULL');
        } else if (op === 'eq') {
          parts.push(col + ' IS NULL');
        }
      } else if (op === 'in') {
        const arr = toArrayValue(f.value);
        if (arr.length === 0) continue;
        const includesNull = arr.some((value: any) => value === null);
        const concreteValues = arr.filter((value: any) => value !== null);
        if (concreteValues.length === 0 && includesNull) {
          parts.push(col + ' IS NULL');
          continue;
        }
        const placeholders = concreteValues.map((_: any, j: number) => '$' + (idx + j));
        const inPredicate = col + ' IN (' + placeholders.join(', ') + ')';
        parts.push(includesNull ? '(' + inPredicate + ' OR ' + col + ' IS NULL)' : inPredicate);
        values.push(...concreteValues);
      } else if (op === 'between') {
        const arr = toArrayValue(f.value);
        if (arr.length < 2) continue;
        const granularity = this.normalizeDateFilterGranularity(fieldMetaResolver?.(String(f.field))?.granularity);
        if (granularity === 'month') {
          parts.push(
            col +
              " BETWEEN date_trunc('month', $" +
              idx +
              "::date)::date AND date_trunc('month', $" +
              (idx + 1) +
              "::date)::date",
          );
        } else {
          parts.push(col + ' BETWEEN $' + idx + ' AND $' + (idx + 1));
        }
        values.push(arr[0], arr[1]);
      } else if (op === 'contains' || op === 'like') {
        parts.push(col + '::text ILIKE $' + idx);
        values.push('%' + f.value + '%');
      } else if (op === 'ne') {
        parts.push(col + ' <> $' + idx);
        values.push(f.value);
      } else if (op === 'gt') {
        parts.push(col + ' > $' + idx);
        values.push(f.value);
      } else if (op === 'gte') {
        parts.push(col + ' >= $' + idx);
        values.push(f.value);
      } else if (op === 'lt') {
        parts.push(col + ' < $' + idx);
        values.push(f.value);
      } else if (op === 'lte') {
        parts.push(col + ' <= $' + idx);
        values.push(f.value);
      } else {
        parts.push(col + ' = $' + idx);
        values.push(f.value);
      }
    }
    return { sql: parts.join(' AND '), values };
  }
}
