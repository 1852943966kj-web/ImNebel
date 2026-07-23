import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import * as XLSX from "xlsx";
import { DataService } from "./data.service";
import { CommonStatus, DatasetStatus } from "../../database";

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
    const source = this.rows.filter((row) => this.matches(row, where));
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

function writeRealChineseSerialDateWorkbook(): string {
  const workbook = XLSX.utils.book_new();
  const dateSerial = (Date.UTC(2025, 11, 25) - Date.UTC(1899, 11, 30)) / 86400000;
  const monthSerial = (Date.UTC(2025, 11, 1) - Date.UTC(1899, 11, 30)) / 86400000;
  const sheet = XLSX.utils.aoa_to_sheet([
    ["日期", "月份", "sales"],
    [dateSerial, monthSerial, 120],
  ]);
  XLSX.utils.book_append_sheet(workbook, sheet, "Sales");
  const filePath = path.join(os.tmpdir(), `excel-real-chinese-serial-date-${Date.now()}-${Math.random()}.xlsx`);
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
  return { service, dataSources, datasets, fields, ingestion };
}

describe("DataService date regression handling", () => {
  it("recognizes real Chinese date and month column names as Excel serial dates", async () => {
    const { service, ingestion } = createService();
    const filePath = writeRealChineseSerialDateWorkbook();

    try {
      await service.createDataSourceWithFile({
        sourceCode: "real_chinese_serial_date_excel",
        sourceName: "Real Chinese Serial Date Excel",
        sourceType: "Excel",
        connectionMode: "file",
        syncMode: "manual",
        filePath,
        fileName: "real-chinese-serial-date.xlsx",
        fileSize: fs.statSync(filePath).size,
      });

      const ingestedRows = ingestion.ingestRows.mock.calls[0][3];
      const ingestedColumns = ingestion.ingestRows.mock.calls[0][2];
      expect(ingestedRows).toEqual([{ 日期: "2025-12-25", 月份: "2025-12-01", sales: 120 }]);
      expect(ingestedColumns).toEqual([
        { name: "日期", type: "date" },
        { name: "月份", type: "date" },
        { name: "sales", type: "integer" },
      ]);
    } finally {
      fs.rmSync(filePath, { force: true });
    }
  });

  it("updates existing non-date file fields to dates when the refreshed Excel metadata identifies them", async () => {
    const { service, dataSources, datasets, fields } = createService();
    const filePath = writeRealChineseSerialDateWorkbook();
    const source = await dataSources.save({
      sourceCode: "real_chinese_serial_date_excel",
      sourceName: "Real Chinese Serial Date Excel",
      sourceType: "Excel",
      connectionMode: "file",
      syncMode: "manual",
      status: CommonStatus.ACTIVE,
      configJson: { filePath, fileName: "real-chinese-serial-date.xlsx", sheets: [] },
    });
    const dataset = await datasets.save({
      datasetCode: "real_chinese_serial_date_excel_dataset",
      datasetName: "Real Chinese Serial Date Excel",
      sourceId: source.id,
      status: DatasetStatus.ACTIVE,
    });
    await fields.save({
      datasetId: dataset.id,
      physicalFieldName: "月份",
      businessFieldCode: "月份",
      businessFieldName: "月份",
      sourceTableName: "Sales",
      fieldType: "INTEGER",
      displayFormat: null,
      numberFormat: "0,0.00",
    });

    try {
      await service.syncDataSource(source.id, ["Sales"]);
      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(fields.rows.find((field) => field.physicalFieldName === "月份")?.fieldType).toBe("DATETIME");
      expect(fields.rows.find((field) => field.physicalFieldName === "月份")?.displayFormat).toBe("YYYY-MM-DD");
    } finally {
      fs.rmSync(filePath, { force: true });
    }
  });

  it("formats stored Excel serial date strings without treating them as calendar years", () => {
    const { service } = createService();

    const rows = (service as any).formatDatasetRowsForOutput(
      [{ 日期: "46016" }],
      [{ physicalFieldName: "日期", sourceTableName: "Sales", fieldType: "DATE", displayFormat: null }],
      "Sales",
    );

    expect(rows).toEqual([{ 日期: "2025-12-25" }]);
  });
});
