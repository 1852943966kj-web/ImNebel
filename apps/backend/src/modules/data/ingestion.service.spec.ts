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
    const query = jest.fn().mockResolvedValue({ rows: [] });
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
    expect(sqls[0]).toContain('CREATE TABLE IF NOT EXISTS "ds_29__刷单汇总表"');
    expect(sqls[1]).toBe('TRUNCATE TABLE "ds_29__刷单汇总表"');
    expect(sqls[2]).toContain('INSERT INTO "ds_29__刷单汇总表"');
    expect(end).toHaveBeenCalled();
  });
});
