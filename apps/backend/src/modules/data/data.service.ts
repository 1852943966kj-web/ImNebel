import {
  Optional,
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleInit,
  ServiceUnavailableException,
} from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import * as fs from "fs";
import * as path from "path";
import { Client } from "pg";
import { DataSource, FindOptionsWhere, In, Like, Repository } from "typeorm";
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
  DataSyncLogEntity,
  OperationLogEntity,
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
import { PermissionResolverService } from "../permission/permission-resolver.service";
import { isAiHtmlAccessContext } from "../permission/permission-access-context";
import { PermissionService } from "../permission/permission.service";
import {
  assertFieldReferencesAllowed,
  buildFieldPermissionPolicy,
  fieldDescriptorIdentifiers,
  FieldPermissionPolicy,
  FieldPermissionReference,
  isFieldHidden,
  normalizeFieldIdentifier,
  readablePhysicalFields,
} from "../permission/field-permission-policy";
import { assertSafeExpression } from "../../common/utils/expression-safety";
import { DashboardRevisionService } from "../dashboard-revision/dashboard-revision.service";
import type { StagedIngestion } from "./ingestion.service";
import {
  SecretPlaintextError,
  SecretProtectionService,
} from "../security/secret-protection/secret-protection.service";
import {
  collectPlaintextSecretValues,
  hasProtectedOrSensitiveValues,
  isSecretEnvelope,
  isSensitivePropertyName,
  REDACTED_SECRET_VALUE,
  redactSensitiveText,
  redactSensitiveValues,
} from "../security/secret-protection/secret-protection.types";
import { AuditWriterService } from "../audit/audit-writer.service";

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

type ParsedFileSheetWithRows = ParsedFileSheet & {
  rows: Record<string, unknown>[];
};

type DatasetQueryPayload = {
  tableName?: string;
  dimensions?: string[];
  measures?: Array<{
    field: string;
    aggregation?: string;
    alias?: string;
    metricKind?: string;
    numeratorField?: string;
    denominatorField?: string;
    numeratorAggregation?: string;
    denominatorAggregation?: string;
    ratioMultiplier?: number;
    unit?: string;
    unitSuffix?: string;
  }>;
  fields?: string[];
  filters?: Array<{
    field: string;
    value: unknown;
  }>;
  orderBy?: Array<{
    field: string;
    direction?: string;
  }>;
  limit?: number;
  userId?: string;
  simulateUserId?: string;
  dashboardId?: string;
  chartId?: string;
  accessContext?: string;
};

type DatasetPreviewOptions = {
  previewMode?: string;
  pageNo?: number;
  pageSize?: number;
  userId?: string;
};

type DatasetFieldPermissionContext = {
  resolved: {
    hiddenFields?: string[];
    maskRules?: Array<{ fieldCode: string; maskPattern?: string | null }>;
  };
  policy: FieldPermissionPolicy;
};

type DatabaseConnectionConfig = {
  host: string;
  port: number;
  database: string;
  user: string;
  password: string;
};

type DatasetFieldRepository = Pick<
  Repository<DatasetFieldEntity>,
  "create" | "find" | "findOne" | "save"
>;

type DatasetRepository = Pick<
  Repository<DatasetEntity>,
  "create" | "findOne" | "save"
>;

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
    private readonly permissionResolverService?: PermissionResolverService,
    private readonly permissionService?: PermissionService,
    @Optional()
    @InjectRepository(DataSyncLogEntity)
    private readonly dataSyncLogRepository?: Repository<DataSyncLogEntity>,
    @Optional()
    @InjectRepository(OperationLogEntity)
    private readonly operationLogRepository?: Repository<OperationLogEntity>,
    @Optional()
    private readonly dataSource?: DataSource,
    @Optional()
    private readonly dashboardRevisionService?: DashboardRevisionService,
    @Optional()
    private readonly secretProtectionService?: SecretProtectionService,
    @Optional()
    private readonly auditWriterService?: AuditWriterService,
  ) {}

  private readonly logger = new Logger(DataService.name);

  private async getDataSourceEntity(id: string) {
    const entity = await this.dataSourceRepository.findOne({ where: { id } });
    if (!entity) throw new NotFoundException("Data source not found");
    return entity;
  }

  private toSafeDataSource<T extends DataSourceEntity>(entity: T) {
    return {
      ...(entity as T),
      configJson: redactSensitiveValues(entity.configJson),
    };
  }

  private mergeDataSourceConfig(
    currentConfig: Record<string, unknown> | null | undefined,
    nextConfig: Record<string, unknown>,
  ) {
    return this.preserveRedactedSecrets(currentConfig ?? {}, nextConfig) as Record<string, unknown>;
  }

  private assertLegacyPlaintextSecretsReplaced(currentValue: unknown, nextValue: unknown): void {
    if (Array.isArray(currentValue)) {
      const nextItems = Array.isArray(nextValue) ? nextValue : [];
      currentValue.forEach((item, index) => this.assertLegacyPlaintextSecretsReplaced(item, nextItems[index]));
      return;
    }
    if (!currentValue || typeof currentValue !== "object" || currentValue instanceof Date || isSecretEnvelope(currentValue)) {
      return;
    }

    const currentRecord = currentValue as Record<string, unknown>;
    const nextRecord = nextValue && typeof nextValue === "object" && !Array.isArray(nextValue)
      ? nextValue as Record<string, unknown>
      : {};
    for (const [key, item] of Object.entries(currentRecord)) {
      const hasNext = Object.prototype.hasOwnProperty.call(nextRecord, key);
      const replacement = hasNext ? nextRecord[key] : undefined;
      if (isSensitivePropertyName(key) && this.isNonEmptySecretValue(item) && !isSecretEnvelope(item)) {
        if (!hasNext || replacement === REDACTED_SECRET_VALUE || !this.isNonEmptySecretValue(replacement)) {
          throw new SecretPlaintextError();
        }
        continue;
      }
      this.assertLegacyPlaintextSecretsReplaced(item, replacement);
    }
  }

  private isNonEmptySecretValue(value: unknown): boolean {
    if (value === undefined || value === null || value === "") return false;
    if (Array.isArray(value)) return value.length > 0;
    if (typeof value === "object" && !isSecretEnvelope(value)) return Object.keys(value as object).length > 0;
    return true;
  }

  private async protectDataSourceConfig(
    config: Record<string, unknown>,
    sourceIdentity: string,
  ): Promise<Record<string, unknown>> {
    if (!hasProtectedOrSensitiveValues(config)) return config;
    return this.requireSecretProtectionService().protectSensitiveValues(config, {
      scope: this.dataSourceSecretScope(sourceIdentity),
    });
  }

  private async revealDataSourceConfig(source: DataSourceEntity): Promise<Record<string, unknown>> {
    const config = source.configJson as Record<string, unknown>;
    if (!hasProtectedOrSensitiveValues(config)) return config;
    return this.requireSecretProtectionService().revealSensitiveValues(config, {
      scope: this.dataSourceSecretScope(source.sourceCode || source.id),
    });
  }

  private requireSecretProtectionService(): SecretProtectionService {
    if (!this.secretProtectionService) {
      throw new ServiceUnavailableException('密钥加密服务不可用');
    }
    return this.secretProtectionService;
  }

  private dataSourceSecretScope(sourceIdentity: string): string {
    const identity = String(sourceIdentity || '').trim();
    if (!identity) throw new ServiceUnavailableException('数据源密钥作用域不可用');
    return `data-source:${identity}`;
  }

  private safeErrorMessage(error: unknown, config?: Record<string, unknown>): string {
    const message = error instanceof Error ? error.message : String(error ?? 'unknown');
    const exactSecrets = config ? collectPlaintextSecretValues(config) : [];
    return redactSensitiveText(message, exactSecrets);
  }

  private preserveRedactedSecrets(currentValue: unknown, nextValue: unknown): unknown {
    if (Array.isArray(nextValue)) {
      return nextValue.map((item, index) => this.preserveRedactedSecrets((currentValue as unknown[])?.[index], item));
    }
    if (!nextValue || typeof nextValue !== "object") {
      return nextValue;
    }

    const currentRecord = currentValue && typeof currentValue === "object" && !Array.isArray(currentValue)
      ? currentValue as Record<string, unknown>
      : {};
    const nextRecord = nextValue as Record<string, unknown>;
    return Object.fromEntries(
      [...new Set([...Object.keys(currentRecord), ...Object.keys(nextRecord)])].map((key) => {
        if (!Object.prototype.hasOwnProperty.call(nextRecord, key)) return [key, currentRecord[key]];
        const item = nextRecord[key];
        const currentItem =
          currentRecord[key];
        if (isSensitivePropertyName(key) && item === REDACTED_SECRET_VALUE) {
          return [key, currentItem];
        }
        return [key, this.preserveRedactedSecrets(currentItem, item)];
      }),
    );
  }

  private normalizeSourceType(value: unknown): string | undefined {
    const text = String(value ?? "").trim().toLowerCase();
    return text || undefined;
  }

  private normalizeOptionalMode(value: unknown, fallback: string): string {
    const text = String(value ?? "").trim();
    if (!text || ["undefined", "null"].includes(text.toLowerCase())) return fallback;
    return text;
  }

  private validateDataSourceConfig(sourceType: string, config: Record<string, unknown>) {
    const srcType = this.normalizeSourceType(sourceType);
    if (!this.isDatabaseSourceType(srcType)) return config;
    this.requireDatabaseConnectionConfig(srcType, config);
    return config;
  }

  private requireDatabaseConnectionConfig(
    srcType: string | undefined,
    config: Record<string, unknown>,
  ): DatabaseConnectionConfig {
    const host = this.requiredString(config.host);
    const database = this.requiredString(config.database);
    const user = this.requiredString(config.username ?? config.user);
    const portValue = config.port;
    const port = typeof portValue === "number" ? portValue : Number(this.requiredString(portValue));
    const missing: string[] = [];
    if (!host) missing.push("host");
    if (!Number.isInteger(port) || port <= 0) missing.push("port");
    if (!database) missing.push("database");
    if (!user) missing.push("username");
    if (missing.length) {
      throw new BadRequestException(`缺少数据库连接配置: ${missing.join(", ")}`);
    }

    return {
      host,
      port,
      database,
      user,
      password: this.optionalString(config.password) ?? "",
    };
  }

  private requiredString(value: unknown) {
    return typeof value === "string" ? value.trim() : value === undefined || value === null ? "" : String(value).trim();
  }

  private optionalString(value: unknown) {
    const trimmed = this.requiredString(value);
    return trimmed || undefined;
  }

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
    return { list: list.map((item) => this.toSafeDataSource(item)), total, pageNo: query.pageNo, pageSize: query.pageSize };
  }

  async getDataSource(id: string) {
    return this.toSafeDataSource(await this.getDataSourceEntity(id));
  }

  async createDataSource(payload: CreateDataSourceDto, operatorUserId?: string) {
    const exists = await this.dataSourceRepository.findOne({ where: { sourceCode: payload.sourceCode } });
    if (exists) throw new ConflictException("Source code already exists");
    const validatedConfig = this.validateDataSourceConfig(payload.sourceType, payload.config);
    const configJson = await this.protectDataSourceConfig(validatedConfig, payload.sourceCode);
    const entity = this.dataSourceRepository.create({
      sourceCode: payload.sourceCode, sourceName: payload.sourceName,
      sourceType: payload.sourceType, connectionMode: payload.connectionMode,
      configJson, syncMode: payload.syncMode ?? "manual",
    });
    const saved = await this.dataSourceRepository.save(entity);
    await this.writeOperationLog(operatorUserId, "data-source", "create", "data_source", saved.id, saved.sourceName, {
      sourceCode: saved.sourceCode,
      sourceType: saved.sourceType,
    });
    return this.toSafeDataSource(saved);
  }

  async createDataSourceWithFile(payload: {
    sourceCode: string; sourceName: string; sourceType: string;
    connectionMode: string; syncMode: string;
    filePath: string; fileName: string; fileSize: number;
  }, operatorUserId?: string) {
    const exists = await this.dataSourceRepository.findOne({ where: { sourceCode: payload.sourceCode } });
    if (exists) throw new ConflictException("Source code already exists");
    try {
      this.validateUploadedFile(payload.filePath, payload.fileName);
    } catch (error) {
      this.removeManagedUploadedFile(payload.filePath);
      throw error;
    }
    let parsedSheets: ParsedFileSheetWithRows[] = [];
    try {
      parsedSheets = this.parseFileSheets(payload.filePath);
    } catch (parseErr: unknown) {
      this.removeManagedUploadedFile(payload.filePath);
      const message = parseErr instanceof Error ? parseErr.message : String(parseErr);
      throw new BadRequestException(`文件解析失败: ${message}`);
    }
    if (parsedSheets.length === 0) {
      this.removeManagedUploadedFile(payload.filePath);
      throw new BadRequestException("文件没有可用工作表或数据列");
    }
    const sheets = this.stripSheetRows(parsedSheets);
    const connectionMode = this.normalizeOptionalMode(payload.connectionMode, "file");
    const syncMode = this.normalizeOptionalMode(payload.syncMode, "manual");
    const entity = this.dataSourceRepository.create({
      sourceCode: payload.sourceCode, sourceName: payload.sourceName,
      sourceType: payload.sourceType, connectionMode,
      configJson: {
        filePath: payload.filePath, fileName: this.repairMojibake(payload.fileName), fileSize: payload.fileSize,
        sheets: sheets.map((s) => ({ sheetName: s.sheetName, rowCount: s.rowCount, columns: s.columns })),
        parseStatus: sheets.length > 0 ? "success" : "warning",
        parseMessage: sheets.length > 0 ? "Parsed " + sheets.length + " sheets" : "Failed to parse",
      },
      syncMode,
    });
    const savedSource = await this.dataSourceRepository.save(entity);
    await this.writeOperationLog(operatorUserId, "data-source", "create", "data_source", savedSource.id, savedSource.sourceName, {
      sourceCode: savedSource.sourceCode,
      sourceType: savedSource.sourceType,
      fileName: this.repairMojibake(payload.fileName),
    });
    if (sheets.length > 0) {
      const dataset = await this.ensureFileDataset(savedSource, sheets);
      await this.refreshExcelDatasetContent(savedSource, dataset, undefined, parsedSheets);
    }
    return savedSource;
  }

  async replaceDataSourceFile(id: string, payload: {
    sourceName?: string;
    connectionMode?: string;
    syncMode?: string;
    filePath: string;
    fileName: string;
    fileSize: number;
  }, operatorUserId?: string) {
    let replacementCommitted = false;
    try {
      const entity = await this.getDataSourceEntity(id);
      if (!this.isFileSourceType(entity.sourceType)) {
        throw new BadRequestException("仅文件数据源支持替换源文件");
      }
      this.validateUploadedFile(payload.filePath, payload.fileName);

      let parsedSheets: ParsedFileSheetWithRows[];
      try {
        parsedSheets = this.parseFileSheets(payload.filePath);
      } catch (parseErr: unknown) {
        const message = parseErr instanceof Error ? parseErr.message : String(parseErr);
        throw new BadRequestException(`文件解析失败: ${message}`);
      }
      if (parsedSheets.length === 0) {
        throw new BadRequestException("文件没有可用工作表或数据列");
      }

      const currentConfig = entity.configJson as Record<string, unknown>;
      parsedSheets = this.resolveUnknownFileColumnTypes(currentConfig, parsedSheets);
      this.assertCompatibleFileReplacement(currentConfig, parsedSheets);
      const sheets = this.stripSheetRows(parsedSheets);
      const linkedDatasets = await this.datasetRepository.find({ where: { sourceId: id } });
      const nextSource = {
        ...entity,
        sourceName: this.optionalString(payload.sourceName) ?? entity.sourceName,
        connectionMode: this.normalizeOptionalMode(payload.connectionMode, entity.connectionMode || "file"),
        syncMode: this.normalizeOptionalMode(payload.syncMode, entity.syncMode || "manual"),
        configJson: this.fileSourceConfig(payload, sheets),
        lastSyncAt: new Date(),
      } as DataSourceEntity;
      const savedSource = await this.commitExcelReplacement(nextSource, linkedDatasets, parsedSheets);
      replacementCommitted = true;
      this.removeManagedUploadedFile((entity.configJson as Record<string, unknown>).filePath, payload.filePath);
      try {
        await this.writeOperationLog(operatorUserId, "data-source", "update", "data_source", savedSource.id, savedSource.sourceName, {
          sourceCode: savedSource.sourceCode,
          sourceType: savedSource.sourceType,
          fileName: this.repairMojibake(payload.fileName),
        });
      } catch (error) {
        this.logger.warn(`Excel 数据源已替换，但操作日志写入失败: ${this.safeErrorMessage(error)}`);
      }
      return this.toSafeDataSource(savedSource);
    } catch (error) {
      if (!replacementCommitted) this.removeManagedUploadedFile(payload.filePath);
      throw error;
    }
  }

  async updateDataSource(id: string, payload: UpdateDataSourceDto, operatorUserId?: string) {
    const entity = await this.getDataSourceEntity(id);
    const sourceType = payload.sourceType ?? entity.sourceType;
    let storedConfig = entity.configJson;
    if (payload.config) {
      const currentConfig = entity.configJson as Record<string, unknown>;
      this.assertLegacyPlaintextSecretsReplaced(currentConfig, payload.config);
      const configJson = this.mergeDataSourceConfig(currentConfig, payload.config);
      const validatedConfig = this.validateDataSourceConfig(sourceType, configJson);
      storedConfig = await this.protectDataSourceConfig(validatedConfig, entity.sourceCode || entity.id);
    } else if (payload.sourceType && payload.sourceType !== entity.sourceType) {
      this.validateDataSourceConfig(sourceType, entity.configJson as Record<string, unknown>);
    }
    Object.assign(entity, {
      sourceName: payload.sourceName ?? entity.sourceName,
      sourceType,
      connectionMode: payload.connectionMode ?? entity.connectionMode,
      configJson: storedConfig,
      syncMode: payload.syncMode ?? entity.syncMode,
    });
    const saved = await this.dataSourceRepository.save(entity);
    await this.writeOperationLog(operatorUserId, "data-source", "update", "data_source", saved.id, saved.sourceName, {
      sourceCode: saved.sourceCode,
      sourceType: saved.sourceType,
    });
    return this.toSafeDataSource(saved);
  }

  async toggleDataSourceStatus(id: string) {
    const entity = await this.getDataSourceEntity(id);
    entity.status = entity.status === CommonStatus.ACTIVE ? CommonStatus.INACTIVE : CommonStatus.ACTIVE;
    return this.toSafeDataSource(await this.dataSourceRepository.save(entity));
  }

  async deleteDataSource(id: string, operatorUserId?: string) {
    const entity = await this.getDataSourceEntity(id);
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
    await this.writeOperationLog(operatorUserId, "data-source", "delete", "data_source", entity.id, entity.sourceName, {
      sourceCode: entity.sourceCode,
      sourceType: entity.sourceType,
    });
    return { success: true, message: "数据源已删除" };
  }

  async testConnection(sourceId: string) {
    const source = await this.getDataSourceEntity(sourceId);
    let config: Record<string, unknown>;
    try {
      config = await this.revealDataSourceConfig(source);
    } catch (error) {
      return { success: false, message: this.safeErrorMessage(error) };
    }
    const srcType = this.normalizeSourceType(source.sourceType);
    if (this.isFileSourceType(srcType)) {
      const fileName = this.displayFileName(config, source);
      const filePath = this.optionalString(config.filePath);
      const resolvedFilePath = this.resolveUploadedFilePath(filePath);
      if (!resolvedFilePath) {
        return {
          success: false,
          message: `Excel 源文件不存在，请重新上传：${fileName}`,
          database: fileName,
          tables: [],
          tableCount: 0,
        };
      }
      let sheets: ParsedFileSheet[];
      try {
        sheets = this.stripSheetRows(this.parseFileSheets(resolvedFilePath));
      } catch (error) {
        return {
          success: false,
          message: `Excel 文件解析失败：${this.safeErrorMessage(error)}`,
          database: fileName,
          tables: [],
          tableCount: 0,
        };
      }
      if (sheets.length === 0) {
        return { success: false, message: "Excel 文件尚未解析到可用工作表", database: this.displayFileName(config, source), tables: [], tableCount: 0 };
      }
      return {
        success: true,
        message: "Excel 文件已解析",
        database: this.displayFileName(config, source),
        tables: sheets.map((sheet) => sheet.sheetName),
        tableCount: sheets.length,
      };
    }
    if (!this.isDatabaseSourceType(srcType)) {
      return { success: false, message: `不支持的数据源类型：${source.sourceType}` };
    }

    let connectionConfig: DatabaseConnectionConfig;
    try {
      connectionConfig = this.requireDatabaseConnectionConfig(srcType, config);
    } catch (error) {
      return { success: false, message: error instanceof Error ? error.message : "缺少数据库连接配置" };
    }
    const { host, port, database, user, password } = connectionConfig;
    if (srcType === "postgresql") {
      try {
        const client = new Client({ host, port, database, user, password, connectionTimeoutMillis: 5000 });
        await client.connect();
        const r = await client.query("SELECT table_name FROM information_schema.tables WHERE table_schema='public' ORDER BY table_name");
        const tables = r.rows.map((r: { table_name: string }) => r.table_name);
        await client.end();
        return { success: true, message: "连接成功", database, tables, tableCount: tables.length };
      } catch (e) { return { success: false, message: "Connection failed: " + this.safeErrorMessage(e, config) }; }
    }
    if (srcType === "mysql") {
      try {
        const mysql = require("mysql2/promise");
        const conn = await mysql.createConnection({ host, port, user, password, database, connectTimeout: 5000 });
        const [rows] = await conn.query("SELECT TABLE_NAME AS table_name FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() ORDER BY TABLE_NAME");
        const tables = (rows as Array<{ table_name: string }>).map((r) => r.table_name);
        await conn.end();
        return { success: true, message: "连接成功", database, tables, tableCount: tables.length };
      } catch (e) { return { success: false, message: "Connection failed: " + this.safeErrorMessage(e, config) }; }
    }
    return { success: false, message: `不支持的数据源类型：${source.sourceType}` };
  }

  async syncDataSource(id: string, tableNames?: string[], operatorUserId?: string) {
    const source = await this.getDataSourceEntity(id);

    // Prevent duplicate syncs
    const existingRunning = await this.syncTaskRepository.findOne({
      where: { sourceId: id, status: SyncTaskStatus.RUNNING },
    });
    if (existingRunning) {
      throw new ConflictException("A sync task is already running");
    }

    const task = this.syncTaskRepository.create({ sourceId: id, taskType: "sync", triggerType: "manual", operatorUserId: this.normalizeOperatorUserId(operatorUserId), status: SyncTaskStatus.RUNNING, startedAt: new Date(), progressMessage: "Starting..." });
    const savedTask = await this.syncTaskRepository.save(task);

    // Fire and forget: run sync in background, return task immediately for polling
    this.runSyncWork(id, tableNames, source, savedTask, operatorUserId).catch((err: unknown) => {
      this.logger.error("Background sync failed", this.safeErrorMessage(err));
    });

    return savedTask;
  }

  private async runSyncWork(
    id: string,
    tableNames: string[] | undefined,
    source: DataSourceEntity,
    savedTask: SyncTaskEntity,
    operatorUserId?: string,
  ) {
    let config: Record<string, unknown> | undefined;
    try {
      config = await this.revealDataSourceConfig(source);
      const srcType = this.normalizeSourceType(source.sourceType);
      const datasets = await this.datasetRepository.find({ where: { sourceId: id } });
      const tableSync = {
        successCount: 0,
        failureCount: 0,
        errors: [] as string[],
      };

      // Step 1: Schema discovery + data ingestion
      if (this.isFileSourceType(srcType)) {
        const parsedSheets = this.loadExcelRowsForSource(config);
        if (parsedSheets.length === 0) {
          throw new BadRequestException("Excel 文件没有可用工作表或数据列");
        }
        const selectedSheets = this.selectFileSheets(parsedSheets, tableNames);
        const syncDatasets = datasets.length > 0
          ? datasets
          : [await this.ensureFileDataset(source, this.stripSheetRows(selectedSheets))];
        for (const dataset of syncDatasets) {
          try {
            await this.refreshExcelDatasetContent(source, dataset, tableNames, parsedSheets);
            tableSync.successCount += 1;
          } catch (ingestErr: unknown) {
            const message = this.safeErrorMessage(ingestErr, config);
            tableSync.failureCount += 1;
            tableSync.errors.push(`${dataset.datasetName || dataset.id}: ${message}`);
            this.logger.error("Excel sync failed for " + dataset.id + ": " + message);
          }
        }
        savedTask.progressMessage = "Excel 同步完成，共刷新 " + syncDatasets.length + " 个数据集";
        await this.syncTaskRepository.save(savedTask);
      } else if (srcType === "postgresql") {
        const { host, port, database, user, password } = this.requireDatabaseConnectionConfig(srcType, config);
        const syncDatasets = datasets.length > 0 ? datasets : [await this.ensureDatabaseDataset(source)];
        const client = new Client({ host, port, database, user, password, connectionTimeoutMillis: 10000 });
        await client.connect();
        for (const dataset of syncDatasets) {
          const tblResult = await client.query("SELECT table_name FROM information_schema.tables WHERE table_schema='public' ORDER BY table_name");
          const allTables = tblResult.rows.map((r: { table_name: string }) => r.table_name);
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
                await this.datasetFieldRepository.save(this.datasetFieldRepository.create({ datasetId: dataset.id, physicalFieldName: physicalName, businessFieldCode: physicalName, businessFieldName: physicalName, fieldType, sourceTableName: tableName, isFilterable: true, isGroupable: !isNumeric, isAggregatable: isNumeric, defaultAggType: isNumeric ? "SUM" : null, displayFormat: this.defaultDisplayFormat(fieldType), numberFormat: this.defaultNumberFormat(fieldType), isHidden: false, sortNo: ++sortNo, status: CommonStatus.ACTIVE }));
              }
            }
            // Data ingestion
            savedTask.progressMessage = "Ingesting " + tableName + "...";
            await this.syncTaskRepository.save(savedTask);
            try {
              const result = await this.ingestion.ingestFromExternalPg(dataset.id, tableName, { host, port, user, password, database }, tableName);
              if ('stagingTable' in result) await this.commitStagedTable(result);
              tableSync.successCount += 1;
              savedTask.progressMessage = tableName + ": " + result.rowCount + " rows ingested";
            } catch (ingestErr: unknown) {
              const message = this.safeErrorMessage(ingestErr, config);
              tableSync.failureCount += 1;
              tableSync.errors.push(`${tableName}: ${message}`);
              this.logger.error("Ingest failed for " + tableName + ": " + message);
              savedTask.progressMessage = tableName + ": ingest failed";
            }
            await this.syncTaskRepository.save(savedTask);
          }
        }
        await client.end();
      } else if (srcType === "mysql") {
        const { host, port, database, user, password } = this.requireDatabaseConnectionConfig(srcType, config);
        const syncDatasets = datasets.length > 0 ? datasets : [await this.ensureDatabaseDataset(source)];
        const mysql = require("mysql2/promise");
        const conn = await mysql.createConnection({ host, port, user, password, database, connectTimeout: 10000 });
        for (const dataset of syncDatasets) {
          const [tblRows] = await conn.query("SELECT TABLE_NAME AS table_name FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() ORDER BY TABLE_NAME");
          const allTables = (tblRows as Array<{ table_name: string }>).map((r) => r.table_name);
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
                await this.datasetFieldRepository.save(this.datasetFieldRepository.create({ datasetId: dataset.id, physicalFieldName: physicalName, businessFieldCode: physicalName, businessFieldName: physicalName, fieldType, sourceTableName: tableName, isFilterable: true, isGroupable: !isNumeric, isAggregatable: isNumeric, defaultAggType: isNumeric ? "SUM" : null, displayFormat: this.defaultDisplayFormat(fieldType), numberFormat: this.defaultNumberFormat(fieldType), isHidden: false, sortNo: ++sortNo, status: CommonStatus.ACTIVE }));
              }
            }
            // Data ingestion
            savedTask.progressMessage = "Ingesting " + tableName + "...";
            await this.syncTaskRepository.save(savedTask);
            try {
              const result = await this.ingestion.ingestFromMySql(dataset.id, tableName, mysqlConfig, tableName);
              if ('stagingTable' in result) await this.commitStagedTable(result);
              tableSync.successCount += 1;
              savedTask.progressMessage = tableName + ": " + result.rowCount + " rows ingested";
            } catch (ingestErr: unknown) {
              const message = this.safeErrorMessage(ingestErr, config);
              tableSync.failureCount += 1;
              tableSync.errors.push(`${tableName}: ${message}`);
              this.logger.error("Ingest failed for " + tableName + ": " + message);
              savedTask.progressMessage = tableName + ": ingest failed";
            }
            await this.syncTaskRepository.save(savedTask);
          }
        }
        await conn.end();
      }

      if (tableSync.failureCount > 0 && tableSync.successCount > 0) {
        savedTask.status = SyncTaskStatus.PARTIAL;
        savedTask.errorMessage = tableSync.errors.join("; ");
        savedTask.progressMessage = `同步部分成功：成功 ${tableSync.successCount} 项，失败 ${tableSync.failureCount} 项`;
      } else if (tableSync.failureCount > 0) {
        savedTask.status = SyncTaskStatus.FAILED;
        savedTask.errorMessage = tableSync.errors.join("; ");
        savedTask.progressMessage = `同步失败：失败 ${tableSync.failureCount} 项`;
      } else {
        savedTask.status = SyncTaskStatus.SUCCESS;
        savedTask.progressMessage = savedTask.progressMessage || "Sync complete";
      }
      savedTask.endedAt = new Date();
      await this.syncTaskRepository.save(savedTask);
      source.lastSyncAt = new Date(); await this.dataSourceRepository.save(source);
      await this.writeDataSyncLog(source.id, savedTask.datasetId ?? null, savedTask.id, savedTask.status, savedTask.progressMessage, operatorUserId);
    } catch (syncErr: unknown) {
      savedTask.status = SyncTaskStatus.FAILED; savedTask.endedAt = new Date();
      savedTask.errorMessage = "Sync failed: " + this.safeErrorMessage(syncErr, config);
      savedTask.progressMessage = savedTask.errorMessage;
      await this.syncTaskRepository.save(savedTask);
      await this.writeDataSyncLog(source.id, savedTask.datasetId ?? null, savedTask.id, savedTask.status, savedTask.errorMessage, operatorUserId);
    }
    return savedTask;
  }

  private async commitStagedTable(prepared: StagedIngestion): Promise<string> {
    if (!this.dataSource || !this.dashboardRevisionService) throw new Error('Staged ingestion transaction dependencies are unavailable');
    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    try {
      await queryRunner.startTransaction();
      await this.ingestion.swapStaging(prepared, queryRunner);
      const revision = await this.dashboardRevisionService.commitDataRevision(prepared.datasetId, [prepared.sourceTableId], queryRunner.manager);
      await queryRunner.commitTransaction();
      return revision;
    } catch (error) {
      if (queryRunner.isTransactionActive) await queryRunner.rollbackTransaction();
      await this.ingestion.discardStaging(prepared).catch(() => undefined);
      throw error;
    } finally { await queryRunner.release(); }
  }

  private async getMaxSortNo(datasetId: string, repository: DatasetFieldRepository = this.datasetFieldRepository): Promise<number> {
    const fields = await repository.find({ where: { datasetId }, order: { sortNo: "DESC" }, take: 1 } as any);
    return fields.length > 0 ? fields[0].sortNo : 0;
  }

  // ========== Datasets CRUD ==========

  async getDatasets(query: QueryDatasetsDto) {
    const where: FindOptionsWhere<DatasetEntity> = {};
    if (query.keyword) (where as any).datasetName = Like(`%${query.keyword}%`);
    if (query.sourceId) (where as any).sourceId = query.sourceId;
    if (query.status) (where as any).status = query.status;
    if (query.onlyUsableForDashboard) {
      const allMatches = await this.datasetRepository.find({ where, order: { createdAt: "DESC" } });
      const usable = await this.filterUsableDashboardDatasets(allMatches);
      const skip = (query.pageNo - 1) * query.pageSize;
      const list = usable.slice(skip, skip + query.pageSize);
      return { list, total: usable.length, pageNo: query.pageNo, pageSize: query.pageSize };
    }
    const [list, total] = await this.datasetRepository.findAndCount({ where, order: { createdAt: "DESC" }, skip: (query.pageNo - 1) * query.pageSize, take: query.pageSize });
    return { list, total, pageNo: query.pageNo, pageSize: query.pageSize };
  }

  async filterUsableDashboardDatasets(list: DatasetEntity[]) {
    const usable: DatasetEntity[] = [];
    for (const dataset of list) {
      if (dataset.status !== DatasetStatus.ACTIVE) continue;
      const source = await this.dataSourceRepository.findOne({ where: { id: dataset.sourceId } });
      if (source?.status === CommonStatus.ACTIVE) usable.push(dataset);
    }
    return usable;
  }

  async getDataset(id: string) {
    const entity = await this.datasetRepository.findOne({ where: { id } });
    if (!entity) throw new NotFoundException("Dataset not found");
    return entity;
  }

  async createDataset(payload: CreateDatasetDto) {
    const exists = await this.datasetRepository.findOne({ where: { datasetCode: payload.datasetCode } });
    if (exists) throw new ConflictException("Dataset code already exists");
    const source = await this.getDataSourceEntity(payload.sourceId);
    const isFileSource = this.isFileSourceType(source.sourceType);
    const fileSheets = isFileSource ? this.getParsedSheetsFromConfig(source.configJson as Record<string, unknown>) : [];
    if (isFileSource && fileSheets.length === 0) {
      throw new BadRequestException("Excel 数据源没有可用工作表，请重新上传文件");
    }
    const entity = this.datasetRepository.create({
      ...payload,
      status: isFileSource ? DatasetStatus.ACTIVE : DatasetStatus.DRAFT,
      latestDataAt: isFileSource ? new Date() : null,
    });
    const saved = await this.datasetRepository.save(entity);
    if (isFileSource) {
      await this.ensureFileDatasetFields(saved, fileSheets);
      await this.refreshExcelDatasetContent(source, saved);
    }
    return saved;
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
    try { await this.ingestion.dropIngestedTables(id); } catch { /* best-effort cleanup */ }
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

  async previewDataset(id: string, tableName?: string, options: DatasetPreviewOptions = {}) {
    const dataset = await this.getDataset(id);
    const fields = await this.datasetFieldRepository.find({ where: { datasetId: id }, order: { sortNo: "ASC", createdAt: "ASC" } });
    const tables = await this.getAvailableTables(dataset);
    const effectiveTable = tableName || tables[0];
    if (!effectiveTable) return { datasetId: id, datasetName: dataset.datasetName, fields, rows: [], tables: [], warning: null };
    const fieldPermission = await this.resolveDatasetFieldPermissionContext(id, options.userId, fields);
    const safeFields = await this.filterDatasetFieldsForPermissions(id, options.userId, fields, fieldPermission);
    const selectProjection = this.datasetReadProjection('t0', effectiveTable, fieldPermission);
    let rows: Record<string, unknown>[] = [];
    let total = 0;
    let previewDate: { field: string; value: string } | null = null;
    const tableRowCounts: Record<string, number> = {};
    for (const t of tables) { tableRowCounts[t] = await this.ingestion.getRowCount(id, t); }
    try {
      const pgTable = this.ingestion.getIngestedTableName(id, effectiveTable);
      const client = new Client({ connectionString: process.env["DATABASE_URL"] });
      await client.connect();
      try {
        const useLatestDatePreview = options.previewMode === "latestDate";
        const pageNo = this.normalizePositiveInt(options.pageNo, 1);
        const pageSize = this.normalizePreviewPageSize(options.pageSize);
        const offset = (pageNo - 1) * pageSize;
        if (useLatestDatePreview) {
          const dateField = this.getDatasetPreviewDateField(safeFields, effectiveTable);
          if (dateField) {
            const quotedDateField = this.quoteIdent(dateField);
            const latestResult = await client.query(
              `SELECT MAX(${quotedDateField}::date) AS latest_date FROM "${pgTable}"`,
            );
            const latestDate = this.normalizePreviewDateValue(latestResult.rows?.[0]?.latest_date);
            if (latestDate) {
              previewDate = { field: dateField, value: latestDate };
              const params = [latestDate];
              const whereSql = ` WHERE ${quotedDateField}::date = $1::date`;
              const countResult = await client.query(
                `SELECT COUNT(*)::int AS total FROM "${pgTable}"${whereSql}`,
                params,
              );
              total = Number(countResult.rows?.[0]?.total || 0);
              const result = await client.query(
                `SELECT ${selectProjection} FROM "${pgTable}" AS "t0"${whereSql} ORDER BY ${quotedDateField}::date DESC NULLS LAST LIMIT ${pageSize} OFFSET ${offset}`,
                params,
              );
              rows = await this.applyDatasetFieldPermissions(
                id,
                options.userId,
                this.formatDatasetRowsForOutput(
                  result.rows.map((r: Record<string, unknown>) => r),
                  fields,
                  effectiveTable,
                ),
                fieldPermission,
              );
              return {
                datasetId: id,
                datasetName: dataset.datasetName,
                fields: safeFields,
                rows,
                tables,
                tableRowCounts,
                total,
                pageNo,
                pageSize,
                previewDate,
                warning: null,
              };
            }
          }
        }
        const result = await client.query(`SELECT ${selectProjection} FROM "${pgTable}" AS "t0" LIMIT 100`);
        rows = await this.applyDatasetFieldPermissions(
          id,
          options.userId,
          this.formatDatasetRowsForOutput(
            result.rows.map((r: Record<string, unknown>) => r),
            fields,
            effectiveTable,
          ),
          fieldPermission,
        );
        total = rows.length;
      } finally { await client.end(); }
    } catch { /* table may not exist yet */ }
    return { datasetId: id, datasetName: dataset.datasetName, fields: safeFields, rows, tables, tableRowCounts, total, previewDate, warning: null };
  }

  private getDatasetPreviewDateField(fields: DatasetFieldEntity[], tableName: string): string | null {
    const candidates = fields.filter((field) => {
      return !!field.physicalFieldName && (!field.sourceTableName || field.sourceTableName === tableName);
    });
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
    return (typed || named)?.physicalFieldName || null;
  }

  private normalizePositiveInt(value: unknown, fallback: number): number {
    const parsed = Number(value);
    if (!Number.isFinite(parsed) || parsed < 1) return fallback;
    return Math.floor(parsed);
  }

  private normalizePreviewPageSize(value: unknown): number {
    const parsed = this.normalizePositiveInt(value, 100);
    return Math.min(Math.max(parsed, 20), 500);
  }

  private normalizePreviewDateValue(value: unknown): string | null {
    if (value === undefined || value === null || value === "") return null;
    if (value instanceof Date) return this.formatDateValue(value);
    const text = String(value).trim();
    const dateOnly = text.match(/^(\d{4}-\d{2}-\d{2})/);
    return dateOnly ? dateOnly[1] : text;
  }

  private formatDatasetRowsForOutput(
    rows: Record<string, unknown>[],
    fields: DatasetFieldEntity[],
    tableName: string,
  ): Record<string, unknown>[] {
    const fieldByName = new Map<string, DatasetFieldEntity>();
    for (const field of fields) {
      if (!field.physicalFieldName) continue;
      if (field.sourceTableName && field.sourceTableName !== tableName) continue;
      fieldByName.set(field.physicalFieldName, field);
    }

    return rows.map((row) => {
      const formatted: Record<string, unknown> = { ...row };
      for (const [key, value] of Object.entries(formatted)) {
        const field = fieldByName.get(key);
        if (!this.isDateOutputField(field)) continue;
        formatted[key] = this.formatDateOutputValue(value, field?.displayFormat);
      }
      return formatted;
    });
  }

  private async filterDatasetFieldsForPermissions(
    datasetId: string,
    userId: string | undefined,
    fields: DatasetFieldEntity[],
    context?: DatasetFieldPermissionContext,
  ): Promise<DatasetFieldEntity[]> {
    if (!userId || !this.permissionService) return fields;
    const activeContext = context ?? await this.resolveDatasetFieldPermissionContext(datasetId, userId, fields);
    if (!activeContext) return fields;
    return fields.filter((field) => !field.physicalFieldName || !isFieldHidden(activeContext.policy, field.physicalFieldName));
  }

  private async applyDatasetFieldPermissions(
    datasetId: string,
    userId: string | undefined,
    rows: Record<string, unknown>[],
    context?: DatasetFieldPermissionContext,
  ): Promise<Record<string, unknown>[]> {
    if (!userId || !this.permissionService || rows.length === 0) return rows;
    const activeContext = context ?? await this.resolveDatasetFieldPermissionContext(datasetId, userId);
    if (!activeContext) return rows;
    const resolved = activeContext.resolved;
    const maskRuleMap = new Map<string, { fieldCode: string; maskPattern?: string | null }>();
    for (const rule of resolved.maskRules || []) {
      const ruleIdentifier = normalizeFieldIdentifier(rule.fieldCode);
      const identifiers = new Set<string>([rule.fieldCode]);
      for (const field of activeContext.policy.fields) {
        const descriptorIdentifiers = fieldDescriptorIdentifiers(field);
        if (!descriptorIdentifiers.some((identifier) => normalizeFieldIdentifier(identifier) === ruleIdentifier)) {
          continue;
        }
        descriptorIdentifiers.forEach((identifier) => identifiers.add(identifier));
      }
      identifiers.forEach((identifier) => maskRuleMap.set(normalizeFieldIdentifier(identifier), rule));
    }
    return rows.map((row) => {
      const next: Record<string, unknown> = {};
      for (const [key, value] of Object.entries(row)) {
        if (isFieldHidden(activeContext.policy, key)) continue;
        const maskRule = maskRuleMap.get(normalizeFieldIdentifier(key));
        next[key] = maskRule ? this.maskFieldValue(value, maskRule.maskPattern) : value;
      }
      return next;
    });
  }

  private async resolveDatasetFieldPermissionContext(
    datasetId: string,
    userId?: string,
    fields?: DatasetFieldEntity[],
  ): Promise<DatasetFieldPermissionContext | undefined> {
    if (!userId || !this.permissionService) return undefined;
    const [resolved, datasetFields] = await Promise.all([
      this.permissionService.resolveFieldPermissions({ datasetId, userId }),
      fields
        ? Promise.resolve(fields)
        : this.datasetFieldRepository.find({ where: { datasetId } }),
    ]);
    return {
      resolved,
      policy: buildFieldPermissionPolicy(resolved.hiddenFields || [], datasetFields),
    };
  }

  private datasetReadProjection(
    tableAlias: string,
    tableName: string,
    context?: DatasetFieldPermissionContext,
  ): string {
    if (!context || context.policy.hiddenIdentifiers.size === 0) return `"${tableAlias}".*`;
    const readableFields = readablePhysicalFields(context.policy, tableName);
    if (!readableFields.length) {
      throw new ForbiddenException('字段权限拒绝：当前用户没有可读取字段');
    }
    return readableFields
      .map((field) => `"${tableAlias}".${this.quoteIdent(field)}`)
      .join(', ');
  }

  private maskFieldValue(value: unknown, pattern?: string | null) {
    if (value === undefined || value === null) return value;
    const text = String(value);
    if (!text) return text;
    const keepMatch = String(pattern || '').toLowerCase().match(/keep(\d+)_(\d+)/);
    if (keepMatch) return this.maskWithKeep(text, Number(keepMatch[1]), Number(keepMatch[2]));
    if (/^\d{11}$/.test(text)) return this.maskWithKeep(text, 3, 4);
    if (text.length <= 2) return '*'.repeat(text.length);
    return this.maskWithKeep(text, 1, 1);
  }

  private maskWithKeep(text: string, keepStart: number, keepEnd: number) {
    if (text.length <= keepStart + keepEnd) return '*'.repeat(text.length);
    return text.slice(0, keepStart) + '*'.repeat(text.length - keepStart - keepEnd) + text.slice(text.length - keepEnd);
  }

  private isDateOutputField(field?: DatasetFieldEntity): boolean {
    if (!field) return false;
    const type = String(field.fieldType || "").toUpperCase();
    if (type.includes("DATE") || type.includes("TIMESTAMP")) return true;
    const displayFormat = String(field.displayFormat || "").toUpperCase();
    return displayFormat.includes("YYYY") && (displayFormat.includes("MM") || displayFormat.includes("DD"));
  }

  private formatDateOutputValue(value: unknown, displayFormat?: string | null): unknown {
    if (value === undefined || value === null || value === "") return value;
    if (typeof value === "number" && this.isExcelSerialDateValue(value)) {
      const dateParts = XLSX.SSF.parse_date_code(value);
      if (dateParts) return this.formatDateOutputText(this.formatExcelDateParts(dateParts), displayFormat);
    }
    if (value instanceof Date) return this.formatDateValue(value, displayFormat);
    if (typeof value === "string") {
      const text = value.trim();
      if (!text) return value;
      if (/^\d+(?:\.\d+)?$/.test(text)) {
        const numeric = Number(text);
        if (this.isExcelSerialDateValue(numeric)) {
          const dateParts = XLSX.SSF.parse_date_code(numeric);
          if (dateParts) return this.formatDateOutputText(this.formatExcelDateParts(dateParts), displayFormat);
        }
      }
      const directDate = text.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:$|\s|T)/);
      if (!/[T:]/.test(text) && directDate) {
        return `${directDate[1]}-${directDate[2].padStart(2, "0")}-${directDate[3].padStart(2, "0")}`;
      }
      const parsed = new Date(text);
      if (!Number.isNaN(parsed.getTime())) return this.formatDateValue(parsed, displayFormat);
      if (directDate) {
        return `${directDate[1]}-${directDate[2].padStart(2, "0")}-${directDate[3].padStart(2, "0")}`;
      }
    }
    return value;
  }

  private formatDateOutputText(value: string, displayFormat?: string | null): string {
    const match = value.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!match) return value;
    const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
    return this.formatDateValue(date, displayFormat) || value;
  }

  private formatDateValue(date: Date, displayFormat?: string | null): string | null {
    if (Number.isNaN(date.getTime())) return null;
    const year = String(date.getFullYear());
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    const hour = String(date.getHours()).padStart(2, "0");
    const minute = String(date.getMinutes()).padStart(2, "0");
    const second = String(date.getSeconds()).padStart(2, "0");
    const template = /Y{2,4}|M{1,2}|D{1,2}/i.test(displayFormat || "") ? String(displayFormat) : "YYYY-MM-DD";
    return template
      .replace(/YYYY/g, year)
      .replace(/MM/g, month)
      .replace(/DD/g, day)
      .replace(/HH/g, hour)
      .replace(/mm/g, minute)
      .replace(/ss/g, second);
  }

  private quoteIdent(value: string): string {
    return '"' + String(value).replace(/"/g, '""') + '"';
  }

  private normalizeMeasureAggregation(value: unknown, fallback = "SUM") {
    const agg = String(value || fallback).trim().toUpperCase();
    return ["SUM", "COUNT", "AVG", "MAX", "MIN"].includes(agg) ? agg : fallback;
  }

  private isRatioMeasure(measure: any) {
    const kind = String(measure?.metricKind || "").toLowerCase();
    const aggregation = String(measure?.aggregation || "").toUpperCase();
    return (kind === "ratio" || aggregation === "RATIO")
      && !!measure?.numeratorField
      && !!measure?.denominatorField;
  }

  private ratioMultiplier(measure: any) {
    const explicit = Number(measure?.ratioMultiplier);
    if (Number.isFinite(explicit)) return explicit;
    const unit = String(measure?.unit || measure?.unitSuffix || "");
    return unit.includes("%") ? 100 : 1;
  }

  private buildMeasureSelectSQL(measure: any, colExpr: (field: string) => string) {
    const alias = String(measure?.alias || measure?.field || "value");
    if (this.isRatioMeasure(measure)) {
      const numeratorAgg = this.normalizeMeasureAggregation(measure.numeratorAggregation, "SUM");
      const denominatorAgg = this.normalizeMeasureAggregation(measure.denominatorAggregation, "SUM");
      const numeratorExpr = numeratorAgg + "(" + colExpr(String(measure.numeratorField)) + ")";
      const denominatorExpr = denominatorAgg + "(" + colExpr(String(measure.denominatorField)) + ")";
      const baseExpr = "COALESCE((" + numeratorExpr + ") / NULLIF((" + denominatorExpr + "), 0), 0)";
      const multiplier = this.ratioMultiplier(measure);
      const expr = multiplier === 1 ? baseExpr : baseExpr + " * " + String(multiplier);
      return expr + " AS " + this.quoteIdent(alias);
    }
    const aggFn = this.normalizeMeasureAggregation(measure?.aggregation, "SUM");
    if (aggFn === "COUNT") return "COUNT(*) AS " + this.quoteIdent(alias);
    return aggFn + "(" + colExpr(String(measure.field)) + ") AS " + this.quoteIdent(alias);
  }

  async queryDataset(datasetId: string, payload: DatasetQueryPayload) {
const dataset = await this.getDataset(datasetId);
    const fields = await this.datasetFieldRepository.find({ where: { datasetId }, order: { sortNo: "ASC", createdAt: "ASC" } });
    const tables = await this.getAvailableTables(dataset);
    const tableName = payload.tableName || tables[0];
    if (!tableName) return { datasetId, tableName: "", rows: [], total: 0 };
    const pgTable = this.ingestion.getIngestedTableName(datasetId, tableName);
    const dimensions = (payload.dimensions ?? [])
      .map((dimension: any) => typeof dimension === 'string' ? dimension : String(dimension?.field || '').trim())
      .filter(Boolean);
    const measures = payload.measures ?? [];
    const filters = payload.filters ?? [];
    const requestedFields = (payload.fields ?? []).map((field) => String(field || '').trim()).filter(Boolean);
    const fieldPermissionUserId = payload.simulateUserId || payload.userId;
    const fieldPermission = await this.resolveDatasetFieldPermissionContext(
      datasetId,
      fieldPermissionUserId,
      fields,
    );
    if (fieldPermission) {
      const references: FieldPermissionReference[] = [
        ...requestedFields.map((field) => ({ field, usage: 'select' as const })),
        ...dimensions.map((field) => ({ field, usage: 'select' as const })),
        ...filters
          .filter((filter) => filter?.field)
          .map((filter) => ({ field: String(filter.field), usage: 'filter' as const })),
        ...(payload.orderBy || [])
          .filter((order) => order?.field)
          .map((order) => ({ field: String(order.field), usage: 'sort' as const })),
      ];
      for (const measure of measures) {
        [measure?.field, measure?.numeratorField, measure?.denominatorField]
          .filter(Boolean)
          .forEach((field) => references.push({ field: String(field), usage: 'aggregate' }));
      }
      assertFieldReferencesAllowed(fieldPermission.policy, references);
    }
    // Check if PG table exists; return empty if not yet ingested
    const tableExists = await this.ingestion.tableExists(datasetId, tableName);
    if (!tableExists) return { datasetId, tableName, rows: [], total: 0 };
    // Build WHERE clause from filters
    const whereParts: string[] = [];
    const whereParams: unknown[] = [];
    let paramIdx = 1;
    const quoteIdent = (value: string) => '"' + String(value).replace(/"/g, '""') + '"';
    const colExpr = (field: string) => '"t0".' + quoteIdent(field);
    for (const f of filters) {
      if (f.value === undefined || f.value === null || f.value === "") continue;
      if (Array.isArray(f.value) && f.value.length === 2) {
        // Date range filter: field BETWEEN start AND end
        whereParts.push(colExpr(f.field) + '::date >= $' + paramIdx + '::date AND ' + colExpr(f.field) + '::date <= $' + (paramIdx + 1) + '::date');
        whereParams.push(f.value[0], f.value[1]);
        paramIdx += 2;
      } else {
        // Text match filter: field ILIKE %value%
        whereParts.push(colExpr(f.field) + ' ILIKE $' + paramIdx);
        whereParams.push("%" + String(f.value) + "%");
        paramIdx++;
      }
    }
    const rowPermission = await this.applyDatasetRowPermissionWhere(datasetId, payload, whereParts, whereParams);
    const whereClause = whereParts.length > 0 ? " WHERE " + whereParts.join(" AND ") : "";
    const client = new Client({ connectionString: process.env["DATABASE_URL"] });
    await client.connect();
    try {
      if (dimensions.length === 0 && measures.length === 0) {
        const limit = Math.min(payload.limit || 500, 2000);
        const selectProjection = requestedFields.length > 0
          ? requestedFields.map((field) => colExpr(field)).join(', ')
          : this.datasetReadProjection('t0', tableName, fieldPermission);
        const result = await client.query(`SELECT ${selectProjection} FROM "${pgTable}" AS "t0"${whereClause} LIMIT ${limit}`, whereParams);
        const rows = await this.applyDatasetFieldPermissions(
          datasetId,
          fieldPermissionUserId,
          this.formatDatasetRowsForOutput(
            result.rows.map((r: Record<string, unknown>) => r),
            fields,
            tableName,
          ),
          fieldPermission,
        );
        return { datasetId, tableName, rows, total: rows.length, rowPermission };
      }
      if (dimensions.length === 0) {
        const aggExprs = measures.map((m) => this.buildMeasureSelectSQL({
          alias: m.alias || `${this.normalizeMeasureAggregation(m.aggregation, "SUM")}_${m.field}`,
          ...m,
        }, colExpr));
        const sql = `SELECT ${aggExprs.join(", ")} FROM "${pgTable}" AS "t0"${whereClause}`;
        const result = await client.query(sql, whereParams);
        const rows = await this.applyDatasetFieldPermissions(
          datasetId,
          fieldPermissionUserId,
          result.rows,
          fieldPermission,
        );
        return { datasetId, tableName, rows, total: rows.length, rowPermission };
      }
      const dimCols = dimensions.map((d) => colExpr(d));
      const aggExprs = measures.map((m) => this.buildMeasureSelectSQL({ alias: m.alias || m.field, ...m }, colExpr));
const selectCols = [...dimCols, ...aggExprs].join(", ");
      const groupBy = dimCols.join(", ");
      const groupedLimit = Math.min(Math.max(Number(payload.limit) || 500, 1), 2000);
      const sql = `SELECT ${selectCols} FROM "${pgTable}" AS "t0"${whereClause} GROUP BY ${groupBy} ORDER BY ${groupBy} LIMIT ${groupedLimit}`;
const result = await client.query(sql, whereParams);
      const rows = await this.applyDatasetFieldPermissions(
        datasetId,
        fieldPermissionUserId,
        this.formatDatasetRowsForOutput(result.rows, fields, tableName),
        fieldPermission,
      );
      return { datasetId, tableName, rows, total: rows.length, rowPermission };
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

  async getFullData(datasetId: string, tableName?: string, page = 1, pageSize = 500, userId?: string) {
    const safePage = Math.max(1, Math.floor(Number(page) || 1));
    const safePageSize = Math.min(1000, Math.max(1, Math.floor(Number(pageSize) || 500)));
    const dataset = await this.getDataset(datasetId);
    const tables = await this.getAvailableTables(dataset);
    const effectiveTable = tableName || tables[0];
    if (!effectiveTable) return { datasetId, tableName: "", rows: [], total: 0, page: safePage, pageSize: safePageSize };
    const pgTable = this.ingestion.getIngestedTableName(datasetId, effectiveTable);
    const fields = await this.datasetFieldRepository.find({ where: { datasetId } });
    const fieldPermission = await this.resolveDatasetFieldPermissionContext(datasetId, userId, fields);
    const selectProjection = this.datasetReadProjection('t0', effectiveTable, fieldPermission);
    const whereParts: string[] = [];
    const params: unknown[] = [];
    const rowPermission = await this.applyDatasetRowPermissionWhere(
      datasetId,
      { userId },
      whereParts,
      params,
    );
    const whereClause = whereParts.length > 0 ? " WHERE " + whereParts.join(" AND ") : "";
    const client = new Client({ connectionString: process.env["DATABASE_URL"] });
    await client.connect();
    try {
      const countResult = await client.query(`SELECT COUNT(*) AS cnt FROM "${pgTable}" AS "t0"${whereClause}`, params);
      const total = parseInt(countResult.rows[0]?.cnt ?? "0", 10);
      const offset = (safePage - 1) * safePageSize;
      const dataResult = await client.query(`SELECT ${selectProjection} FROM "${pgTable}" AS "t0"${whereClause} LIMIT ${safePageSize} OFFSET ${offset}`, params);
      const rows = await this.applyDatasetFieldPermissions(
        datasetId,
        userId,
        dataResult.rows.map((r: Record<string, unknown>) => r),
        fieldPermission,
      );
      return { datasetId, tableName: effectiveTable, rows, total, page: safePage, pageSize: safePageSize, rowPermission };
    } finally { await client.end(); }
  }

  // ========== Dataset Fields ==========

  async updateDatasetFields(datasetId: string, payload: UpdateDatasetFieldsDto) {
    await this.getDataset(datasetId);
    const updated: DatasetFieldEntity[] = [];
    for (const field of payload.fields) {
      const entity = await this.datasetFieldRepository.findOne({ where: { id: field.fieldId, datasetId } });
      if (!entity) continue;
      const nextFieldType = field.fieldType ?? entity.fieldType;
      const hasValue = (key: keyof typeof field) => Object.prototype.hasOwnProperty.call(field, key);
      const normalized = this.normalizeDatasetFieldSettings(nextFieldType, {
        isGroupable: field.isGroupable ?? entity.isGroupable,
        isAggregatable: field.isAggregatable ?? entity.isAggregatable,
        defaultAggType: hasValue("defaultAggType") ? field.defaultAggType ?? null : entity.defaultAggType,
        displayFormat: hasValue("displayFormat") ? field.displayFormat ?? null : entity.displayFormat,
        numberFormat: hasValue("numberFormat") ? field.numberFormat ?? null : entity.numberFormat,
      });
      Object.assign(entity, {
        businessFieldCode: field.businessFieldCode ?? entity.businessFieldCode,
        businessFieldName: field.businessFieldName ?? entity.businessFieldName,
        fieldType: nextFieldType,
        isFilterable: field.isFilterable ?? entity.isFilterable,
        isGroupable: normalized.isGroupable,
        isAggregatable: normalized.isAggregatable,
        defaultAggType: normalized.defaultAggType,
        displayFormat: normalized.displayFormat,
        numberFormat: normalized.numberFormat,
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
    return { valid: true, message: "公式语法正确" };
  }

  // ========== Sync Tasks ==========

  async getSyncTasks() { return this.syncTaskRepository.find({ order: { createdAt: "DESC" }, take: 100 }); }
  async getSyncTask(id: string) {
    const entity = await this.syncTaskRepository.findOne({ where: { id } });
    if (!entity) throw new NotFoundException("Sync task not found");
    return entity;
  }

  // ========== Private Helpers ==========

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
    if (this.auditWriterService) {
      await this.auditWriterService.writeOperation({
        operator: { id: this.normalizeOperatorUserId(operatorUserId), name: this.normalizeOperatorUserId(operatorUserId) },
        module: { code: moduleCode, name: this.moduleNameForAudit(moduleCode) },
        action: { code: actionCode, name: this.actionNameForAudit(actionCode) },
        target: { type: objectType, id: objectId, name: objectName },
        result: 'success',
        details: requestSnapshot,
      });
      return;
    }
    await this.operationLogRepository.save(this.operationLogRepository.create({
      operatorUserId: this.normalizeOperatorUserId(operatorUserId),
      operatorUserName: this.normalizeOperatorUserId(operatorUserId),
      moduleCode,
      moduleName: this.moduleNameForAudit(moduleCode),
      actionCode,
      actionName: this.actionNameForAudit(actionCode),
      objectType,
      objectId,
      objectName,
      resultStatus: 'success',
      requestSnapshot,
    }));
  }

  private async writeDataSyncLog(
    sourceId: string,
    datasetId: string | null,
    taskId: string | null,
    resultStatus: SyncTaskStatus,
    summary: string | null | undefined,
    operatorUserId?: string,
  ) {
    if (!this.dataSyncLogRepository) return;
    if (this.auditWriterService) {
      await this.auditWriterService.writeDataSync({
        operator: { id: this.normalizeOperatorUserId(operatorUserId), name: this.normalizeOperatorUserId(operatorUserId) },
        action: {
          code: resultStatus === SyncTaskStatus.SUCCESS ? 'sync_success' : 'sync_failure',
          name: resultStatus === SyncTaskStatus.SUCCESS ? '同步成功' : '同步失败',
        },
        target: { type: 'data_source', id: sourceId, name: sourceId },
        sourceId,
        datasetId,
        taskId,
        result: resultStatus,
        failureReason: resultStatus === SyncTaskStatus.FAILED ? summary ?? null : null,
        details: { summary: summary ?? null },
      });
      return;
    }
    await this.dataSyncLogRepository.save(this.dataSyncLogRepository.create({
      sourceId,
      datasetId,
      taskId,
      operatorUserId: this.normalizeOperatorUserId(operatorUserId),
      operatorUserName: this.normalizeOperatorUserId(operatorUserId),
      actionCode: resultStatus === SyncTaskStatus.SUCCESS ? 'sync_success' : 'sync_failure',
      actionName: resultStatus === SyncTaskStatus.SUCCESS ? '同步成功' : '同步失败',
      targetName: sourceId,
      resultStatus,
      failureReason: resultStatus === SyncTaskStatus.FAILED ? summary ?? null : null,
      summary: summary ?? null,
      detailSnapshot: { summary: summary ?? null },
    }));
  }

  private moduleNameForAudit(moduleCode: string) {
    if (moduleCode === 'data-source') return '数据源';
    if (moduleCode === 'dataset') return '数据集';
    return '数据中心';
  }

  private actionNameForAudit(actionCode: string) {
    if (actionCode === 'create') return '创建';
    if (actionCode === 'update') return '更新';
    if (actionCode === 'delete') return '删除';
    return actionCode;
  }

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

  private async ensureFileDataset(source: DataSourceEntity, sheets: ParsedFileSheet[]): Promise<DatasetEntity> {
    const dataset = await this.ensureFileDatasetRecord(source);
    await this.ensureFileDatasetFields(dataset, sheets);
    return dataset;
  }

  private async ensureFileDatasetRecord(
    source: DataSourceEntity,
    repository: DatasetRepository = this.datasetRepository,
  ): Promise<DatasetEntity> {
    const datasetCode = `${source.sourceCode}_dataset`;
    let dataset = await repository.findOne({ where: { datasetCode } } as any);
    if (!dataset) {
      dataset = repository.create({ datasetCode, datasetName: source.sourceName, sourceId: source.id, description: `Auto-created from ${source.sourceName}`, status: DatasetStatus.ACTIVE, latestDataAt: new Date() });
      dataset = await repository.save(dataset);
    } else {
      dataset.status = DatasetStatus.ACTIVE; dataset.latestDataAt = new Date();
      dataset = await repository.save(dataset);
    }
    return dataset;
  }

  private async ensureDatabaseDataset(source: DataSourceEntity): Promise<DatasetEntity> {
    const datasetCode = `${source.sourceCode}_dataset`;
    let dataset = await this.datasetRepository.findOne({ where: { datasetCode } });
    if (!dataset) {
      dataset = this.datasetRepository.create({
        datasetCode,
        datasetName: source.sourceName,
        sourceId: source.id,
        description: `Auto-created from ${source.sourceName}`,
        status: DatasetStatus.ACTIVE,
        latestDataAt: new Date(),
      });
    } else {
      dataset.status = DatasetStatus.ACTIVE;
      dataset.latestDataAt = new Date();
    }
    return this.datasetRepository.save(dataset);
  }

  private async ensureFileDatasetFields(
    dataset: DatasetEntity,
    sheets: ParsedFileSheet[],
    repository: DatasetFieldRepository = this.datasetFieldRepository,
  ) {
    let sortNo = await this.getMaxSortNo(dataset.id, repository);
    for (const sheet of sheets) {
      for (const column of sheet.columns) {
        const fieldType = this.mapFileType(column.type);
        const isNumeric = ["INTEGER", "DECIMAL", "FLOAT"].includes(fieldType);
        const exists = await repository.findOne({ where: { datasetId: dataset.id, physicalFieldName: column.name, sourceTableName: sheet.sheetName } } as any);
        if (exists) {
          if (exists.fieldType !== fieldType && ["DATE", "DATETIME", "TIMESTAMP"].includes(fieldType)) {
            exists.fieldType = fieldType;
            exists.isGroupable = true;
            exists.isAggregatable = false;
            exists.defaultAggType = null;
            exists.displayFormat = this.defaultDisplayFormat(fieldType);
            exists.numberFormat = this.defaultNumberFormat(fieldType);
            await repository.save(exists);
          }
          continue;
        }
        const field = repository.create({ datasetId: dataset.id, physicalFieldName: column.name, businessFieldCode: column.name, businessFieldName: column.name, fieldType, sourceTableName: sheet.sheetName, isFilterable: true, isGroupable: !isNumeric, isAggregatable: isNumeric, defaultAggType: isNumeric ? "SUM" : null, displayFormat: this.defaultDisplayFormat(fieldType), numberFormat: this.defaultNumberFormat(fieldType), isHidden: false, sortNo: ++sortNo, status: CommonStatus.ACTIVE });
        await repository.save(field);
      }
    }
  }

  private defaultDisplayFormat(fieldType: string): string | null {
    return ["DATE", "DATETIME", "TIMESTAMP"].includes(fieldType) ? "YYYY-MM-DD" : null;
  }

  private defaultNumberFormat(fieldType: string): string | null {
    return ["INTEGER", "DECIMAL", "FLOAT"].includes(fieldType) ? "0,0.00" : null;
  }

  private normalizeDatasetFieldSettings(
    fieldType: string,
    settings: {
      isGroupable: boolean;
      isAggregatable: boolean;
      defaultAggType: string | null;
      displayFormat: string | null;
      numberFormat: string | null;
    },
  ) {
    const normalizedType = String(fieldType || "").toUpperCase();
    const isDate = ["DATE", "DATETIME", "TIMESTAMP", "TIME"].includes(normalizedType);
    const isNumeric = ["INTEGER", "DECIMAL", "FLOAT", "INT", "BIGINT", "SMALLINT", "NUMERIC", "DOUBLE", "REAL", "NUMBER"].includes(normalizedType);
    const isAggregatable = isNumeric && settings.isAggregatable;
    return {
      isGroupable: settings.isGroupable,
      isAggregatable,
      defaultAggType: isAggregatable ? settings.defaultAggType : null,
      displayFormat: isDate ? settings.displayFormat : null,
      numberFormat: isNumeric ? settings.numberFormat : null,
    };
  }

  private displayFileName(config: Record<string, unknown>, source: DataSourceEntity): string {
    const rawName = typeof config.fileName === "string" && config.fileName.trim()
      ? config.fileName
      : source.sourceName;
    return this.repairMojibake(rawName);
  }

  private repairMojibake(value: string): string {
    if (!value) return value;
    const candidates = [value];
    if (/[\u0080-\u00ff]/.test(value)) {
      candidates.push(Buffer.from(value, "latin1").toString("utf8"));
    }
    return candidates.reduce((best, item) => (
      this.readabilityScore(item) > this.readabilityScore(best) ? item : best
    ), value);
  }

  private readabilityScore(value: string): number {
    let score = 0;
    for (const char of value) {
      if (/[\u4e00-\u9fa5]/.test(char)) score += 4;
      else if (/[a-zA-Z0-9_.()[\]\s-]/.test(char)) score += 1;
      else if (char === "\uFFFD") score -= 8;
      else if (/[\u0080-\u009f]/.test(char)) score -= 6;
      else if (["\u00c3", "\u00c2", "\u00e6", "\u00e8", "\u00e5"].includes(char)) score -= 2;
    }
    return score;
  }

  private readExcelCellValue(cell: XLSX.CellObject | undefined, columnName?: string): unknown {
    if (!cell || cell.v === undefined || cell.v === null) return null;
    const displayDate = this.parseDisplayedExcelDate(cell.w);
    if (this.isExcelDateCell(cell) && displayDate) return displayDate;
    if (cell.v instanceof Date) return this.formatExcelDate(cell.v);
    if (typeof cell.v === "number" && this.isExcelDateCell(cell)) {
      const dateParts = XLSX.SSF.parse_date_code(cell.v);
      if (dateParts) return this.formatExcelDateParts(dateParts);
    }
    if (typeof cell.v === "number" && this.isLikelyExcelDateColumn(columnName) && this.isExcelSerialDateValue(cell.v)) {
      const dateParts = XLSX.SSF.parse_date_code(cell.v);
      if (dateParts) return this.formatExcelDateParts(dateParts);
    }
    return cell.v;
  }

  private isExcelDateCell(cell: XLSX.CellObject): boolean {
    if (cell.t === "d") return true;
    const format = String((cell as XLSX.CellObject & { z?: string }).z ?? "").toLowerCase();
    if (/[ymd年月日]/.test(format)) return true;
    const displayValue = String(cell.w ?? "");
    return /^\d{4}[-/]\d{1,2}[-/]\d{1,2}/.test(displayValue)
      || /^\d{1,2}[-/]\d{1,2}[-/]\d{2,4}$/.test(displayValue);
  }

  private formatExcelDate(date: Date): string {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  }

  private formatExcelDateParts(parts: { y: number; m: number; d: number }): string {
    const month = String(parts.m).padStart(2, "0");
    const day = String(parts.d).padStart(2, "0");
    return `${parts.y}-${month}-${day}`;
  }

  private parseDisplayedExcelDate(value: string | undefined): string | null {
    if (!value) return null;
    const normalized = value.trim().replace(/\//g, "-");
    const ymd = normalized.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (ymd) {
      return `${ymd[1]}-${ymd[2].padStart(2, "0")}-${ymd[3].padStart(2, "0")}`;
    }
    const mdy = normalized.match(/^(\d{1,2})-(\d{1,2})-(\d{2,4})$/);
    if (mdy) {
      const year = mdy[3].length === 2 ? `20${mdy[3]}` : mdy[3];
      return `${year}-${mdy[1].padStart(2, "0")}-${mdy[2].padStart(2, "0")}`;
    }
    return null;
  }

  private isLikelyExcelDateColumn(columnName?: string): boolean {
    const text = String(columnName ?? "").trim().toLowerCase();
    if (!text) return false;
    if (/year|年度|年份/.test(text)) return false;
    if (/日期|时间|月份|年月|统计日期/.test(text)) return true;
    if (/year|年度|年份/.test(text)) return false;
    return /日期|时间|月份|年月|date|day|month|time/.test(text);
  }

  private isExcelSerialDateValue(value: number): boolean {
    return Number.isFinite(value) && value >= 20000 && value <= 80000;
  }

  private parseFileSheets(filePath: string): ParsedFileSheetWithRows[] {
    const workbook = XLSX.readFile(filePath, { cellDates: true });
    const parsedSheets: ParsedFileSheetWithRows[] = [];
    for (const sheetName of workbook.SheetNames) {
      const sheet = workbook.Sheets[sheetName];
      const sheetRef = sheet?.["!ref"];
      if (!sheetRef) continue;
      const range = XLSX.utils.decode_range(sheetRef);
      const rawHeaderRow = Array.from({ length: range.e.c - range.s.c + 1 }, (_item, offset) => {
        const colIndex = range.s.c + offset;
        const cell = sheet[XLSX.utils.encode_cell({ r: range.s.r, c: colIndex })];
        return this.readExcelCellValue(cell);
      });
      if (rawHeaderRow.every((value) => !this.requiredString(value))) continue;
      const headerRow = rawHeaderRow.map((value, offset) => this.requiredString(value) || `column_${offset + 1}`);
      const dataRows: Record<string, unknown>[] = [];
      for (let rowIndex = range.s.r + 1; rowIndex <= range.e.r; rowIndex += 1) {
        const record: Record<string, unknown> = {};
        headerRow.forEach((columnName, columnOffset) => {
          const colIndex = range.s.c + columnOffset;
          const cell = sheet[XLSX.utils.encode_cell({ r: rowIndex, c: colIndex })];
          record[columnName] = this.readExcelCellValue(cell, columnName);
        });
        if (Object.values(record).some((value) => value !== null && value !== "")) {
          dataRows.push(record);
        }
      }
      const columns = headerRow.map((colName: string) => {
        const observedValues = dataRows
          .map((row) => row[colName])
          .filter((value) => value !== null && value !== undefined && value !== "");
        const sampleVal = observedValues[0] ?? null;
        const observedTypes = observedValues.map((value) => this.inferFileFieldType(value, String(colName)));
        return {
          name: String(colName),
          type: this.mergeFileFieldTypes(observedTypes),
          sampleValue: sampleVal,
        };
      });
      parsedSheets.push({ sheetName, rowCount: dataRows.length, columns, rows: dataRows });
    }
    return parsedSheets;
  }

  private mergeFileFieldTypes(types: string[]): string {
    const distinct = [...new Set(types)];
    if (distinct.length === 0) return "unknown";
    if (distinct.length === 1) return distinct[0];
    if (distinct.every((type) => type === "integer" || type === "number")) return "number";
    return "string";
  }

  private stripSheetRows(sheets: ParsedFileSheetWithRows[]): ParsedFileSheet[] {
    return sheets.map((sheet) => ({
      sheetName: sheet.sheetName,
      rowCount: sheet.rowCount,
      columns: sheet.columns,
    }));
  }

  private selectFileSheets(
    parsedSheets: ParsedFileSheetWithRows[],
    tableNames?: string[],
  ): ParsedFileSheetWithRows[] {
    const requested = [...new Set((tableNames ?? []).map((name) => String(name || "").trim()).filter(Boolean))];
    if (requested.length === 0) return parsedSheets;
    const byName = new Map(parsedSheets.map((sheet) => [sheet.sheetName, sheet]));
    const missing = requested.filter((name) => !byName.has(name));
    if (missing.length > 0) {
      throw new BadRequestException(`未找到所选工作表: ${missing.join(", ")}`);
    }
    return requested.map((name) => byName.get(name)!);
  }

  private assertCompatibleFileReplacement(
    currentConfig: Record<string, unknown>,
    parsedSheets: ParsedFileSheetWithRows[],
  ): void {
    const currentSheets = this.getParsedSheetsFromConfig(currentConfig);
    if (currentSheets.length === 0) return;
    const nextByName = new Map(parsedSheets.map((sheet) => [sheet.sheetName, sheet]));
    for (const currentSheet of currentSheets) {
      const nextSheet = nextByName.get(currentSheet.sheetName);
      if (!nextSheet) {
        throw new BadRequestException(`新文件删除工作表 ${currentSheet.sheetName}，请新建数据源处理不兼容结构`);
      }
      const nextColumns = new Map(nextSheet.columns.map((column) => [column.name, column]));
      for (const currentColumn of currentSheet.columns ?? []) {
        const nextColumn = nextColumns.get(currentColumn.name);
        if (!nextColumn) {
          throw new BadRequestException(`新文件删除字段 ${currentSheet.sheetName}.${currentColumn.name}，请新建数据源处理不兼容结构`);
        }
        const currentType = this.mapFileType(currentColumn.type);
        const nextType = this.mapFileType(nextColumn.type);
        if (currentType !== nextType) {
          throw new BadRequestException(
            `新文件字段类型变化 ${currentSheet.sheetName}.${currentColumn.name}: ${currentType} -> ${nextType}，请新建数据源处理不兼容结构`,
          );
        }
      }
    }
  }

  private resolveUnknownFileColumnTypes(
    currentConfig: Record<string, unknown>,
    parsedSheets: ParsedFileSheetWithRows[],
  ): ParsedFileSheetWithRows[] {
    const currentBySheet = new Map(
      this.getParsedSheetsFromConfig(currentConfig).map((sheet) => [sheet.sheetName, sheet]),
    );
    return parsedSheets.map((sheet) => {
      const currentColumns = new Map(
        (currentBySheet.get(sheet.sheetName)?.columns ?? []).map((column) => [column.name, column]),
      );
      return {
        ...sheet,
        columns: sheet.columns.map((column) => {
          if (column.type !== "unknown") return column;
          const currentColumn = currentColumns.get(column.name);
          return currentColumn ? { ...column, type: currentColumn.type } : column;
        }),
      };
    });
  }

  private fileSourceConfig(
    payload: { filePath: string; fileName: string; fileSize: number },
    sheets: ParsedFileSheet[],
  ): Record<string, unknown> {
    return {
      filePath: payload.filePath,
      fileName: this.repairMojibake(payload.fileName),
      fileSize: payload.fileSize,
      sheets: sheets.map((sheet) => ({
        sheetName: sheet.sheetName,
        rowCount: sheet.rowCount,
        columns: sheet.columns,
      })),
      parseStatus: "success",
      parseMessage: `Parsed ${sheets.length} sheets`,
    };
  }

  private async stageExcelDatasets(
    datasets: DatasetEntity[],
    sheets: ParsedFileSheetWithRows[],
  ): Promise<StagedIngestion[]> {
    const staged: StagedIngestion[] = [];
    try {
      for (const dataset of datasets) {
        for (const sheet of sheets) {
          const columns = sheet.columns.map((column) => ({ name: column.name, type: column.type }));
          staged.push(await this.ingestion.ingestRows(dataset.id, sheet.sheetName, columns, sheet.rows));
        }
      }
      return staged;
    } catch (error) {
      await this.discardStagedIngestions(staged);
      throw error;
    }
  }

  private async discardStagedIngestions(staged: StagedIngestion[]): Promise<void> {
    await Promise.all(staged.map(async (item) => {
      try {
        await this.ingestion.discardStaging(item);
      } catch {
        // Preserve the primary staging or transaction failure.
      }
    }));
  }

  private async commitExcelReplacement(
    source: DataSourceEntity,
    datasets: DatasetEntity[],
    parsedSheets: ParsedFileSheetWithRows[],
  ): Promise<DataSourceEntity> {
    if (!this.dataSource || !this.dashboardRevisionService) {
      throw new ServiceUnavailableException("Excel 原子替换依赖不可用");
    }
    const queryRunner = this.dataSource.createQueryRunner();
    let staged: StagedIngestion[] = [];
    await queryRunner.connect();
    try {
      await queryRunner.startTransaction();
      const sourceRepository = queryRunner.manager.getRepository(DataSourceEntity);
      const datasetRepository = queryRunner.manager.getRepository(DatasetEntity);
      const fieldRepository = queryRunner.manager.getRepository(DatasetFieldEntity);
      const transactionDatasets = datasets.length > 0
        ? datasets
        : [await this.ensureFileDatasetRecord(source, datasetRepository)];
      staged = await this.stageExcelDatasets(transactionDatasets, parsedSheets);
      for (const prepared of staged) await this.ingestion.swapStaging(prepared, queryRunner);
      const savedSource = await sourceRepository.save(source);
      const sheets = this.stripSheetRows(parsedSheets);
      const changedTables = sheets.map((sheet) => sheet.sheetName);
      for (const dataset of transactionDatasets) {
        await this.ensureFileDatasetFields(dataset, sheets, fieldRepository);
        dataset.status = DatasetStatus.ACTIVE;
        dataset.latestDataAt = new Date();
        await datasetRepository.save(dataset);
        await this.dashboardRevisionService.commitDataRevision(dataset.id, changedTables, queryRunner.manager);
      }
      await queryRunner.commitTransaction();
      return savedSource;
    } catch (error) {
      if (queryRunner.isTransactionActive) await queryRunner.rollbackTransaction();
      await this.discardStagedIngestions(staged);
      throw error;
    } finally {
      await queryRunner.release();
    }
  }

  private removeManagedUploadedFile(filePath: unknown, replacementPath?: string): void {
    const candidate = this.resolveUploadedFilePath(this.optionalString(filePath));
    if (!candidate || (replacementPath && path.resolve(candidate) === path.resolve(replacementPath))) return;
    const roots = [
      path.resolve(process.cwd(), "uploads", "data-sources"),
      path.resolve(process.cwd(), "apps", "backend", "uploads", "data-sources"),
      path.resolve(__dirname, "..", "..", "..", "..", "uploads", "data-sources"),
    ];
    const managed = roots.some((root) => {
      const relative = path.relative(root, candidate);
      return relative !== "" && !relative.startsWith("..") && !path.isAbsolute(relative);
    });
    if (!managed) return;
    try {
      fs.rmSync(candidate, { force: true });
    } catch (error) {
      this.logger.warn(`清理数据源上传文件失败: ${this.safeErrorMessage(error)}`);
    }
  }

  private validateUploadedFile(filePath: string, fileName: string) {
    if (!filePath || !fs.existsSync(filePath)) {
      throw new BadRequestException('上传文件不存在或已失效');
    }
    const ext = path.extname(fileName).toLowerCase();
    if (!['.xlsx', '.xls', '.csv'].includes(ext)) {
      throw new BadRequestException('仅支持 .xlsx / .xls / .csv 格式');
    }
    const signature = fs.readFileSync(filePath, { encoding: null }).subarray(0, 8);
    const isZip = signature.length >= 4 && signature[0] === 0x50 && signature[1] === 0x4b && signature[2] === 0x03 && signature[3] === 0x04;
    const isOle = signature.length >= 8 && signature.equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]));
    if (ext === '.xlsx' && !isZip) {
      throw new BadRequestException('文件内容与扩展名不匹配');
    }
    if (ext === '.xls' && !isOle) {
      throw new BadRequestException('文件内容与扩展名不匹配');
    }
  }

  private getParsedSheetsFromConfig(config: Record<string, unknown>): ParsedFileSheet[] {
    const sheets = (config.sheets as ParsedFileSheet[]) ?? [];
    return Array.isArray(sheets) ? sheets.filter((sheet) => !!sheet?.sheetName) : [];
  }

  private isFileSourceType(srcType?: string): boolean {
    const normalized = this.normalizeSourceType(srcType);
    return normalized === "excel" || normalized === "csv";
  }

  private isDatabaseSourceType(srcType?: string): boolean {
    const normalized = this.normalizeSourceType(srcType);
    return normalized === "postgresql" || normalized === "mysql";
  }

  private async refreshExcelDatasetContent(
    source: DataSourceEntity,
    dataset: DatasetEntity,
    tableNames?: string[],
    parsedSheets?: ParsedFileSheetWithRows[],
  ) {
    const config = source.configJson as Record<string, unknown>;
    const parsed = parsedSheets ?? this.loadExcelRowsForSource(config);
    const parsedConfigSheets = this.stripSheetRows(parsed);
    config.sheets = parsedConfigSheets.map((s) => ({ sheetName: s.sheetName, rowCount: s.rowCount, columns: s.columns }));
    config.parseStatus = parsedConfigSheets.length > 0 ? "success" : "warning";
    config.parseMessage = parsedConfigSheets.length > 0 ? "Parsed " + parsedConfigSheets.length + " sheets" : "Failed to parse";
    source.configJson = config;
    await this.dataSourceRepository.save(source);
    const sheetsToSync = this.selectFileSheets(parsed, tableNames);
    await this.ensureFileDatasetFields(dataset, this.stripSheetRows(sheetsToSync));
    for (const sheet of sheetsToSync) {
      const columnsForIngestion = sheet.columns.map((column) => ({ name: column.name, type: column.type }));
      const staged = await this.ingestion.ingestRows(dataset.id, sheet.sheetName, columnsForIngestion, sheet.rows);
      await this.commitStagedTable(staged);
    }
    dataset.status = DatasetStatus.ACTIVE;
    dataset.latestDataAt = new Date();
    await this.datasetRepository.save(dataset);
  }

  private loadExcelRowsForSource(config: Record<string, unknown>): ParsedFileSheetWithRows[] {
    const filePath = config.filePath as string | undefined;
    const resolvedFilePath = this.resolveUploadedFilePath(filePath);
    if (resolvedFilePath) {
      return this.resolveUnknownFileColumnTypes(config, this.parseFileSheets(resolvedFilePath));
    }
    const fileName = typeof config.fileName === "string" && config.fileName.trim() ? config.fileName : "Excel file";
    throw new BadRequestException(`Excel source file not found: ${fileName}`);
  }

  private resolveUploadedFilePath(filePath?: string): string | null {
    if (!filePath) return null;
    const candidates = path.isAbsolute(filePath)
      ? [filePath]
      : [
          path.resolve(process.cwd(), filePath),
          path.resolve(process.cwd(), "apps", "backend", filePath),
          path.resolve(__dirname, "..", "..", "..", "..", filePath),
        ];
    return candidates.find((candidate) => fs.existsSync(candidate)) ?? null;
  }

  private async applyDatasetRowPermissionWhere(
    datasetId: string,
    payload: {
      userId?: string;
      simulateUserId?: string;
      dashboardId?: string;
      chartId?: string;
      accessContext?: string;
    },
    whereParts: string[],
    params: unknown[],
  ) {
    const userId = payload.simulateUserId || payload.userId;
    if (!userId) {
      if (!isAiHtmlAccessContext(payload.accessContext)) return undefined;
      whereParts.push('1 = 0');
      return { denied: true, matchedRules: [] };
    }
    if (!this.permissionResolverService) {
      throw new Error("行权限解析服务未初始化，已拒绝返回未授权数据");
    }

    const fieldIndex = await this.getDatasetFieldIndex(datasetId);
    const resolved = await this.permissionResolverService.resolveRowPermission({
      userId,
      datasetId,
      dashboardId: payload.dashboardId,
      chartId: payload.chartId,
      tableAlias: "t0",
      availableFields: fieldIndex.availableFields,
      fieldMap: fieldIndex.fieldMap,
      startParamIndex: params.length + 1,
      accessContext: payload.accessContext,
    });

    if (resolved.whereSql) whereParts.push(resolved.whereSql);
    params.push(...resolved.params);

    return {
      denied: resolved.denied,
      matchedRules: resolved.matchedRules,
    };
  }

  private async getDatasetFieldIndex(datasetId: string): Promise<{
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

  private inferFileFieldType(value: unknown, columnName?: string): string {
    if (typeof value === "number" && this.isLikelyExcelDateColumn(columnName) && this.isExcelSerialDateValue(value)) return "date";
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
    assertSafeExpression(formula, "公式");
  }

  async onModuleInit() {
    // Legacy data migration deferred
  }
}
