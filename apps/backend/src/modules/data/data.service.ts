import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleInit,
} from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { Client } from "pg";
import { FindOptionsWhere, In, Like, Repository } from "typeorm";
import * as XLSX from "xlsx";
import {
  CommonStatus,
  ComputedFieldEntity,
  DashboardEntity,
  DataSourceEntity,
  DatasetEntity,
  DatasetFieldEntity,
  DatasetStatus,
  FieldMappingEntity,
  SyncTaskEntity,
  SyncTaskStatus,
} from "../../database";
import { CreateComputedFieldDto } from "./dto/create-computed-field.dto";
import { CreateDatasetDto } from "./dto/create-dataset.dto";
import { CreateDataSourceDto } from "./dto/create-data-source.dto";
import { QueryDatasetsDto } from "./dto/query-datasets.dto";
import { QueryDataSourcesDto } from "./dto/query-data-sources.dto";
import { UpdateComputedFieldDto } from "./dto/update-computed-field.dto";
import { UpdateDatasetFieldsDto } from "./dto/update-dataset-fields.dto";
import { UpdateDatasetDto } from "./dto/update-dataset.dto";
import { UpdateDataSourceDto } from "./dto/update-data-source.dto";
import { UpdateFieldMappingsDto } from "./dto/update-field-mappings.dto";
import { ValidateComputedFieldDto } from "./dto/validate-computed-field.dto";
import { IngestionService } from "./ingestion.service";

type ParsedFileColumn = {
  name: string;
  type: string;
  sampleValue: unknown;
};

type ParsedFileSheet = {
  sheetName: string;
  rowCount: number;
  columns: ParsedFileColumn[];
};

type DatasetQueryPayload = {
  tableName?: string;
  dimensions?: string[];
  measures?: Array<{
    field: string;
    aggregation?: string;
    alias?: string;
  }>;
  fields?: string[];
  filters?: Array<{
    field: string;
    value: unknown;
  }>;
  limit?: number;
};

@Injectable()
export class DataService implements OnModuleInit {
  constructor(
    @InjectRepository(DataSourceEntity)
    private readonly dataSourceRepository: Repository<DataSourceEntity>,
    @InjectRepository(DatasetEntity)
    private readonly datasetRepository: Repository<DatasetEntity>,
    @InjectRepository(DatasetFieldEntity)
    private readonly datasetFieldRepository: Repository<DatasetFieldEntity>,
    @InjectRepository(FieldMappingEntity)
    private readonly fieldMappingRepository: Repository<FieldMappingEntity>,
    @InjectRepository(ComputedFieldEntity)
    private readonly computedFieldRepository: Repository<ComputedFieldEntity>,
    @InjectRepository(SyncTaskEntity)
    private readonly syncTaskRepository: Repository<SyncTaskEntity>,
    @InjectRepository(DashboardEntity)
    private readonly dashboardRepository: Repository<DashboardEntity>,
    private readonly ingestion: IngestionService,
  ) {}

  private readonly logger = new Logger(DataService.name);

  // ========== DataSources CRUD ==========

  async getDataSources(query: QueryDataSourcesDto) {
    const where = query.keyword
      ? [{ sourceName: Like(`%${query.keyword}%`) }, { sourceCode: Like(`%${query.keyword}%`) }]
      : {};
    const [list, total] = await this.dataSourceRepository.findAndCount({
      where, order: { createdAt: "DESC" },
      skip: (query.pageNo - 1) * query.pageSize,
      take: query.pageSize,
    });
    return { list, total, pageNo: query.pageNo, pageSize: query.pageSize };
  }

  async getDataSource(id: string) {
    const entity = await this.dataSourceRepository.findOne({ where: { id } });
    if (!entity) throw new NotFoundException("Data source not found");
    return entity;
  }

  async createDataSource(payload: CreateDataSourceDto) {
    const exists = await this.dataSourceRepository.findOne({ where: { sourceCode: payload.sourceCode } });
    if (exists) throw new ConflictException("Source code already exists");
    const entity = this.dataSourceRepository.create({
      sourceCode: payload.sourceCode, sourceName: payload.sourceName,
      sourceType: payload.sourceType, connectionMode: payload.connectionMode,
      configJson: payload.config, syncMode: payload.syncMode ?? "manual",
    });
    return this.dataSourceRepository.save(entity);
  }

  async createDataSourceWithFile(payload: {
    sourceCode: string; sourceName: string; sourceType: string;
    connectionMode: string; syncMode: string;
    filePath: string; fileName: string; fileSize: number;
  }) {
    const exists = await this.dataSourceRepository.findOne({ where: { sourceCode: payload.sourceCode } });
    if (exists) throw new ConflictException("Source code already exists");
    const allSheetRows = new Map<string, Record<string, unknown>[]>();
    let sheets: ParsedFileSheet[] = [];
    try {
      const workbook = XLSX.readFile(payload.filePath);
      for (const sheetName of workbook.SheetNames) {
        const sheet = workbook.Sheets[sheetName];
        const rawRows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: null });
        if (rawRows.length === 0) continue;
        const headerRow = (rawRows[0] as unknown[]).map((value, index) => String(value || `column_${index + 1}`).trim());
        if (headerRow.length === 0 || headerRow.every((name) => !name)) continue;
        const dataRows = rawRows.slice(1).map((row) => {
          const record: Record<string, unknown> = {};
          headerRow.forEach((columnName, columnIndex) => { record[columnName] = (row as unknown[])[columnIndex] ?? null; });
          return record;
        }).filter((row) => Object.values(row).some((value) => value !== null && value !== ""));
        const sampleRow = dataRows[0] ?? null;
        const columns = headerRow.map((colName: string, colIdx: number) => {
          const sampleVal = sampleRow ? sampleRow[colName] : null;
          return { name: String(colName), type: this.inferFileFieldType(sampleVal), sampleValue: sampleVal };
        });
        allSheetRows.set(sheetName, dataRows);
        sheets.push({ sheetName, rowCount: dataRows.length, columns });
      }
    } catch (parseErr: unknown) {
      console.error("[DataService] Excel parse error:", parseErr instanceof Error ? parseErr.message : String(parseErr));
      sheets = [];
    }
    const entity = this.dataSourceRepository.create({
      sourceCode: payload.sourceCode, sourceName: payload.sourceName,
      sourceType: payload.sourceType, connectionMode: payload.connectionMode,
      configJson: {
        filePath: payload.filePath, fileName: payload.fileName, fileSize: payload.fileSize,
        sheets: sheets.map((s) => ({ sheetName: s.sheetName, rowCount: s.rowCount, columns: s.columns })),
        parseStatus: sheets.length > 0 ? "success" : "warning",
        parseMessage: sheets.length > 0 ? "Parsed " + sheets.length + " sheets" : "Failed to parse",
      },
      syncMode: payload.syncMode ?? "manual",
    });
    const savedSource = await this.dataSourceRepository.save(entity);
    if (sheets.length > 0) {
      await this.ensureFileDataset(savedSource, sheets);
      for (const s of sheets) {
        const fullRows = allSheetRows.get(s.sheetName) || [];
        if (fullRows.length > 0) {
          const columnsForIngestion = s.columns.map((c) => ({ name: c.name, type: c.type }));
          const dataset = await this.datasetRepository.findOne({ where: { sourceId: savedSource.id } });
          if (dataset) {
            await this.ingestion.ingestRows(dataset.id, s.sheetName, columnsForIngestion, fullRows);
          }
        }
      }
    }
    return savedSource;
  }

  async updateDataSource(id: string, payload: UpdateDataSourceDto) {
    const entity = await this.getDataSource(id);
    Object.assign(entity, {
      sourceName: payload.sourceName ?? entity.sourceName,
      sourceType: payload.sourceType ?? entity.sourceType,
      connectionMode: payload.connectionMode ?? entity.connectionMode,
      configJson: payload.config ?? entity.configJson,
      syncMode: payload.syncMode ?? entity.syncMode,
    });
    return this.dataSourceRepository.save(entity);
  }

  async toggleDataSourceStatus(id: string) {
    const entity = await this.getDataSource(id);
    entity.status = entity.status === CommonStatus.ACTIVE ? CommonStatus.INACTIVE : CommonStatus.ACTIVE;
    return this.dataSourceRepository.save(entity);
  }

  async deleteDataSource(id: string) {
    const entity = await this.getDataSource(id);
    const dependentDatasets = await this.datasetRepository.find({ where: { sourceId: id }, order: { createdAt: "DESC" } });
    if (dependentDatasets.length > 0) {
      const datasetIds = dependentDatasets.map((d) => d.id);
      const activeDashboards = await this.dashboardRepository.find({ where: { datasetId: In(datasetIds) } });
      const activeDatasetIds = new Set(activeDashboards.map((d) => d.datasetId));
      const blockingDatasets = dependentDatasets.filter((d) => activeDatasetIds.has(d.id));
      const orphanDatasets = dependentDatasets.filter((d) => !activeDatasetIds.has(d.id));
      for (const orphan of orphanDatasets) {
        await this.fieldMappingRepository.delete({ datasetId: orphan.id });
        await this.computedFieldRepository.delete({ datasetId: orphan.id });
        await this.datasetFieldRepository.delete({ datasetId: orphan.id });
        await this.ingestion.dropIngestedTables(orphan.id);
        await this.datasetRepository.remove(orphan);
      }
      if (blockingDatasets.length > 0) {
        const names = blockingDatasets.slice(0, 3).map((d) => d.datasetName).join(", ");
        const suffix = blockingDatasets.length > 3 ? " etc " + blockingDatasets.length + " items" : "";
        throw new BadRequestException("Data source still has linked datasets: " + names + suffix + ", please remove dependencies first");
      }
    }
    await this.dataSourceRepository.remove(entity);
    return { success: true, message: "����Դ��ɾ��" };
  }

  async testConnection(sourceId: string) {
    const source = await this.getDataSource(sourceId);
    const config = source.configJson as Record<string, unknown>;
    const srcType = source.sourceType?.toLowerCase();
    const user = (config.username as string) || "postgres";
    const password = (config.password as string) || "123456";
    const host = (config.host as string) || "localhost";
    const port = Number(config.port) || (srcType === "mysql" ? 3306 : 5432);
    const database = (config.database as string) || "sanqingqi_bi";
    if (srcType === "postgresql") {
      try {
        const client = new Client({ host, port, database, user, password, connectionTimeoutMillis: 5000 });
        await client.connect();
        const r = await client.query("SELECT table_name FROM information_schema.tables WHERE table_schema='public' ORDER BY table_name");
        const tables = r.rows.map((r: { table_name: string }) => r.table_name);
        await client.end();
        return { success: true, message: "���ӳɹ�", database, tables, tableCount: tables.length };
      } catch (e) { return { success: false, message: "Connection failed: " + (e instanceof Error ? e.message : String(e)) }; }
    }
    if (srcType === "mysql") {
      try {
        const mysql = require("mysql2/promise");
        const conn = await mysql.createConnection({ host, port, user, password, database, connectTimeout: 5000 });
        const [rows] = await conn.query("SELECT TABLE_NAME AS table_name FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() ORDER BY TABLE_NAME");
        const tables = (rows as Array<{ table_name: string }>).map((r) => r.table_name);
        await conn.end();
        return { success: true, message: "���ӳɹ�", database, tables, tableCount: tables.length };
      } catch (e) { return { success: false, message: "Connection failed: " + (e instanceof Error ? e.message : String(e)) }; }
    }
    return { success: false, message: `��֧�ֵ�����Դ��?? ${source.sourceType}` };
  }

  async syncDataSource(id: string, tableNames?: string[]) {
    const source = await this.getDataSource(id);

    // Prevent duplicate syncs
    const existingRunning = await this.syncTaskRepository.findOne({
      where: { sourceId: id, status: SyncTaskStatus.RUNNING },
    });
    if (existingRunning) {
      throw new ConflictException("A sync task is already running");
    }

    const task = this.syncTaskRepository.create({ sourceId: id, taskType: "sync", triggerType: "manual", status: SyncTaskStatus.RUNNING, startedAt: new Date(), progressMessage: "Starting..." });
    const savedTask = await this.syncTaskRepository.save(task);

    // Fire and forget: run sync in background, return task immediately for polling
    this.runSyncWork(id, tableNames, source, savedTask).catch((err: unknown) => {
      this.logger.error("Background sync failed", err instanceof Error ? err.message : "unknown");
    });

    return savedTask;
  }

  private async runSyncWork(
    id: string,
    tableNames: string[] | undefined,
    source: DataSourceEntity,
    savedTask: SyncTaskEntity,
  ) {

    try {
      const config = source.configJson as Record<string, unknown>;
      const srcType = source.sourceType?.toLowerCase();
      const user = (config.username as string) || "postgres";
      const password = (config.password as string) || "123456";
      const host = (config.host as string) || "localhost";
      const port = Number(config.port) || (srcType === "mysql" ? 3306 : 5432);
      const database = (config.database as string) || "sanqingqi_bi";
      const datasets = await this.datasetRepository.find({ where: { sourceId: id } });

      // Step 1: Schema discovery + data ingestion
      if (srcType === "postgresql") {
        const client = new Client({ host, port, database, user, password, connectionTimeoutMillis: 10000 });
        await client.connect();
        for (const dataset of datasets) {
          const tblResult = await client.query("SELECT table_name FROM information_schema.tables WHERE table_schema='public' ORDER BY table_name");
          let allTables = tblResult.rows.map((r: { table_name: string }) => r.table_name);
          const tables = tableNames && tableNames.length > 0 ? allTables.filter((t: string) => tableNames.includes(t)) : allTables;
          let sortNo = await this.getMaxSortNo(dataset.id);
          for (const tableName of tables) {
            // Schema discovery (columns)
            const colResult = await client.query("SELECT column_name, data_type FROM information_schema.columns WHERE table_schema='public' AND table_name=$1 ORDER BY ordinal_position", [tableName]);
            for (const col of colResult.rows) {
              const physicalName: string = col.column_name;
              const fieldType = this.mapPgType(col.data_type);
              const isNumeric = ["INTEGER", "DECIMAL", "FLOAT"].includes(fieldType);
              const existing = await this.datasetFieldRepository.findOne({ where: { datasetId: dataset.id, physicalFieldName: physicalName, sourceTableName: tableName } });
              if (!existing) {
                await this.datasetFieldRepository.save(this.datasetFieldRepository.create({ datasetId: dataset.id, physicalFieldName: physicalName, businessFieldCode: physicalName, businessFieldName: physicalName, fieldType, sourceTableName: tableName, isFilterable: true, isGroupable: !isNumeric, isAggregatable: isNumeric, defaultAggType: isNumeric ? "SUM" : null, isHidden: false, sortNo: ++sortNo, status: CommonStatus.ACTIVE }));
              }
            }
            // Data ingestion
            savedTask.progressMessage = "Ingesting " + tableName + "...";
            await this.syncTaskRepository.save(savedTask);
            try {
              const dropClient = new Client({ connectionString: process.env["DATABASE_URL"] });
              await dropClient.connect();
              const _it = this.ingestion.getIngestedTableName(dataset.id, tableName); try { await dropClient.query("TRUNCATE TABLE \"" + _it + "\"") } catch (_e) {}
              await dropClient.end();
              const result = await this.ingestion.ingestFromExternalPg(dataset.id, tableName, { host, port, user, password, database }, tableName);
              savedTask.progressMessage = tableName + ": " + result.rowCount + " rows ingested";
            } catch (ingestErr: unknown) {
              this.logger.error("Ingest failed for " + tableName + ": " + (ingestErr instanceof Error ? ingestErr.message : "unknown"));
              savedTask.progressMessage = tableName + ": ingest failed";
            }
            await this.syncTaskRepository.save(savedTask);
          }
        }
        await client.end();
      } else if (srcType === "mysql") {
        const mysql = require("mysql2/promise");
        const conn = await mysql.createConnection({ host, port, user, password, database, connectTimeout: 10000 });
        for (const dataset of datasets) {
          const [tblRows] = await conn.query("SELECT TABLE_NAME AS table_name FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() ORDER BY TABLE_NAME");
          let allTables = (tblRows as Array<{ table_name: string }>).map((r) => r.table_name);
          const tables = tableNames && tableNames.length > 0 ? allTables.filter((t: string) => tableNames.includes(t)) : allTables;
          let sortNo = await this.getMaxSortNo(dataset.id);
          const mysqlConfig = { host, port, user, password, database };
          for (const tableName of tables) {
            // Schema discovery (columns)
            const [colRows] = await conn.query("SELECT COLUMN_NAME AS column_name, DATA_TYPE AS data_type FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? ORDER BY ORDINAL_POSITION", [tableName]);
            for (const col of (colRows as Array<{ column_name: string; data_type: string }>)) {
              const physicalName = col.column_name;
              const fieldType = this.mapMySqlType(col.data_type);
              const isNumeric = ["INTEGER", "DECIMAL", "FLOAT"].includes(fieldType);
              const existing = await this.datasetFieldRepository.findOne({ where: { datasetId: dataset.id, physicalFieldName: physicalName, sourceTableName: tableName } });
              if (!existing) {
                await this.datasetFieldRepository.save(this.datasetFieldRepository.create({ datasetId: dataset.id, physicalFieldName: physicalName, businessFieldCode: physicalName, businessFieldName: physicalName, fieldType, sourceTableName: tableName, isFilterable: true, isGroupable: !isNumeric, isAggregatable: isNumeric, defaultAggType: isNumeric ? "SUM" : null, isHidden: false, sortNo: ++sortNo, status: CommonStatus.ACTIVE }));
              }
            }
            // Data ingestion
            savedTask.progressMessage = "Ingesting " + tableName + "...";
            await this.syncTaskRepository.save(savedTask);
            try {
              const dropClient = new Client({ connectionString: process.env["DATABASE_URL"] });
              await dropClient.connect();
              const _it = this.ingestion.getIngestedTableName(dataset.id, tableName); try { await dropClient.query("TRUNCATE TABLE \"" + _it + "\"") } catch (_e) {}
              await dropClient.end();
              const result = await this.ingestion.ingestFromMySql(dataset.id, tableName, mysqlConfig, tableName);
              savedTask.progressMessage = tableName + ": " + result.rowCount + " rows ingested";
            } catch (ingestErr: unknown) {
              this.logger.error("Ingest failed for " + tableName + ": " + (ingestErr instanceof Error ? ingestErr.message : "unknown"));
              savedTask.progressMessage = tableName + ": ingest failed";
            }
            await this.syncTaskRepository.save(savedTask);
          }
        }
        await conn.end();
      }

      savedTask.status = SyncTaskStatus.SUCCESS; savedTask.endedAt = new Date();
      savedTask.progressMessage = "Sync complete";
      await this.syncTaskRepository.save(savedTask);
      source.lastSyncAt = new Date(); await this.dataSourceRepository.save(source);
    } catch (syncErr: unknown) {
      savedTask.status = SyncTaskStatus.FAILED; savedTask.endedAt = new Date();
      savedTask.errorMessage = "Sync failed: " + (syncErr instanceof Error ? syncErr.message : "unknown");
      savedTask.progressMessage = "Sync failed";
      await this.syncTaskRepository.save(savedTask);
    }
    return savedTask;
  }

  private async getMaxSortNo(datasetId: string): Promise<number> {
    const fields = await this.datasetFieldRepository.find({ where: { datasetId }, order: { sortNo: "DESC" }, take: 1 });
    return fields.length > 0 ? fields[0].sortNo : 0;
  }

  // ========== Datasets CRUD ==========

  async getDatasets(query: QueryDatasetsDto) {
    const where: FindOptionsWhere<DatasetEntity> = {};
    if (query.keyword) (where as any).datasetName = Like(`%${query.keyword}%`);
    if (query.sourceId) (where as any).sourceId = query.sourceId;
    if (query.status) (where as any).status = query.status;
    const [list, total] = await this.datasetRepository.findAndCount({ where, order: { createdAt: "DESC" }, skip: (query.pageNo - 1) * query.pageSize, take: query.pageSize });
    return { list, total, pageNo: query.pageNo, pageSize: query.pageSize };
  }

  async filterUsableDashboardDatasets(list: DatasetEntity[]) {
    return list.filter((d) => d.status === DatasetStatus.ACTIVE);
  }

  async getDataset(id: string) {
    const entity = await this.datasetRepository.findOne({ where: { id } });
    if (!entity) throw new NotFoundException("Dataset not found");
    return entity;
  }

  async createDataset(payload: CreateDatasetDto) {
    const exists = await this.datasetRepository.findOne({ where: { datasetCode: payload.datasetCode } });
    if (exists) throw new ConflictException("Dataset code already exists");
    const entity = this.datasetRepository.create(payload);
    return this.datasetRepository.save(entity);
  }

  async updateDataset(id: string, payload: UpdateDatasetDto) {
    const entity = await this.getDataset(id);
    Object.assign(entity, { datasetName: payload.datasetName ?? entity.datasetName, description: payload.description ?? entity.description });
    return this.datasetRepository.save(entity);
  }

  async toggleDatasetStatus(id: string) {
    const entity = await this.getDataset(id);
    entity.status = entity.status === DatasetStatus.ACTIVE ? DatasetStatus.INACTIVE : DatasetStatus.ACTIVE;
    return this.datasetRepository.save(entity);
  }

  async deleteDataset(id: string) {
    const entity = await this.getDataset(id);
    await this.fieldMappingRepository.delete({ datasetId: id });
    await this.computedFieldRepository.delete({ datasetId: id });
    await this.datasetFieldRepository.delete({ datasetId: id });
    try { await this.ingestion.dropIngestedTables(id); } catch (e) {}
    return this.datasetRepository.remove(entity);
  }

  async cleanupOrphanDatasets() {
    const allDatasets = await this.datasetRepository.find();
    let cleaned = 0;
    for (const dataset of allDatasets) {
      const source = await this.dataSourceRepository.findOne({ where: { id: dataset.sourceId } });
      if (!source) {
        await this.fieldMappingRepository.delete({ datasetId: dataset.id });
        await this.computedFieldRepository.delete({ datasetId: dataset.id });
        await this.datasetFieldRepository.delete({ datasetId: dataset.id });
        await this.ingestion.dropIngestedTables(dataset.id);
        await this.datasetRepository.remove(dataset);
        cleaned++;
      }
    }
    return { cleaned };
  }

  // ========== Data Query (PG-based) ==========

  async previewDataset(id: string, tableName?: string) {
    const dataset = await this.getDataset(id);
    const fields = await this.datasetFieldRepository.find({ where: { datasetId: id }, order: { sortNo: "ASC", createdAt: "ASC" } });
    const tables = await this.getAvailableTables(dataset);
    const effectiveTable = tableName || tables[0];
    if (!effectiveTable) return { datasetId: id, datasetName: dataset.datasetName, fields, rows: [], tables: [], warning: null };
    let rows: Record<string, unknown>[] = [];
    const tableRowCounts: Record<string, number> = {};
    for (const t of tables) { tableRowCounts[t] = await this.ingestion.getRowCount(id, t); }
    try {
      const pgTable = this.ingestion.getIngestedTableName(id, effectiveTable);
      const client = new Client({ connectionString: process.env["DATABASE_URL"] });
      await client.connect();
      try { const result = await client.query(`SELECT * FROM "${pgTable}" LIMIT 100`); rows = result.rows.map((r: Record<string, unknown>) => r); } finally { await client.end(); }
    } catch { /* table may not exist yet */ }
    return { datasetId: id, datasetName: dataset.datasetName, fields, rows, tables, tableRowCounts, warning: null };
  }

  async queryDataset(datasetId: string, payload: DatasetQueryPayload) {
const dataset = await this.getDataset(datasetId);
    const tables = await this.getAvailableTables(dataset);
    const tableName = payload.tableName || tables[0];
    if (!tableName) return { datasetId, tableName: "", rows: [], total: 0 };
    const pgTable = this.ingestion.getIngestedTableName(datasetId, tableName);
    const dimensions = payload.dimensions ?? [];
    const measures = payload.measures ?? [];
    const filters = payload.filters ?? [];
    // Check if PG table exists; return empty if not yet ingested
    const tableExists = await this.ingestion.tableExists(datasetId, tableName);
    if (!tableExists) return { datasetId, tableName, rows: [], total: 0 };
    // Build WHERE clause from filters
    const whereParts: string[] = [];
    const whereParams: unknown[] = [];
    let paramIdx = 1;
    for (const f of filters) {
      if (f.value === undefined || f.value === null || f.value === "") continue;
      if (Array.isArray(f.value) && f.value.length === 2) {
        // Date range filter: field BETWEEN start AND end
        whereParts.push('"' + f.field + '"::date >= $' + paramIdx + '::date AND "' + f.field + '"::date <= $' + (paramIdx + 1) + '::date');
        whereParams.push(f.value[0], f.value[1]);
        paramIdx += 2;
      } else {
        // Text match filter: field ILIKE %value%
        whereParts.push('"' + f.field + '" ILIKE $' + paramIdx);
        whereParams.push("%" + String(f.value) + "%");
        paramIdx++;
      }
    }
    const whereClause = whereParts.length > 0 ? " WHERE " + whereParts.join(" AND ") : "";
    const client = new Client({ connectionString: process.env["DATABASE_URL"] });
    await client.connect();
    try {
      if (dimensions.length === 0 && measures.length === 0) {
        const limit = Math.min(payload.limit || 500, 2000);
        const result = await client.query(`SELECT * FROM "${pgTable}"${whereClause} LIMIT ${limit}`, whereParams);
        const rows = result.rows.map((r: Record<string, unknown>) => r);
        return { datasetId, tableName, rows, total: rows.length };
      }
      if (dimensions.length === 0) {
        const aggExprs = measures.map((m) => {
          const aggFn = (m.aggregation || "SUM").toUpperCase();
          const alias = m.alias || `${aggFn}_${m.field}`;
          if (aggFn === "COUNT") return `COUNT(*) AS "${alias}"`;
          return `${aggFn}("${m.field}") AS "${alias}"`;
        });
        const sql = `SELECT ${aggExprs.join(", ")} FROM "${pgTable}"${whereClause}`;
        const result = await client.query(sql, whereParams);
        return { datasetId, tableName, rows: result.rows, total: result.rows.length };
      }
      const dimCols = dimensions.map((d) => `"${d}"`);
      const aggExprs = measures.map((m) => {
        const aggFn = (m.aggregation || "SUM").toUpperCase();
        const alias = m.alias || m.field;
        if (aggFn === "COUNT") return `COUNT(*) AS "${alias}"`;
        return `${aggFn}("${m.field}") AS "${alias}"`;
      });
const selectCols = [...dimCols, ...aggExprs].join(", ");
      const groupBy = dimCols.join(", ");
      const sql = `SELECT ${selectCols} FROM "${pgTable}"${whereClause} GROUP BY ${groupBy} ORDER BY ${groupBy}`;
const result = await client.query(sql, whereParams);
      return { datasetId, tableName, rows: result.rows, total: result.rows.length };
    } finally { await client.end(); }
  }

  async getDatasetFields(datasetId: string) {
    await this.getDataset(datasetId);
    return this.datasetFieldRepository.find({ where: { datasetId }, order: { sortNo: "ASC", createdAt: "ASC" } });
  }

  async getDatasetStats(datasetId: string, tableName?: string) {
    const dataset = await this.getDataset(datasetId);
    const tables = await this.getAvailableTables(dataset);
    const effectiveTable = tableName || tables[0];
    if (!effectiveTable) return { datasetId, rowCount: 0, dateRange: null };
    const rowCount = await this.ingestion.getRowCount(datasetId, effectiveTable);
    let dateRange: { min: string; max: string } | null = null;
    try {
      const pgTable = this.ingestion.getIngestedTableName(datasetId, effectiveTable);
      const client = new Client({ connectionString: process.env["DATABASE_URL"] });
      await client.connect();
      try {
        const colResult = await client.query(`SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1 AND data_type IN ('timestamp without time zone', 'timestamp with time zone', 'date') LIMIT 1`, [pgTable]);
        if (colResult.rows.length > 0) {
          const dateCol = colResult.rows[0].column_name;
          const rangeResult = await client.query(`SELECT MIN("${dateCol}") AS min_val, MAX("${dateCol}") AS max_val FROM "${pgTable}"`);
          if (rangeResult.rows[0]?.min_val) { dateRange = { min: String(rangeResult.rows[0].min_val), max: String(rangeResult.rows[0].max_val) }; }
        }
      } finally { await client.end(); }
    } catch { /* ignore */ }
    return { datasetId, rowCount, dateRange };
  }

  async getFullData(datasetId: string, tableName?: string, page = 1, pageSize = 500) {
    const dataset = await this.getDataset(datasetId);
    const tables = await this.getAvailableTables(dataset);
    const effectiveTable = tableName || tables[0];
    if (!effectiveTable) return { datasetId, tableName: "", rows: [], total: 0, page, pageSize };
    const pgTable = this.ingestion.getIngestedTableName(datasetId, effectiveTable);
    const client = new Client({ connectionString: process.env["DATABASE_URL"] });
    await client.connect();
    try {
      const countResult = await client.query(`SELECT COUNT(*) AS cnt FROM "${pgTable}"`);
      const total = parseInt(countResult.rows[0]?.cnt ?? "0", 10);
      const offset = (page - 1) * pageSize;
      const dataResult = await client.query(`SELECT * FROM "${pgTable}" LIMIT ${pageSize} OFFSET ${offset}`);
      const rows = dataResult.rows.map((r: Record<string, unknown>) => r);
      return { datasetId, tableName: effectiveTable, rows, total, page, pageSize };
    } finally { await client.end(); }
  }

  // ========== Dataset Fields ==========

  async updateDatasetFields(datasetId: string, payload: UpdateDatasetFieldsDto) {
    await this.getDataset(datasetId);
    const updated: DatasetFieldEntity[] = [];
    for (const field of payload.fields) {
      const entity = await this.datasetFieldRepository.findOne({ where: { id: field.fieldId, datasetId } });
      if (!entity) continue;
      Object.assign(entity, {
        businessFieldCode: field.businessFieldCode ?? entity.businessFieldCode,
        businessFieldName: field.businessFieldName ?? entity.businessFieldName,
        fieldType: field.fieldType ?? entity.fieldType,
        isFilterable: field.isFilterable ?? entity.isFilterable,
        isGroupable: field.isGroupable ?? entity.isGroupable,
        isAggregatable: field.isAggregatable ?? entity.isAggregatable,
        defaultAggType: field.defaultAggType ?? entity.defaultAggType,
        isHidden: field.isHidden ?? entity.isHidden,
      });
      updated.push(await this.datasetFieldRepository.save(entity));
    }
    return updated;
  }

  // ========== Field Mappings ==========

  async getFieldMappings(datasetId: string) {
    await this.getDataset(datasetId);
    return this.fieldMappingRepository.find({ where: { datasetId }, order: { createdAt: "ASC" } });
  }

  async updateFieldMappings(datasetId: string, payload: UpdateFieldMappingsDto) {
    await this.getDataset(datasetId);
    await this.fieldMappingRepository.delete({ datasetId });
    const entities = payload.fields.map((item) => this.fieldMappingRepository.create({ datasetId, physicalFieldName: item.physicalFieldName, standardFieldCode: item.standardFieldCode, standardFieldName: item.standardFieldName, mappingNote: item.mappingNote ?? null }));
    return this.fieldMappingRepository.save(entities);
  }

  // ========== Computed Fields ==========

  async getComputedFields(datasetId: string) {
    await this.getDataset(datasetId);
    return this.computedFieldRepository.find({ where: { datasetId }, order: { createdAt: "DESC" } });
  }

  async createComputedField(datasetId: string, payload: CreateComputedFieldDto) {
    await this.getDataset(datasetId);
    const exists = await this.computedFieldRepository.findOne({ where: { datasetId, fieldCode: payload.fieldCode } });
    if (exists) throw new ConflictException("Computed field code already exists");
    this.validateFormula(payload.formulaExpr);
    const entity = this.computedFieldRepository.create({ datasetId, fieldCode: payload.fieldCode, fieldName: payload.fieldName, formulaExpr: payload.formulaExpr, returnType: payload.returnType, description: payload.description ?? null });
    return this.computedFieldRepository.save(entity);
  }

  async updateComputedField(id: string, payload: UpdateComputedFieldDto) {
    const entity = await this.computedFieldRepository.findOne({ where: { id } });
    if (!entity) throw new NotFoundException("Computed field not found");
    if (payload.formulaExpr) this.validateFormula(payload.formulaExpr);
    Object.assign(entity, { fieldCode: payload.fieldCode ?? entity.fieldCode, fieldName: payload.fieldName ?? entity.fieldName, formulaExpr: payload.formulaExpr ?? entity.formulaExpr, returnType: payload.returnType ?? entity.returnType, description: payload.description ?? entity.description });
    return this.computedFieldRepository.save(entity);
  }

  async deleteComputedField(id: string) {
    const entity = await this.computedFieldRepository.findOne({ where: { id } });
    if (!entity) throw new NotFoundException("Computed field not found");
    return this.computedFieldRepository.remove(entity);
  }

  async validateComputedField(payload: ValidateComputedFieldDto) {
    this.validateFormula(payload.formulaExpr);
    return { valid: true, message: "��ʽ�﷨��ȷ" };
  }

  // ========== Sync Tasks ==========

  async getSyncTasks() { return this.syncTaskRepository.find({ order: { createdAt: "DESC" }, take: 100 }); }
  async getSyncTask(id: string) {
    const entity = await this.syncTaskRepository.findOne({ where: { id } });
    if (!entity) throw new NotFoundException("Sync task not found");
    return entity;
  }

  // ========== Private Helpers ==========

  private async getAvailableTables(dataset: DatasetEntity): Promise<string[]> {
    const fields = await this.datasetFieldRepository.find({ where: { datasetId: dataset.id }, select: { sourceTableName: true } });
    const tableNames = [...new Set(fields.map((f) => f.sourceTableName).filter(Boolean))] as string[];
    if (tableNames.length === 0) {
      const source = await this.dataSourceRepository.findOne({ where: { id: dataset.sourceId } });
      if (source) {
        const config = source.configJson as Record<string, unknown>;
        const sheets = (config.sheets as Array<{ sheetName: string }>) ?? [];
        return sheets.map((s) => s.sheetName);
      }
    }
    return tableNames;
  }

  private async ensureFileDataset(source: DataSourceEntity, sheets: ParsedFileSheet[]) {
    const datasetCode = `${source.sourceCode}_dataset`;
    let dataset = await this.datasetRepository.findOne({ where: { datasetCode } });
    if (!dataset) {
      dataset = this.datasetRepository.create({ datasetCode, datasetName: source.sourceName, sourceId: source.id, description: `Auto-created from ${source.sourceName}`, status: DatasetStatus.ACTIVE, latestDataAt: new Date() });
      dataset = await this.datasetRepository.save(dataset);
    } else {
      dataset.status = DatasetStatus.ACTIVE; dataset.latestDataAt = new Date();
      dataset = await this.datasetRepository.save(dataset);
    }
    let sortNo = 1;
    for (const sheet of sheets) {
      for (const column of sheet.columns) {
        const fieldType = this.mapFileType(column.type);
        const isNumeric = ["INTEGER", "DECIMAL", "FLOAT"].includes(fieldType);
        const exists = await this.datasetFieldRepository.findOne({ where: { datasetId: dataset.id, physicalFieldName: column.name, sourceTableName: sheet.sheetName } });
        if (exists) continue;
        const field = this.datasetFieldRepository.create({ datasetId: dataset.id, physicalFieldName: column.name, businessFieldCode: column.name, businessFieldName: column.name, fieldType, sourceTableName: sheet.sheetName, isFilterable: true, isGroupable: !isNumeric, isAggregatable: isNumeric, defaultAggType: isNumeric ? "SUM" : null, isHidden: false, sortNo, status: CommonStatus.ACTIVE });
        await this.datasetFieldRepository.save(field);
        sortNo++;
      }
    }
  }

  private inferFileFieldType(value: unknown): string {
    if (typeof value === "number") return Number.isInteger(value) ? "integer" : "number";
    if (typeof value === "boolean") return "boolean";
    if (value instanceof Date) return "date";
    const text = String(value ?? "");
    if (/^\d{4}-\d{1,2}-\d{1,2}/.test(text)) return "date";
    return "string";
  }

  private mapFileType(type: string): string {
    const normalized = type.toLowerCase();
    if (normalized === "integer") return "INTEGER";
    if (normalized === "number") return "DECIMAL";
    if (normalized === "boolean") return "BOOLEAN";
    if (normalized === "date") return "DATETIME";
    return "STRING";
  }

  private mapPgType(pgType: string): string {
    const t = pgType.toLowerCase();
    if (t.includes("int") || t.includes("serial")) return "INTEGER";
    if (t.includes("numeric") || t.includes("decimal") || t.includes("float") || t.includes("double") || t.includes("real") || t.includes("money")) return "DECIMAL";
    if (t.includes("bool")) return "BOOLEAN";
    if (t.includes("date") || t.includes("time") || t.includes("timestamp")) return "DATETIME";
    return "STRING";
  }

  private mapMySqlType(mysqlType: string): string {
    const t = mysqlType.toLowerCase();
    if (t.includes("int") || t.includes("serial")) return "INTEGER";
    if (t.includes("decimal") || t.includes("numeric") || t.includes("float") || t.includes("double") || t.includes("real")) return "DECIMAL";
    if (t.includes("bool") || t.includes("tinyint(1)")) return "BOOLEAN";
    if (t.includes("date") || t.includes("time") || t.includes("timestamp")) return "DATETIME";
    return "STRING";
  }

  private validateFormula(formula: string) {
    if (!formula || formula.trim().length === 0) throw new BadRequestException("Formula cannot be empty");
    if (formula.includes(";") || formula.includes("DROP") || formula.includes("DELETE")) throw new BadRequestException("��ʽ��������ȫ��");
  }

  async onModuleInit() {
    // Legacy data migration deferred
  }
}