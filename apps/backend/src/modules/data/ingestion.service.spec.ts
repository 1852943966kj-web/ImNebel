import { Client } from "pg";
import { IngestionService } from "./ingestion.service";

jest.mock("pg", () => ({
  Client: jest.fn(),
}));

describe("IngestionService", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("refreshes file-ingested tables by truncating existing rows before inserting parsed rows", async () => {
    const query = jest.fn(async (sql: string) => {
      if (String(sql).includes("information_schema.columns")) return { rows: [] };
      return { rows: [] };
    });
    const connect = jest.fn().mockResolvedValue(undefined);
    const end = jest.fn().mockResolvedValue(undefined);
    (Client as unknown as jest.Mock).mockImplementation(() => ({ connect, query, end }));

    const service = new IngestionService();

    await service.ingestRows(
      "29",
      "刷单汇总表",
      [
        { name: "日期", type: "date" },
        { name: "商品ID", type: "number" },
        { name: "刷单总费用", type: "number" },
      ],
      [
        { 日期: "2026-06-01", 商品ID: "1057041588162", 刷单总费用: 130.56 },
      ],
    );

    const sqls = query.mock.calls.map((call) => String(call[0]));
    expect(sqls.some((sql) => sql.includes('CREATE TABLE IF NOT EXISTS "ds_29__刷单汇总表"'))).toBe(true);
    expect(sqls).toContain('TRUNCATE TABLE "ds_29__刷单汇总表"');
    expect(sqls.some((sql) => sql.includes('INSERT INTO "ds_29__刷单汇总表"'))).toBe(true);
    expect(end).toHaveBeenCalled();
  });

  it("recreates file-ingested tables when existing column types no longer match parsed Excel metadata", async () => {
    const query = jest.fn(async (sql: string) => {
      if (String(sql).includes("information_schema.columns")) {
        return { rows: [{ column_name: "月份", data_type: "numeric" }] };
      }
      return { rows: [] };
    });
    const connect = jest.fn().mockResolvedValue(undefined);
    const end = jest.fn().mockResolvedValue(undefined);
    (Client as unknown as jest.Mock).mockImplementation(() => ({ connect, query, end }));

    const service = new IngestionService();

    await service.ingestRows("29", "Sales", [{ name: "月份", type: "date" }], [{ 月份: "2025-12-01" }]);

    const sqls = query.mock.calls.map((call) => String(call[0]));
    expect(sqls).toContain('DROP TABLE IF EXISTS "ds_29__sales"');
    expect(sqls.some((sql) => sql.includes('"月份" TIMESTAMP'))).toBe(true);
  });
});
