import * as os from "os";
import * as path from "path";
import { DataService } from "./data.service";
import { DatasetStatus, SyncTaskStatus } from "../../database";

type EntityRecord = Record<string, any>;

class MemoryRepository<T extends EntityRecord> {
  public rows: T[] = [];
  private nextId = 1;

  create(payload: Partial<T>): T {
    return payload as T;
  }

  async save(entity: T): Promise<T> {
    if (!entity.id) entity.id = String(this.nextId++);
    const index = this.rows.findIndex((item) => item.id === entity.id);
    if (index >= 0) this.rows[index] = entity;
    else this.rows.push(entity);
    return entity;
  }

  async find(options?: { where?: Partial<T> }): Promise<T[]> {
    const where = options?.where ?? {};
    return this.rows.filter((row) => Object.entries(where).every(([key, value]) => row[key] === value));
  }

  async findOne(options: { where: Partial<T> }): Promise<T | null> {
    return (await this.find(options))[0] ?? null;
  }

  async findAndCount(): Promise<[T[], number]> {
    return [this.rows, this.rows.length];
  }

  async delete(): Promise<void> {}

  async remove(entity: T): Promise<T> {
    return entity;
  }
}

function createService() {
  const dataSources = new MemoryRepository<any>();
  const datasets = new MemoryRepository<any>();
  datasets.rows.push({ id: "ds1", sourceId: "src1", datasetName: "Sales", status: DatasetStatus.ACTIVE });
  const syncTasks = new MemoryRepository<any>();
  const ingestion = {
    ingestRows: jest.fn(),
    dropIngestedTables: jest.fn(),
    getIngestedTableName: jest.fn((datasetId: string, tableName: string) => `ds_${datasetId}__${tableName}`),
    getRowCount: jest.fn(async () => 0),
    tableExists: jest.fn(async () => false),
  };
  const service = new DataService(
    dataSources as any,
    datasets as any,
    new MemoryRepository<any>() as any,
    new MemoryRepository<any>() as any,
    new MemoryRepository<any>() as any,
    syncTasks as any,
    new MemoryRepository<any>() as any,
    ingestion as any,
  );
  return { service, dataSources, syncTasks, ingestion };
}

describe("DataService missing Excel file sync handling", () => {
  it("rejects the pre-sync check when only stale worksheet metadata remains", async () => {
    const { service, dataSources } = createService();
    const missingFilePath = path.join(os.tmpdir(), `missing-excel-${Date.now()}.xlsx`);
    const source = await dataSources.save({
      id: "src1",
      sourceType: "Excel",
      configJson: {
        filePath: missingFilePath,
        fileName: "missing.xlsx",
        sheets: [{ sheetName: "Sales", rowCount: 2, columns: [{ name: "amount", type: "integer" }] }],
      },
    });

    await expect(service.testConnection(source.id)).resolves.toEqual(expect.objectContaining({
      success: false,
      message: expect.stringContaining("missing.xlsx"),
    }));
  });

  it("fails Excel sync instead of ingesting empty fallback metadata rows", async () => {
    const { service, dataSources, syncTasks, ingestion } = createService();
    const source = await dataSources.save({
      id: "src1",
      sourceType: "Excel",
      configJson: {
        filePath: path.join(os.tmpdir(), `missing-excel-${Date.now()}.xlsx`),
        fileName: "missing.xlsx",
        sheets: [{ sheetName: "Sales", rowCount: 2, columns: [{ name: "amount", type: "integer" }] }],
      },
    });
    const task = await syncTasks.save({
      id: "task1",
      sourceId: "src1",
      status: SyncTaskStatus.RUNNING,
      progressMessage: "Starting...",
    });

    await (service as any).runSyncWork("src1", undefined, source, task);

    expect(ingestion.ingestRows).not.toHaveBeenCalled();
    expect(task.status).toBe(SyncTaskStatus.FAILED);
    expect(task.errorMessage).toContain("missing.xlsx");
  });
});
