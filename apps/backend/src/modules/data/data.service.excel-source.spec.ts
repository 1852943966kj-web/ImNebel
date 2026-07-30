import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import * as XLSX from "xlsx";
import { DataService } from "./data.service";
import {
  CommonStatus,
  DataSourceEntity,
  DatasetEntity,
  DatasetFieldEntity,
  DatasetStatus,
  SyncTaskStatus,
} from "../../database";

type EntityRecord = Record<string, any>;

class MemoryRepository<T extends EntityRecord> {
  public rows: T[] = [];
  private nextId = 1;

  create(payload: Partial<T>): T {
    return payload as T;
  }

  async save(entity: T): Promise<T> {
    if (!entity.id) {
      entity.id = String(this.nextId++);
      entity.createdAt = entity.createdAt ?? new Date();
    }
    const index = this.rows.findIndex((item) => item.id === entity.id);
    if (index >= 0) this.rows[index] = entity;
    else this.rows.push(entity);
    return entity;
  }

  async findOne(options: { where: Partial<T> }): Promise<T | null> {
    return this.rows.find((row) => this.matches(row, options.where)) ?? null;
  }

  async find(options?: { where?: Partial<T>; order?: Record<string, "ASC" | "DESC">; take?: number }): Promise<T[]> {
    const where = options?.where ?? {};
    const source = Array.isArray(where)
      ? this.rows.filter((row) => where.some((item) => this.matches(row, item)))
      : this.rows.filter((row) => this.matches(row, where));
    return options?.take ? source.slice(0, options.take) : source;
  }

  async findAndCount(options?: { where?: Partial<T> | Partial<T>[]; skip?: number; take?: number }): Promise<[T[], number]> {
    const where = options?.where ?? {};
    const source = Array.isArray(where)
      ? this.rows.filter((row) => where.some((item) => this.matches(row, item)))
      : this.rows.filter((row) => this.matches(row, where));
    const skip = options?.skip ?? 0;
    const take = options?.take ?? source.length;
    return [source.slice(skip, skip + take), source.length];
  }

  async delete(where: Partial<T>): Promise<void> {
    this.rows = this.rows.filter((row) => !this.matches(row, where));
  }

  async remove(entity: T): Promise<T> {
    this.rows = this.rows.filter((row) => row.id !== entity.id);
    return entity;
  }

  private matches(row: T, where: Partial<T>): boolean {
    return Object.entries(where).every(([key, value]) => row[key] === value);
  }
}

function writeWorkbook(rows: Array<Record<string, unknown>>, sheetName = "Sales"): string {
  const workbook = XLSX.utils.book_new();
  const sheet = XLSX.utils.json_to_sheet(rows);
  XLSX.utils.book_append_sheet(workbook, sheet, sheetName);
  const filePath = path.join(os.tmpdir(), `excel-source-${Date.now()}-${Math.random()}.xlsx`);
  XLSX.writeFile(workbook, filePath);
  return filePath;
}

function writeBlankWorkbook(sheetName = "Sales"): string {
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([]), sheetName);
  const filePath = path.join(os.tmpdir(), `excel-blank-${Date.now()}-${Math.random()}.xlsx`);
  XLSX.writeFile(workbook, filePath);
  return filePath;
}

function writeArrayWorkbook(rows: unknown[][], sheetName = "Sales"): string {
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(rows), sheetName);
  const filePath = path.join(os.tmpdir(), `excel-array-${Date.now()}-${Math.random()}.xlsx`);
  XLSX.writeFile(workbook, filePath);
  return filePath;
}

function writeManagedWorkbook(rows: Array<Record<string, unknown>>, sheetName = "Sales"): string {
  const temporary = writeWorkbook(rows, sheetName);
  const uploadDirectory = path.resolve(process.cwd(), "uploads", "data-sources");
  fs.mkdirSync(uploadDirectory, { recursive: true });
  const managed = path.join(uploadDirectory, `managed-${Date.now()}-${Math.random()}.xlsx`);
  fs.copyFileSync(temporary, managed);
  fs.rmSync(temporary, { force: true });
  return managed;
}

function writeDateWorkbook(): string {
  const workbook = XLSX.utils.book_new();
  const serialDate = (Date.UTC(2026, 5, 1) - Date.UTC(1899, 11, 30)) / 86400000;
  const sheet = XLSX.utils.aoa_to_sheet([
    ["date", "sales"],
    [serialDate, 120],
  ]);
  sheet["A2"].z = "yyyy-mm-dd";
  XLSX.utils.book_append_sheet(workbook, sheet, "Sales");
  const filePath = path.join(os.tmpdir(), `excel-date-${Date.now()}-${Math.random()}.xlsx`);
  XLSX.writeFile(workbook, filePath);
  return filePath;
}

function writeSerialDateWorkbookWithoutDateFormat(): string {
  const workbook = XLSX.utils.book_new();
  const dateSerial = (Date.UTC(2026, 0, 25) - Date.UTC(1899, 11, 30)) / 86400000;
  const monthSerial = (Date.UTC(2026, 0, 1) - Date.UTC(1899, 11, 30)) / 86400000;
  const sheet = XLSX.utils.aoa_to_sheet([
    ["日期", "月份", "sales"],
    [dateSerial, monthSerial, 120],
  ]);
  XLSX.utils.book_append_sheet(workbook, sheet, "Sales");
  const filePath = path.join(os.tmpdir(), `excel-serial-date-${Date.now()}-${Math.random()}.xlsx`);
  XLSX.writeFile(workbook, filePath);
  return filePath;
}

function createService() {
  const dataSources = new MemoryRepository<any>();
  const datasets = new MemoryRepository<any>();
  const fields = new MemoryRepository<any>();
  const mappings = new MemoryRepository<any>();
  const computed = new MemoryRepository<any>();
  const syncTasks = new MemoryRepository<any>();
  const dashboards = new MemoryRepository<any>();
  const ingestion = {
    ingestRows: jest.fn(async (datasetId: string, tableName: string, _columns: any[], rows: any[]) => {
      const liveTable = `ds_${datasetId}__${tableName}`;
      return {
        datasetId,
        sourceTableId: tableName,
        liveTable,
        stagingTable: `${liveTable}__staging_test`,
        table: `${liveTable}__staging_test`,
        rowCount: rows.length,
      };
    }),
    swapStaging: jest.fn(),
    discardStaging: jest.fn(),
    dropIngestedTables: jest.fn(),
    getIngestedTableName: jest.fn((datasetId: string, tableName: string) => `ds_${datasetId}__${tableName}`),
    getRowCount: jest.fn(async () => 0),
    tableExists: jest.fn(async () => false),
  };
  let transactionSnapshot: { dataSources: any[]; datasets: any[]; fields: any[] } | null = null;
  const queryRunner: any = {
    connect: jest.fn(),
    startTransaction: jest.fn(async () => {
      transactionSnapshot = structuredClone({
        dataSources: dataSources.rows,
        datasets: datasets.rows,
        fields: fields.rows,
      });
      queryRunner.isTransactionActive = true;
    }),
    commitTransaction: jest.fn(async () => {
      transactionSnapshot = null;
      queryRunner.isTransactionActive = false;
    }),
    rollbackTransaction: jest.fn(async () => {
      if (transactionSnapshot) {
        dataSources.rows = transactionSnapshot.dataSources;
        datasets.rows = transactionSnapshot.datasets;
        fields.rows = transactionSnapshot.fields;
      }
      transactionSnapshot = null;
      queryRunner.isTransactionActive = false;
    }),
    release: jest.fn(),
    isTransactionActive: false,
    manager: {
      getRepository: jest.fn((entity: unknown) => {
        if (entity === DataSourceEntity) return dataSources;
        if (entity === DatasetEntity) return datasets;
        if (entity === DatasetFieldEntity) return fields;
        throw new Error("Unexpected transaction repository");
      }),
    },
  };
  const service = new DataService(
    dataSources as any,
    datasets as any,
    fields as any,
    mappings as any,
    computed as any,
    syncTasks as any,
    dashboards as any,
    ingestion as any,
    undefined,
    undefined,
    undefined,
    undefined,
    { createQueryRunner: jest.fn(() => queryRunner) } as any,
    { commitDataRevision: jest.fn().mockResolvedValue("1") } as any,
  );
  return { service, dataSources, datasets, fields, syncTasks, ingestion, queryRunner };
}

describe("DataService Excel data sources", () => {
  it("rejects a workbook whose worksheets contain no real headers", async () => {
    const { service, dataSources } = createService();
    const filePath = writeBlankWorkbook();
    const source = await dataSources.save({
      sourceCode: "blank_excel",
      sourceName: "Blank Excel",
      sourceType: "Excel",
      configJson: { filePath, fileName: "blank.xlsx", sheets: [] },
    });

    try {
      await expect(service.testConnection(source.id)).resolves.toEqual(expect.objectContaining({
        success: false,
        tables: [],
        tableCount: 0,
      }));
    } finally {
      fs.rmSync(filePath, { force: true });
    }
  });

  it("does not create a data source from a workbook with no valid worksheets", async () => {
    const { service, dataSources } = createService();
    const filePath = writeBlankWorkbook();

    try {
      await expect(service.createDataSourceWithFile({
        sourceCode: "blank_upload",
        sourceName: "Blank Upload",
        sourceType: "Excel",
        connectionMode: "file",
        syncMode: "manual",
        filePath,
        fileName: "blank.xlsx",
        fileSize: fs.statSync(filePath).size,
      })).rejects.toThrow("没有可用工作表");

      expect(dataSources.rows).toEqual([]);
    } finally {
      fs.rmSync(filePath, { force: true });
    }
  });

  it("marks manual sync failed when the current workbook has no valid worksheets", async () => {
    const { service, dataSources, datasets, syncTasks } = createService();
    const filePath = writeBlankWorkbook();
    const source = await dataSources.save({
      sourceCode: "blank_sync",
      sourceName: "Blank Sync",
      sourceType: "Excel",
      configJson: { filePath, fileName: "blank.xlsx", sheets: [] },
    });

    try {
      const task = await service.syncDataSource(source.id);
      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(syncTasks.rows.find((item) => item.id === task.id)).toEqual(expect.objectContaining({
        status: SyncTaskStatus.FAILED,
        errorMessage: expect.stringContaining("没有可用工作表"),
      }));
      expect(datasets.rows).toEqual([]);
    } finally {
      fs.rmSync(filePath, { force: true });
    }
  });

  it("infers each column from non-empty values across sparse rows", () => {
    const { service } = createService();
    const filePath = writeArrayWorkbook([
      ["region", "sales", "units", "empty_note", "sale_date", "mixed_value"],
      ["East", null, null, null, null, 1],
      ["West", 120, 12, null, "2026-07-01", "n/a"],
      ["South", 125.5, 13, null, "2026-07-02", 2],
    ]);

    try {
      const [sheet] = (service as any).parseFileSheets(filePath);
      expect(sheet.columns).toEqual([
        expect.objectContaining({ name: "region", type: "string", sampleValue: "East" }),
        expect.objectContaining({ name: "sales", type: "number", sampleValue: 120 }),
        expect.objectContaining({ name: "units", type: "integer", sampleValue: 12 }),
        expect.objectContaining({ name: "empty_note", type: "unknown", sampleValue: null }),
        expect.objectContaining({ name: "sale_date", type: "date", sampleValue: "2026-07-01" }),
        expect.objectContaining({ name: "mixed_value", type: "string", sampleValue: 1 }),
      ]);
    } finally {
      fs.rmSync(filePath, { force: true });
    }
  });

  it("tests an uploaded Excel source by reading parsed sheets instead of rejecting the type", async () => {
    const { service, dataSources } = createService();
    const filePath = writeWorkbook([{ region: "East", sales: 120 }]);
    const source = await dataSources.save({
      sourceCode: "sales_excel",
      sourceName: "Sales Excel",
      sourceType: "Excel",
      connectionMode: "file",
      syncMode: "manual",
      status: CommonStatus.ACTIVE,
      configJson: {
        filePath,
        fileName: "sales.xlsx",
        sheets: [
          {
            sheetName: "Sales",
            rowCount: 2,
            columns: [{ name: "region", type: "string", sampleValue: "East" }],
          },
        ],
      },
    });

    try {
      const result = await service.testConnection(source.id);

      expect(result).toEqual(expect.objectContaining({
        success: true,
        message: "Excel 文件已解析",
        database: "sales.xlsx",
        tableCount: 1,
        tables: ["Sales"],
      }));
    } finally {
      fs.rmSync(filePath, { force: true });
    }
  });

  it("discovers the current Excel worksheets during the pre-sync check", async () => {
    const { service, dataSources } = createService();
    const filePath = writeWorkbook([{ region: "North", sales: 260 }], "Current Sales");
    const source = await dataSources.save({
      sourceCode: "sales_excel",
      sourceName: "Sales Excel",
      sourceType: "Excel",
      connectionMode: "file",
      syncMode: "manual",
      status: CommonStatus.ACTIVE,
      configJson: {
        filePath,
        fileName: "sales.xlsx",
        sheets: [{ sheetName: "Stale Sales", rowCount: 1, columns: [] }],
      },
    });

    try {
      await expect(service.testConnection(source.id)).resolves.toEqual(expect.objectContaining({
        success: true,
        tableCount: 1,
        tables: ["Current Sales"],
      }));
    } finally {
      fs.rmSync(filePath, { force: true });
    }
  });

  it("repairs mojibake Excel file names before returning connection metadata", async () => {
    const { service, dataSources } = createService();
    const mojibakeFileName = Buffer.from("BI手动更新表.xlsx", "utf8").toString("latin1");
    const source = await dataSources.save({
      sourceCode: "sales_excel",
      sourceName: "Sales Excel",
      sourceType: "Excel",
      connectionMode: "file",
      syncMode: "manual",
      status: CommonStatus.ACTIVE,
      configJson: {
        fileName: mojibakeFileName,
        sheets: [{ sheetName: "Sales", rowCount: 1, columns: [] }],
      },
    });

    const result = await service.testConnection(source.id);

    expect(result.database).toBe("BI手动更新表.xlsx");
  });

  it("returns readable Chinese messages for data source and computed field operations", async () => {
    const { service, dataSources } = createService();
    const source = await dataSources.save({
      sourceCode: "oracle_source",
      sourceName: "Oracle Source",
      sourceType: "Oracle",
      connectionMode: "database",
      syncMode: "manual",
      status: CommonStatus.ACTIVE,
      configJson: {},
    });

    await expect(service.validateComputedField({ formulaExpr: "DROP TABLE users" } as any))
      .rejects
      .toThrow("公式包含不安全内容");

    await expect(service.validateComputedField({ formulaExpr: "sales + 1" } as any))
      .resolves
      .toEqual({ valid: true, message: "公式语法正确" });

    await expect(service.testConnection(source.id))
      .resolves
      .toEqual(expect.objectContaining({
        success: false,
        message: "不支持的数据源类型：Oracle",
      }));

    await expect(service.deleteDataSource(source.id))
      .resolves
      .toEqual({ success: true, message: "数据源已删除" });
  });

  it("keeps Excel date-formatted cells as dates instead of serial numbers", async () => {
    const { service, ingestion } = createService();
    const filePath = writeDateWorkbook();

    try {
      await service.createDataSourceWithFile({
        sourceCode: "date_excel",
        sourceName: "Date Excel",
        sourceType: "Excel",
        connectionMode: "file",
        syncMode: "manual",
        filePath,
        fileName: "date.xlsx",
        fileSize: fs.statSync(filePath).size,
      });

      const ingestedRows = ingestion.ingestRows.mock.calls[0][3];
      const ingestedColumns = ingestion.ingestRows.mock.calls[0][2];
      expect(ingestedRows).toEqual([{ date: "2026-06-01", sales: 120 }]);
      expect(ingestedColumns).toEqual([{ name: "date", type: "date" }, { name: "sales", type: "integer" }]);
    } finally {
      fs.rmSync(filePath, { force: true });
    }
  });

  it("defaults file source modes when upload payload contains string undefined", async () => {
    const { service, dataSources } = createService();
    const filePath = writeWorkbook([{ region: "East", sales: 120 }]);

    try {
      const source = await service.createDataSourceWithFile({
        sourceCode: "undefined_modes_excel",
        sourceName: "Undefined Modes Excel",
        sourceType: "Excel",
        connectionMode: "undefined",
        syncMode: "undefined",
        filePath,
        fileName: "sales.xlsx",
        fileSize: fs.statSync(filePath).size,
      });

      expect(source.connectionMode).toBe("file");
      expect(source.syncMode).toBe("manual");
      expect(dataSources.rows[0].connectionMode).toBe("file");
      expect(dataSources.rows[0].syncMode).toBe("manual");
    } finally {
      fs.rmSync(filePath, { force: true });
    }
  });

  it("recognizes unformatted Excel serial dates from date-like column names", async () => {
    const { service, ingestion } = createService();
    const filePath = writeSerialDateWorkbookWithoutDateFormat();

    try {
      await service.createDataSourceWithFile({
        sourceCode: "serial_date_excel",
        sourceName: "Serial Date Excel",
        sourceType: "Excel",
        connectionMode: "file",
        syncMode: "manual",
        filePath,
        fileName: "serial-date.xlsx",
        fileSize: fs.statSync(filePath).size,
      });

      const ingestedRows = ingestion.ingestRows.mock.calls[0][3];
      const ingestedColumns = ingestion.ingestRows.mock.calls[0][2];
      expect(ingestedRows).toEqual([{ 日期: "2026-01-25", 月份: "2026-01-01", sales: 120 }]);
      expect(ingestedColumns).toEqual([
        { name: "日期", type: "date" },
        { name: "月份", type: "date" },
        { name: "sales", type: "integer" },
      ]);
    } finally {
      fs.rmSync(filePath, { force: true });
    }
  });

  it("rejects files whose content signature does not match the xlsx extension", async () => {
    const { service, dataSources } = createService();
    const filePath = path.join(os.tmpdir(), `fake-xlsx-${Date.now()}-${Math.random()}.xlsx`);
    fs.writeFileSync(filePath, "region,sales\nEast,120\n", "utf8");

    try {
      await expect(service.createDataSourceWithFile({
        sourceCode: "fake_xlsx",
        sourceName: "Fake Xlsx",
        sourceType: "Excel",
        connectionMode: "file",
        syncMode: "manual",
        filePath,
        fileName: "fake.xlsx",
        fileSize: fs.statSync(filePath).size,
      })).rejects.toThrow("文件内容与扩展名不匹配");
      expect(dataSources.rows).toHaveLength(0);
    } finally {
      fs.rmSync(filePath, { force: true });
    }
  });

  it("creates fields and ingests rows when a manual dataset is linked to an Excel source", async () => {
    const { service, dataSources, fields, ingestion } = createService();
    const filePath = writeWorkbook([
      { region: "East", sales: 120 },
      { region: "West", sales: 80 },
    ]);
    const source = await dataSources.save({
      sourceCode: "sales_excel",
      sourceName: "Sales Excel",
      sourceType: "Excel",
      connectionMode: "file",
      syncMode: "manual",
      status: CommonStatus.ACTIVE,
      configJson: {
        filePath,
        fileName: "sales.xlsx",
        sheets: [
          {
            sheetName: "Sales",
            rowCount: 2,
            columns: [
              { name: "region", type: "string", sampleValue: "East" },
              { name: "sales", type: "number", sampleValue: 120 },
            ],
          },
        ],
      },
    });

    try {
      const dataset = await service.createDataset({
        datasetCode: "manual_sales",
        datasetName: "Manual Sales",
        sourceId: source.id,
      });

      expect(dataset.status).toBe(DatasetStatus.ACTIVE);
      expect(fields.rows.map((field) => field.physicalFieldName)).toEqual(["region", "sales"]);
      expect(ingestion.ingestRows).toHaveBeenCalledWith(
        dataset.id,
        "Sales",
        [{ name: "region", type: "string" }, { name: "sales", type: "integer" }],
        [{ region: "East", sales: 120 }, { region: "West", sales: 80 }],
      );
    } finally {
      fs.rmSync(filePath, { force: true });
    }
  });

  it("refreshes Excel metadata and rows during manual sync instead of staying in running state", async () => {
    const { service, dataSources, datasets, syncTasks, ingestion } = createService();
    const filePath = writeWorkbook([{ region: "East", sales: 120 }]);
    const source = await dataSources.save({
      sourceCode: "sales_excel",
      sourceName: "Sales Excel",
      sourceType: "Excel",
      connectionMode: "file",
      syncMode: "manual",
      status: CommonStatus.ACTIVE,
      configJson: {
        filePath,
        fileName: "sales.xlsx",
        sheets: [
          {
            sheetName: "Sales",
            rowCount: 1,
            columns: [
              { name: "region", type: "string", sampleValue: "East" },
              { name: "sales", type: "number", sampleValue: 120 },
            ],
          },
        ],
      },
    });
    const dataset = await datasets.save({
      datasetCode: "sales_excel_dataset",
      datasetName: "Sales Excel",
      sourceId: source.id,
      status: DatasetStatus.ACTIVE,
    });

    try {
      const task = await service.syncDataSource(source.id, ["Sales"]);
      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(syncTasks.rows.find((item) => item.id === task.id)?.status).toBe(SyncTaskStatus.SUCCESS);
      expect(syncTasks.rows.find((item) => item.id === task.id)?.progressMessage).toContain("Excel 同步完成");
      expect(dataSources.rows[0].lastSyncAt).toBeInstanceOf(Date);
      expect(ingestion.ingestRows).toHaveBeenCalledWith(
        dataset.id,
        "Sales",
        [{ name: "region", type: "string" }, { name: "sales", type: "integer" }],
        [{ region: "East", sales: 120 }],
      );
    } finally {
      fs.rmSync(filePath, { force: true });
    }
  });

  it("creates the default dataset when a legacy Excel source has none during manual sync", async () => {
    const { service, dataSources, datasets, syncTasks, ingestion } = createService();
    const filePath = writeWorkbook([{ region: "East", sales: 120 }]);
    const source = await dataSources.save({
      sourceCode: "legacy_excel",
      sourceName: "Legacy Excel",
      sourceType: "Excel",
      connectionMode: "file",
      syncMode: "manual",
      status: CommonStatus.ACTIVE,
      configJson: { filePath, fileName: "legacy.xlsx", sheets: [] },
    });

    try {
      const task = await service.syncDataSource(source.id, ["Sales"]);
      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(syncTasks.rows.find((item) => item.id === task.id)?.status).toBe(SyncTaskStatus.SUCCESS);
      expect(datasets.rows).toEqual([
        expect.objectContaining({ sourceId: source.id, datasetCode: "legacy_excel_dataset" }),
      ]);
      expect(ingestion.ingestRows).toHaveBeenCalledWith(
        datasets.rows[0].id,
        "Sales",
        expect.any(Array),
        [{ region: "East", sales: 120 }],
      );
    } finally {
      fs.rmSync(filePath, { force: true });
    }
  });

  it("replaces an existing Excel source file and refreshes its linked datasets", async () => {
    const { service, dataSources, datasets, ingestion } = createService();
    const oldFilePath = writeManagedWorkbook([{ region: "East", sales: 120 }]);
    const newFilePath = writeWorkbook([{ region: "North", sales: 260 }]);
    const source = await dataSources.save({
      sourceCode: "sales_excel",
      sourceName: "Sales Excel",
      sourceType: "Excel",
      connectionMode: "file",
      syncMode: "manual",
      status: CommonStatus.ACTIVE,
      configJson: {
        filePath: oldFilePath,
        fileName: "old-sales.xlsx",
        sheets: [{ sheetName: "Sales", rowCount: 1, columns: [] }],
      },
    });
    const dataset = await datasets.save({
      datasetCode: "sales_excel_dataset",
      datasetName: "Sales Excel",
      sourceId: source.id,
      status: DatasetStatus.ACTIVE,
    });

    try {
      const result = await service.replaceDataSourceFile(source.id, {
        sourceName: "Sales Excel Updated",
        connectionMode: "file",
        syncMode: "manual",
        filePath: newFilePath,
        fileName: "new-sales.xlsx",
        fileSize: fs.statSync(newFilePath).size,
      }, "admin1");

      expect(result.id).toBe(source.id);
      expect(dataSources.rows).toHaveLength(1);
      expect(dataSources.rows[0]).toEqual(expect.objectContaining({
        sourceName: "Sales Excel Updated",
        configJson: expect.objectContaining({ filePath: newFilePath, fileName: "new-sales.xlsx" }),
      }));
      expect(ingestion.ingestRows).toHaveBeenLastCalledWith(
        dataset.id,
        "Sales",
        [{ name: "region", type: "string" }, { name: "sales", type: "integer" }],
        [{ region: "North", sales: 260 }],
      );
      expect(fs.existsSync(oldFilePath)).toBe(false);
    } finally {
      fs.rmSync(oldFilePath, { force: true });
      fs.rmSync(newFilePath, { force: true });
    }
  });

  it("preserves an existing numeric column type when replacement rows leave that column empty", async () => {
    const { service, dataSources, datasets, ingestion } = createService();
    const oldFilePath = writeWorkbook([{ region: "East", sales: 120 }]);
    const newFilePath = writeArrayWorkbook([
      ["region", "sales"],
      ["North", null],
    ]);
    const source = await dataSources.save({
      sourceCode: "sparse_excel",
      sourceName: "Sparse Excel",
      sourceType: "Excel",
      configJson: {
        filePath: oldFilePath,
        fileName: "old.xlsx",
        sheets: [{
          sheetName: "Sales",
          rowCount: 1,
          columns: [
            { name: "region", type: "string", sampleValue: "East" },
            { name: "sales", type: "integer", sampleValue: 120 },
          ],
        }],
      },
    });
    const dataset = await datasets.save({
      datasetCode: "sparse_excel_dataset",
      datasetName: "Sparse Excel",
      sourceId: source.id,
      status: DatasetStatus.ACTIVE,
    });

    try {
      await expect(service.replaceDataSourceFile(source.id, {
        filePath: newFilePath,
        fileName: "new.xlsx",
        fileSize: fs.statSync(newFilePath).size,
      })).resolves.toEqual(expect.objectContaining({ id: source.id }));

      expect(ingestion.ingestRows).toHaveBeenCalledWith(
        dataset.id,
        "Sales",
        [{ name: "region", type: "string" }, { name: "sales", type: "integer" }],
        [{ region: "North", sales: null }],
      );
    } finally {
      fs.rmSync(oldFilePath, { force: true });
      fs.rmSync(newFilePath, { force: true });
    }
  });

  it("returns the committed Excel replacement when operation logging fails afterward", async () => {
    const { service, dataSources, datasets, queryRunner } = createService();
    const oldFilePath = writeManagedWorkbook([{ region: "East", sales: 120 }]);
    const newFilePath = writeWorkbook([{ region: "North", sales: 260 }]);
    const source = await dataSources.save({
      sourceCode: "logged_excel",
      sourceName: "Logged Excel",
      sourceType: "Excel",
      connectionMode: "file",
      syncMode: "manual",
      status: CommonStatus.ACTIVE,
      configJson: {
        filePath: oldFilePath,
        fileName: "old.xlsx",
        sheets: [{
          sheetName: "Sales",
          rowCount: 1,
          columns: [
            { name: "region", type: "string", sampleValue: "East" },
            { name: "sales", type: "integer", sampleValue: 120 },
          ],
        }],
      },
    });
    await datasets.save({
      datasetCode: "logged_excel_dataset",
      datasetName: "Logged Excel",
      sourceId: source.id,
      status: DatasetStatus.ACTIVE,
    });
    (service as any).operationLogRepository = {
      create: jest.fn((value: unknown) => value),
      save: jest.fn().mockRejectedValue(new Error("audit storage unavailable")),
    };

    try {
      await expect(service.replaceDataSourceFile(source.id, {
        filePath: newFilePath,
        fileName: "new.xlsx",
        fileSize: fs.statSync(newFilePath).size,
      }, "admin1")).resolves.toEqual(expect.objectContaining({ id: source.id }));

      expect(queryRunner.commitTransaction).toHaveBeenCalledTimes(1);
      expect(dataSources.rows[0].configJson.filePath).toBe(newFilePath);
      expect(fs.existsSync(oldFilePath)).toBe(false);
    } finally {
      fs.rmSync(oldFilePath, { force: true });
      fs.rmSync(newFilePath, { force: true });
    }
  });

  it("keeps the old Excel source and live tables when staging a later dataset fails", async () => {
    const { service, dataSources, datasets, ingestion } = createService();
    const oldFilePath = writeWorkbook([{ region: "East", sales: 120 }]);
    const newFilePath = writeWorkbook([{ region: "North", sales: 260 }]);
    const source = await dataSources.save({
      sourceCode: "atomic_excel",
      sourceName: "Atomic Excel",
      sourceType: "Excel",
      connectionMode: "file",
      syncMode: "manual",
      status: CommonStatus.ACTIVE,
      configJson: {
        filePath: oldFilePath,
        fileName: "old.xlsx",
        sheets: [{
          sheetName: "Sales",
          rowCount: 1,
          columns: [
            { name: "region", type: "string", sampleValue: "East" },
            { name: "sales", type: "integer", sampleValue: 120 },
          ],
        }],
      },
    });
    await datasets.save({ datasetCode: "atomic_a", datasetName: "Atomic A", sourceId: source.id, status: DatasetStatus.ACTIVE });
    await datasets.save({ datasetCode: "atomic_b", datasetName: "Atomic B", sourceId: source.id, status: DatasetStatus.ACTIVE });
    let stageCall = 0;
    ingestion.ingestRows.mockImplementation(async (datasetId: string, tableName: string) => {
      stageCall += 1;
      if (stageCall === 2) throw new Error("second dataset staging failed");
      return {
        datasetId,
        sourceTableId: tableName,
        liveTable: `ds_${datasetId}__${tableName}`,
        stagingTable: `ds_${datasetId}__${tableName}__staging_test`,
        table: `ds_${datasetId}__${tableName}__staging_test`,
        rowCount: 1,
      };
    });

    try {
      await expect(service.replaceDataSourceFile(source.id, {
        filePath: newFilePath,
        fileName: "new.xlsx",
        fileSize: fs.statSync(newFilePath).size,
      })).rejects.toThrow("second dataset staging failed");

      expect(dataSources.rows[0].configJson.filePath).toBe(oldFilePath);
      expect(ingestion.swapStaging).not.toHaveBeenCalled();
      expect(ingestion.discardStaging).toHaveBeenCalledTimes(1);
    } finally {
      fs.rmSync(oldFilePath, { force: true });
      fs.rmSync(newFilePath, { force: true });
    }
  });

  it("does not leave a default dataset or fields when first replacement staging fails", async () => {
    const { service, dataSources, datasets, fields, ingestion, queryRunner } = createService();
    const oldFilePath = writeWorkbook([{ region: "East", sales: 120 }]);
    const newFilePath = writeWorkbook([{ region: "North", sales: 260 }]);
    const source = await dataSources.save({
      sourceCode: "legacy_without_dataset",
      sourceName: "Legacy Without Dataset",
      sourceType: "Excel",
      configJson: {
        filePath: oldFilePath,
        fileName: "old.xlsx",
        sheets: [{
          sheetName: "Sales",
          rowCount: 1,
          columns: [
            { name: "region", type: "string", sampleValue: "East" },
            { name: "sales", type: "integer", sampleValue: 120 },
          ],
        }],
      },
    });
    ingestion.ingestRows.mockRejectedValueOnce(new Error("first staging failed"));

    try {
      await expect(service.replaceDataSourceFile(source.id, {
        filePath: newFilePath,
        fileName: "new.xlsx",
        fileSize: fs.statSync(newFilePath).size,
      })).rejects.toThrow("first staging failed");

      expect(queryRunner.rollbackTransaction).toHaveBeenCalledTimes(1);
      expect(datasets.rows).toEqual([]);
      expect(fields.rows).toEqual([]);
      expect(dataSources.rows[0].configJson.filePath).toBe(oldFilePath);
    } finally {
      fs.rmSync(oldFilePath, { force: true });
      fs.rmSync(newFilePath, { force: true });
    }
  });

  it("rolls back every staged table when a later atomic swap fails", async () => {
    const { service, dataSources, datasets, ingestion, queryRunner } = createService();
    const oldFilePath = writeWorkbook([{ region: "East", sales: 120 }]);
    const newFilePath = writeWorkbook([{ region: "North", sales: 260 }]);
    const source = await dataSources.save({
      sourceCode: "swap_excel",
      sourceName: "Swap Excel",
      sourceType: "Excel",
      configJson: {
        filePath: oldFilePath,
        fileName: "old.xlsx",
        sheets: [{
          sheetName: "Sales",
          rowCount: 1,
          columns: [
            { name: "region", type: "string", sampleValue: "East" },
            { name: "sales", type: "integer", sampleValue: 120 },
          ],
        }],
      },
    });
    await datasets.save({ datasetCode: "swap_a", datasetName: "Swap A", sourceId: source.id, status: DatasetStatus.ACTIVE });
    await datasets.save({ datasetCode: "swap_b", datasetName: "Swap B", sourceId: source.id, status: DatasetStatus.ACTIVE });
    ingestion.swapStaging
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error("second swap failed"));

    try {
      await expect(service.replaceDataSourceFile(source.id, {
        filePath: newFilePath,
        fileName: "new.xlsx",
        fileSize: fs.statSync(newFilePath).size,
      })).rejects.toThrow("second swap failed");

      expect(queryRunner.rollbackTransaction).toHaveBeenCalledTimes(1);
      expect(queryRunner.commitTransaction).not.toHaveBeenCalled();
      expect(dataSources.rows[0].configJson.filePath).toBe(oldFilePath);
      expect(ingestion.discardStaging).toHaveBeenCalledTimes(2);
    } finally {
      fs.rmSync(oldFilePath, { force: true });
      fs.rmSync(newFilePath, { force: true });
    }
  });

  it("rejects an Excel replacement that removes an existing column", async () => {
    const { service, dataSources, ingestion } = createService();
    const oldFilePath = writeWorkbook([{ region: "East", sales: 120 }]);
    const newFilePath = writeManagedWorkbook([{ region: "North" }]);
    const source = await dataSources.save({
      sourceCode: "schema_excel",
      sourceName: "Schema Excel",
      sourceType: "Excel",
      configJson: {
        filePath: oldFilePath,
        fileName: "old.xlsx",
        sheets: [{
          sheetName: "Sales",
          rowCount: 1,
          columns: [
            { name: "region", type: "string", sampleValue: "East" },
            { name: "sales", type: "integer", sampleValue: 120 },
          ],
        }],
      },
    });

    try {
      await expect(service.replaceDataSourceFile(source.id, {
        filePath: newFilePath,
        fileName: "new.xlsx",
        fileSize: fs.statSync(newFilePath).size,
      })).rejects.toThrow("删除字段");
      expect(dataSources.rows[0].configJson.filePath).toBe(oldFilePath);
      expect(ingestion.ingestRows).not.toHaveBeenCalled();
      expect(fs.existsSync(newFilePath)).toBe(false);
    } finally {
      fs.rmSync(oldFilePath, { force: true });
      fs.rmSync(newFilePath, { force: true });
    }
  });

  it("rejects an Excel replacement that changes an existing column type", async () => {
    const { service, dataSources, ingestion } = createService();
    const oldFilePath = writeWorkbook([{ region: "East", sales: 120 }]);
    const newFilePath = writeWorkbook([{ region: "North", sales: "unknown" }]);
    const source = await dataSources.save({
      sourceCode: "type_excel",
      sourceName: "Type Excel",
      sourceType: "Excel",
      configJson: {
        filePath: oldFilePath,
        fileName: "old.xlsx",
        sheets: [{
          sheetName: "Sales",
          rowCount: 1,
          columns: [
            { name: "region", type: "string", sampleValue: "East" },
            { name: "sales", type: "integer", sampleValue: 120 },
          ],
        }],
      },
    });

    try {
      await expect(service.replaceDataSourceFile(source.id, {
        filePath: newFilePath,
        fileName: "new.xlsx",
        fileSize: fs.statSync(newFilePath).size,
      })).rejects.toThrow("字段类型变化");
      expect(dataSources.rows[0].configJson.filePath).toBe(oldFilePath);
      expect(ingestion.ingestRows).not.toHaveBeenCalled();
    } finally {
      fs.rmSync(oldFilePath, { force: true });
      fs.rmSync(newFilePath, { force: true });
    }
  });

  it("marks Excel sync failed when requested worksheets do not exist", async () => {
    const { service, dataSources, datasets, syncTasks, ingestion } = createService();
    const filePath = writeWorkbook([{ region: "East", sales: 120 }]);
    const source = await dataSources.save({
      sourceCode: "selection_excel",
      sourceName: "Selection Excel",
      sourceType: "Excel",
      configJson: { filePath, fileName: "selection.xlsx", sheets: [] },
    });
    await datasets.save({ datasetCode: "selection", datasetName: "Selection", sourceId: source.id, status: DatasetStatus.ACTIVE });

    try {
      const task = await service.syncDataSource(source.id, ["Missing Sheet"]);
      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(syncTasks.rows.find((item) => item.id === task.id)?.status).toBe(SyncTaskStatus.FAILED);
      expect(syncTasks.rows.find((item) => item.id === task.id)?.errorMessage).toContain("Missing Sheet");
      expect(ingestion.ingestRows).not.toHaveBeenCalled();
    } finally {
      fs.rmSync(filePath, { force: true });
    }
  });
});
