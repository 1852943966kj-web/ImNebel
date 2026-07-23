import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import * as XLSX from "xlsx";
import { DataService } from "./data.service";
import { CommonStatus, DatasetStatus, SyncTaskStatus } from "../../database";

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
  const queryRunner = {
    connect: jest.fn(),
    startTransaction: jest.fn(),
    commitTransaction: jest.fn(),
    rollbackTransaction: jest.fn(),
    release: jest.fn(),
    isTransactionActive: false,
    manager: {},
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
  return { service, dataSources, datasets, fields, syncTasks, ingestion };
}

describe("DataService Excel data sources", () => {
  it("tests an uploaded Excel source by reading parsed sheets instead of rejecting the type", async () => {
    const { service, dataSources } = createService();
    const source = await dataSources.save({
      sourceCode: "sales_excel",
      sourceName: "Sales Excel",
      sourceType: "Excel",
      connectionMode: "file",
      syncMode: "manual",
      status: CommonStatus.ACTIVE,
      configJson: {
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

    const result = await service.testConnection(source.id);

    expect(result).toEqual(expect.objectContaining({
      success: true,
      message: "Excel 文件已解析",
      database: "sales.xlsx",
      tableCount: 1,
      tables: ["Sales"],
    }));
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
});
