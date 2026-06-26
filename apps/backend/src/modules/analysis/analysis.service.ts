import {
  ConflictException,
  Injectable,
  NotFoundException,
  Logger,
} from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { In, Like, Repository } from "typeorm";
import {
  AnalysisTableEntity,
  CommonStatus,
  DatasetEntity,
  DatasetFieldEntity,
} from "../../database";
import { CreateAnalysisTableDto } from "./dto/create-analysis-table.dto";
import { QueryAnalysisTablesDto } from "./dto/query-analysis-tables.dto";
import { UpdateAnalysisTableDto } from "./dto/update-analysis-table.dto";

@Injectable()
export class AnalysisService {
  private readonly logger = new Logger(AnalysisService.name);

  constructor(
    @InjectRepository(AnalysisTableEntity)
    private readonly analysisTableRepository: Repository<AnalysisTableEntity>,
    @InjectRepository(DatasetEntity)
    private readonly datasetRepository: Repository<DatasetEntity>,
    @InjectRepository(DatasetFieldEntity)
    private readonly datasetFieldRepository: Repository<DatasetFieldEntity>,
  ) {}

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

    Object.assign(entity, {
      tableName: payload.tableName ?? entity.tableName,
      description: payload.description ?? entity.description,
      selectedTable: payload.selectedTable ?? entity.selectedTable,
      flowConfig: payload.flowConfig ?? entity.flowConfig,
      chartDefs: payload.chartDefs ?? entity.chartDefs,
      tableRelations: payload.tableRelations ?? entity.tableRelations,
    });
    return this.analysisTableRepository.save(entity);
  }

  async deleteAnalysisTable(id: string) {
    const entity = await this.getAnalysisTableEntity(id);
    entity.status = CommonStatus.INACTIVE;
    await this.analysisTableRepository.save(entity);
    return { success: true };
  }

  // ========================
  // 数据预览
  // ========================

  async previewAnalysisTable(id: string, body?: any) {
    const entity = await this.getAnalysisTableEntity(id);
    const tableName = body?.selectedTable || (await this.getAvailableTableName(entity.datasetId));
    this.logger.log("previewAnalysisTable: datasetId=" + entity.datasetId + ", tableName=" + tableName);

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

    const pgTable = this.getPgTableName(entity.datasetId, tableName);
    const { Client } = await import("pg");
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

      const activeFlowConfig = (body?.flowConfig && body.flowConfig.length > 0) ? body.flowConfig : entity.flowConfig;
      if (activeFlowConfig && (activeFlowConfig as any[]).length > 0) {
        const { selectParts, groupByParts, whereParts, params, fromParts, orderByParts } =
          this.buildFlowSQL(activeFlowConfig as any[], pgTable, {
            dimensions: [],
            measures: [],
            limit: 200,
          });
        // 防御: 当所有步骤都是 chart 等非SQL步骤时, selectParts 可能为空
        if (selectParts.length === 0) {
          generatedSql = 'SELECT * FROM "' + pgTable + '" AS "t0"';
        } else {
          generatedSql =
            "SELECT " +
            selectParts.join(", ") +
            " FROM " +
            (fromParts && fromParts.length > 0 ? fromParts.join(" ") : '"' + pgTable + '" AS "t0"');
        }
        if (whereParts.length > 0) generatedSql += " WHERE " + whereParts.join(" AND ");
        if (groupByParts.length > 0) generatedSql += " GROUP BY " + groupByParts.join(", ");
        if (orderByParts.length > 0) generatedSql += " ORDER BY " + orderByParts.join(", ");
        generatedSql += " LIMIT 200";
        const result = await client.query(generatedSql, params);
        rows = result.rows;
        total = result.rows.length;
      } else {
        generatedSql = 'SELECT * FROM "' + pgTable + '" LIMIT 200';
        const result = await client.query(generatedSql);
        rows = result.rows;
        total = result.rows.length;
      }

      const columns =
        rows.length > 0
          ? Object.keys(rows[0]).map((k) => ({ key: k, title: k }))
          : [];

      return {
        analysisTableId: entity.id,
        columns,
        rows,
        total,
        generatedSql,
        tableName,
        pgTable,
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
    payload: { expression: string; tableName?: string; datasetId?: string }
  ) {
    const entity = await this.getAnalysisTableEntity(id);
    const datasetId2 = payload.datasetId || entity.datasetId;

    // Use provided tableName, or discover from dataset fields
    let tableName: string | null | undefined = payload.tableName;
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

    const pgTable = this.getPgTableName(datasetId2, tableName);
    const { Client } = await import("pg");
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
      // 表达式安全转义:
      // 1. 反引号包裹的字段标识符 -> PG 双引号标识符 (空标识符 -> NULL)
      const safeExpr = payload.expression.replace(/`([^`]*)`/g, (_m: string, inner: string) => {
        const trimmed = inner.trim();
        if (!trimmed) return 'NULL';
        return '"' + trimmed.replace(/"/g, '""') + '"';
      });
      const sql =
        'SELECT (' +
        safeExpr +
        ') AS result FROM "' +
        pgTable +
        '" LIMIT 1';
      const result = await client.query(sql);
      const sampleValue =
        result.rows.length > 0 ? result.rows[0].result : null;
      return { valid: true, sampleValue, error: null };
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
    for (const step of (entity.flowConfig as any[]) || []) {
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
    }
    const tables = await this.getAvailableTables(entity.datasetId);
    return {
      analysisTableId: id,
      fields: mapped,
      tables,
      flowConfig: entity.flowConfig,
    };
  }

  // ========================
  // 数据查询
  // ========================

  async queryAnalysisData(id: string, payload: any) {
    const entity = await this.getAnalysisTableEntity(id);
    const tableName = payload.tableName || (await this.getAvailableTableName(entity.datasetId));
    if (!tableName) return { rows: [], total: 0 };

    const pgTable = this.getPgTableName(entity.datasetId, tableName);
    const { Client } = await import("pg");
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
      // 防御 flowConfig 为 null
      const safeFlowConfig = (entity.flowConfig as any[]) || [];
      const { selectParts, groupByParts, whereParts, params, fromParts, orderByParts } =
        this.buildFlowSQL(safeFlowConfig, pgTable, payload);
      // 防御: selectParts 为空时回退到全表查询
      let sql: string;
      if (selectParts.length === 0) {
        sql = 'SELECT * FROM "' + pgTable + '" AS "t0"';
      } else {
        sql =
          "SELECT " +
          selectParts.join(", ") +
          " FROM " +
          (fromParts && fromParts.length > 0 ? fromParts.join(" ") : '"' + pgTable + '" AS "t0"');
      }
      // 注入看板筛选器条件
      const filterParts = this.buildFilterSQL(payload.filters || [], params.length);
      if (filterParts.sql) {
        whereParts.push(filterParts.sql);
        params.push(...filterParts.values);
      }
      if (whereParts.length > 0) sql += " WHERE " + whereParts.join(" AND ");
      if (groupByParts.length > 0)
        sql += " GROUP BY " + groupByParts.join(", ");
      if (orderByParts.length > 0)
        sql += " ORDER BY " + orderByParts.join(", ");
      const limitVal = Math.min(payload.limit || 500, 5000);
      sql += " LIMIT " + limitVal;
      const result = await client.query(sql, params);
      const total = result.rows.length;
      return { rows: result.rows, total, sql };
    } catch (err: any) {
      this.logger.error("queryAnalysisData failed", err.message);
      return { rows: [], total: 0, error: err.message || "查询失败" };
    } finally {
      await client.end();
    }
  }

  // ========================
  // Private helpers
  // ========================

  private async getAnalysisTableEntity(id: string) {
    const entity = await this.analysisTableRepository.findOne({ where: { id } });
    if (!entity) throw new NotFoundException("分析表不存在");
    return entity;
  }

  private async assertDatasetExists(datasetId: string) {
    const dataset = await this.datasetRepository.findOne({ where: { id: datasetId } });
    if (!dataset) throw new NotFoundException("数据集不存在");
  }

  private async assertTableCodeUnique(tableCode: string, excludeId?: string) {
    const exists = await this.analysisTableRepository.findOne({ where: { tableCode } });
    if (exists && exists.id !== excludeId) {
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

  // ========================
  // Flow SQL builder (expanded)
  // ========================

  private buildFlowSQL(
    flowConfig: any[] | null,
    pgTable: string,
    payload: any
  ) {
    const computedFields: Record<string, string> = {};
    const filterConditions: any[] = [];
    const groupFields: string[] = [];
    const aggregations: any[] = [];
    const joins: string[] = [];
    let visibleFieldList: string[] | null = null;

    const safeFlow = flowConfig || [];
    for (const step of safeFlow) {
      const cfg = step.config as any;
      
      // 计算字段
      if (step.stepType === "computedField" && cfg.fieldName && cfg.expression) {
        // 与 validateExpression 一致: 反引号→PG双引号, 空标识符→NULL
        computedFields[cfg.fieldName] = cfg.expression.replace(/`([^`]*)`/g, (_m: string, inner: string) => {
          const trimmed = inner.trim();
          if (!trimmed) return 'NULL';
          return '"' + trimmed.replace(/"/g, '""') + '"';
        });
      }
      
      // 筛选
      if (step.stepType === "filter" && cfg.field && cfg.value) {
        filterConditions.push({
          field: cfg.field,
          operator: cfg.operator || "eq",
          value: String(cfg.value),
        });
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
        for (const rel of cfg.relations) {
          if (rel.rightTableName && rel.conditions && rel.conditions.length > 0) {
            const joinType = rel.joinType || "LEFT";
            const rightTable = this.getPgTableName(
              rel.rightDatasetId || payload.datasetId,
              rel.rightTableName
            );
            const onConds = rel.conditions
              .filter((c: any) => c.leftField && c.rightField)
              .map(
                (c: any) =>
                  '"t0"."' +
                  c.leftField +
                  '" ' +
                  (c.operator || "=") +
                  ' "' +
                  rightTable +
                  '"."' +
                  c.rightField +
                  '"'
              );
            if (onConds.length > 0) {
              joins.push(joinType + " JOIN \"" + rightTable + "\" ON " + onConds.join(" AND "));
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
    const selectParts: string[] = [];
    const groupByParts: string[] = [];
    const whereParts: string[] = [];
    const params: unknown[] = [];
    let paramIdx = 1;

    const allDims =
      payload.dimensions && payload.dimensions.length > 0
        ? payload.dimensions
        : groupFields;

    // Build SELECT and GROUP BY from dimensions
    for (const d of allDims) {
      // Skip if visibleFieldList is set and this dimension is not in it
      if (visibleFieldList && !visibleFieldList.includes(d)) continue;
      
      if (computedFields[d]) {
        selectParts.push(
          "(" + computedFields[d] + ') AS "' + d + '"'
        );
      } else {
        selectParts.push('"t0"."' + d + '"');
      }
      groupByParts.push('"t0"."' + d + '"');
    }

    const allMeasures =
      payload.measures && payload.measures.length > 0
        ? payload.measures
        : aggregations.map((a: any) => ({
            field: a.field,
            aggregation: a.method || "SUM",
          }));

    for (const m of allMeasures) {
      if (visibleFieldList && !visibleFieldList.includes(m.field)) continue;
      
      const agg = (m.aggregation || "SUM").toUpperCase();
      const fieldExpr = computedFields[m.field]
        ? "(" + computedFields[m.field] + ")"
        : '"t0"."' + m.field + '"';
      selectParts.push(agg + "(" + fieldExpr + ') AS "' + m.field + '"');
    }

    // If no dims/measures, select all visible fields or all fields
    if (selectParts.length === 0) {
      if (visibleFieldList && visibleFieldList.length > 0) {
        for (const vf of visibleFieldList) {
          if (computedFields[vf]) {
            selectParts.push("(" + computedFields[vf] + ') AS "' + vf + '"');
          } else {
            selectParts.push('"t0"."' + vf + '"');
          }
        }
      } else {
        selectParts.push('"t0".*');
      }
    }
    // 将未在 dimensions/measures 中出现的计算字段加入结果集
    // 避免重复：已在 allDims 或 allMeasures 中处理过的字段不再重复添加
    const addedFields = new Set<string>();
    for (const d of allDims) addedFields.add(d);
    for (const m of allMeasures) addedFields.add(m.field);
    for (const [name, expr] of Object.entries(computedFields)) {
      if (!addedFields.has(name)) {
        selectParts.push("(" + expr + ') AS "' + name + '"');
      }
    }

    // Build WHERE from filter conditions
    for (const fc of filterConditions) {
      if (fc.operator === "eq") {
        whereParts.push(
          '"t0"."' + fc.field + '" = $' + paramIdx
        );
        params.push(fc.value);
        paramIdx++;
      } else if (fc.operator === "contains") {
        whereParts.push(
          '"t0"."' + fc.field + '" ILIKE $' + paramIdx
        );
        params.push("%" + fc.value + "%");
        paramIdx++;
      } else if (fc.operator === "gt") {
        whereParts.push(
          '"t0"."' + fc.field + '" > $' + paramIdx
        );
        params.push(fc.value);
        paramIdx++;
      } else if (fc.operator === "lt") {
        whereParts.push(
          '"t0"."' + fc.field + '" < $' + paramIdx
        );
        params.push(fc.value);
        paramIdx++;
      } else if (fc.operator === "gte") {
        whereParts.push(
          '"t0"."' + fc.field + '" >= $' + paramIdx
        );
        params.push(fc.value);
        paramIdx++;
      } else if (fc.operator === "lte") {
        whereParts.push(
          '"t0"."' + fc.field + '" <= $' + paramIdx
        );
        params.push(fc.value);
        paramIdx++;
      } else if (fc.operator === "ne") {
        whereParts.push(
          '"t0"."' + fc.field + '" <> $' + paramIdx
        );
        params.push(fc.value);
        paramIdx++;
      }
    }

    // Payload filters (from external query)
    if (payload.filters) {
      for (const f of payload.filters) {
        if (f.value === undefined || f.value === null || f.value === "")
          continue;
        if (Array.isArray(f.value) && f.value.length === 2) {
          whereParts.push(
            '"t0"."' +
              f.field +
              "\"::date >= $" +
              paramIdx +
              "::date AND \"t0\".\"" +
              f.field +
              "\"::date <= $" +
              (paramIdx + 1) +
              "::date"
          );
          params.push(f.value[0], f.value[1]);
          paramIdx += 2;
        } else {
          whereParts.push(
            '"t0"."' + f.field + '" ILIKE $' + paramIdx
          );
          params.push("%" + String(f.value) + "%");
          paramIdx++;
        }
      }
    }

    // Build FROM (base table + joins)
    const fromParts: string[] = [];
    fromParts.push('"' + pgTable + '" AS "t0"');
    for (const j of joins) {
      fromParts.push(j);
    }

    // Build ORDER BY from payload
    const orderByParts: string[] = [];
    if (payload.orderBy && Array.isArray(payload.orderBy)) {
      for (const ob of payload.orderBy) {
        if (!ob.field) continue;
        const dir = ob.direction === 'desc' ? 'DESC' : 'ASC';
        if (computedFields[ob.field]) {
          orderByParts.push('"' + ob.field + '" ' + dir);
        } else {
          orderByParts.push('"t0"."' + ob.field + '" ' + dir);
        }
      }
    }

    return {
      selectParts,
      groupByParts,
      whereParts,
      params,
      fromParts,
      paramIdx,
      orderByParts,
    };

  }

  // 构建看板筛选器 SQL
  private buildFilterSQL(filters: any[], paramOffset: number): { sql: string; values: any[] } {
    if (!filters || filters.length === 0) return { sql: '', values: [] };
    const parts: string[] = [];
    const values: any[] = [];
    for (let i = 0; i < filters.length; i++) {
      const f = filters[i];
      if (!f.field) continue;
      const col = '"' + f.field + '"';
      const idx = paramOffset + values.length + 1;
      if (f.operator === 'in' && Array.isArray(f.value)) {
        const placeholders = f.value.map((_: any, j: number) => '$' + (idx + j));
        parts.push(col + ' IN (' + placeholders.join(', ') + ')');
        values.push(...f.value);
      } else if (f.operator === 'between' && Array.isArray(f.value) && f.value.length === 2) {
        parts.push(col + ' BETWEEN $' + idx + ' AND $' + (idx + 1));
        values.push(f.value[0], f.value[1]);
      } else if (f.operator === 'like') {
        parts.push(col + '::text ILIKE $' + idx);
        values.push('%' + f.value + '%');
      } else {
        parts.push(col + ' = $' + idx);
        values.push(f.value);
      }
    }
    return { sql: parts.join(' AND '), values };
  }
}
