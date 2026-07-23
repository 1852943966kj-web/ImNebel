import { Injectable, Logger } from "@nestjs/common";
import { Client } from "pg";
import { randomUUID } from "node:crypto";
import type { QueryRunner } from "typeorm";

interface ColumnDef {
  name: string;
  type: string;
  rawType?: string;
}

interface MySqlConfig {
  host: string;
  port: number;
  user: string;
  password: string;
  database: string;
}

interface PgConfig {
  host: string;
  port: number;
  user: string;
  password: string;
  database: string;
}

export type StagedIngestion = { datasetId: string; sourceTableId: string; liveTable: string; stagingTable: string; rowCount: number };

@Injectable()
export class IngestionService {
  private readonly logger = new Logger(IngestionService.name);
  private readonly BATCH_SIZE = 1000;

  /** Excel/CSV: write parsed rows to PG table */
  async ingestRows(
    datasetId: string,
    tableName: string,
    columns: ColumnDef[],
    rows: Record<string, unknown>[],
  ): Promise<StagedIngestion & { table: string }> {
    const staged = await this.stageRows(datasetId, tableName, columns, rows);
    return { ...staged, table: staged.stagingTable };
  }

  async stageRows(datasetId: string, tableName: string, columns: ColumnDef[], rows: Record<string, unknown>[]): Promise<StagedIngestion> {
    const liveTable = this.getIngestedTableName(datasetId, tableName);
    const stagingTable = this.stagingTableName(liveTable);
    const safeCols = columns.map((c) => ({
      name: this.safeColumnName(c.name),
      type: this.excelTypeToPg(c.type),
    }));
    const client = new Client({ connectionString: process.env["DATABASE_URL"] });
    await client.connect();
    try {
      const colDefs = safeCols.map((column) => this.q(column.name) + " " + column.type).join(",\n  ");
      await client.query("CREATE TABLE " + this.q(stagingTable) + " (\n  " + colDefs + "\n)");
      await this.batchInsert(stagingTable, safeCols, rows, client);
      return { datasetId, sourceTableId: tableName, liveTable, stagingTable, rowCount: rows.length };
    } catch (error) {
      await client.query("DROP TABLE IF EXISTS " + this.q(stagingTable)).catch(() => undefined);
      throw error;
    } finally { await client.end(); }
  }

  async swapStaging(prepared: StagedIngestion, queryRunner: QueryRunner): Promise<void> {
    const backup = prepared.liveTable + "__old_" + randomUUID().replace(/-/g, "");
    await queryRunner.query("ALTER TABLE IF EXISTS " + this.q(prepared.liveTable) + " RENAME TO " + this.q(backup));
    await queryRunner.query("ALTER TABLE " + this.q(prepared.stagingTable) + " RENAME TO " + this.q(prepared.liveTable));
    await queryRunner.query("DROP TABLE IF EXISTS " + this.q(backup));
  }

  async discardStaging(prepared: StagedIngestion): Promise<void> {
    const client = new Client({ connectionString: process.env["DATABASE_URL"] });
    await client.connect();
    try { await client.query("DROP TABLE IF EXISTS " + this.q(prepared.stagingTable)); }
    finally { await client.end(); }
  }

  /** MySQL: connect to external MySQL, read all rows, write to local PG */
  async ingestFromMySql(
    datasetId: string,
    tableName: string,
    mysqlConfig: MySqlConfig,
    sourceTable: string,
  ): Promise<StagedIngestion & { table: string }> {
    const liveTable = this.getIngestedTableName(datasetId, tableName);
    const pgTable = this.stagingTableName(liveTable);
    this.logger.log("Ingesting from MySQL " + mysqlConfig.database + "." + sourceTable + " -> " + pgTable);
    const mysql = require("mysql2/promise");
    const conn = await mysql.createConnection({
      host: mysqlConfig.host, port: mysqlConfig.port,
      user: mysqlConfig.user, password: mysqlConfig.password,
      database: mysqlConfig.database, connectTimeout: 30000,
    });
    let pgClient: Client | undefined;
    try {
      const [colRows] = await conn.query(
        "SELECT COLUMN_NAME AS column_name, DATA_TYPE AS data_type FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? ORDER BY ORDINAL_POSITION",
        [sourceTable],
      );
      const columns: ColumnDef[] = colRows.map((c: any) => ({
        name: c.column_name, type: this.mySqlTypeToPg(c.data_type), rawType: c.data_type,
      }));
      if (columns.length === 0) throw new Error("Table " + sourceTable + " has no columns");
      const safeCols = columns.map((c) => ({ name: this.safeColumnName(c.name), type: c.type }));
      pgClient = await this.createTable(pgTable, safeCols);
      this.logger.log("Ingesting MySQL table " + sourceTable + " using cursor pagination...");
      // Use primary key cursor for O(n) performance; fall back to OFFSET if no PK
      const pkResult = await conn.query("SHOW KEYS FROM `" + sourceTable + "` WHERE Key_name = 'PRIMARY'");
      const pkRows = pkResult[0] as Array<{ Column_name: string }>;
      let hasValidPk = false;
      let pkCol = "";
      if (pkRows.length > 0) {
        pkCol = pkRows[0].Column_name;
        hasValidPk = safeCols.some(c => c.name === this.safeColumnName(pkCol));
      }
      let ingested = 0;
      if (hasValidPk) {
        let lastPk: unknown = null;
        while (true) {
          let query: string;
          let params: unknown[];
          if (lastPk === null) {
            query = "SELECT * FROM `" + sourceTable + "` ORDER BY `" + pkCol + "` LIMIT " + this.BATCH_SIZE;
            params = [];
          } else {
            query = "SELECT * FROM `" + sourceTable + "` WHERE `" + pkCol + "` > ? ORDER BY `" + pkCol + "` LIMIT " + this.BATCH_SIZE;
            params = [lastPk];
          }
          const [dataRows] = await conn.query(query, params);
          const rows = (dataRows as Array<Record<string, unknown>>);
          if (rows.length === 0) break;
          const batch = rows.map((r) => ({ ...r }));
          await this.batchInsert(pgTable, safeCols, batch, pgClient);
          ingested += batch.length;
          lastPk = batch[batch.length - 1][pkCol];
        }
      } else {
        this.logger.warn("No primary key on " + sourceTable + ", using streaming (O(n) instead of OFFSET)");
        const streamConn = require("mysql2").createConnection({
          host: mysqlConfig.host, port: mysqlConfig.port,
          user: mysqlConfig.user, password: mysqlConfig.password,
          database: mysqlConfig.database, connectTimeout: 30000,
        });
        const streamQuery = streamConn.query("SELECT * FROM `" + sourceTable + "`");
        const stream = streamQuery.stream();
        let batch: Record<string, unknown>[] = [];
        let lastLog = Date.now();
        for await (const row of stream) {
          batch.push(row);
          if (batch.length >= this.BATCH_SIZE) {
            await this.batchInsert(pgTable, safeCols, batch, pgClient);
            ingested += batch.length;
            if (Date.now() - lastLog > 5000) {
              this.logger.log("Streamed " + ingested + " rows from " + sourceTable + "...");
              lastLog = Date.now();
            }
            batch = [];
          }
        }
        if (batch.length > 0) {
          await this.batchInsert(pgTable, safeCols, batch, pgClient);
          ingested += batch.length;
        }
        streamConn.end();
      }
      this.logger.log("Ingested " + ingested + " rows from " + sourceTable);
      return { table: pgTable, datasetId, sourceTableId: tableName, liveTable, stagingTable: pgTable, rowCount: ingested };
    } finally {
      if (pgClient) await pgClient.end().catch(() => undefined);
      await conn.end();
    }
  }

  /** External PG: connect, read all rows, write to local PG */
  async ingestFromExternalPg(
    datasetId: string, tableName: string,
    pgConfig: PgConfig, sourceTable: string,
  ): Promise<StagedIngestion & { table: string }> {
    const liveTable = this.getIngestedTableName(datasetId, tableName);
    const pgTable = this.stagingTableName(liveTable);
    const extClient = new Client({ host: pgConfig.host, port: pgConfig.port, user: pgConfig.user, password: pgConfig.password, database: pgConfig.database, connectionTimeoutMillis: 30000 });
    await extClient.connect();
    let pgClient: Client | undefined;
    let cursorTransaction = false;
    try {
      const colResult = await extClient.query("SELECT column_name, data_type FROM information_schema.columns WHERE table_schema='public' AND table_name=$1 ORDER BY ordinal_position", [sourceTable]);
      const columns: ColumnDef[] = colResult.rows.map((r: any) => ({ name: r.column_name, type: this.pgTypeNormalize(r.data_type), rawType: r.data_type }));
      if (columns.length === 0) throw new Error("Table has no columns");
      const safeCols = columns.map((c) => ({ name: this.safeColumnName(c.name), type: c.type }));
      pgClient = await this.createTable(pgTable, safeCols);
      this.logger.log("Ingesting PG table " + sourceTable + " using cursor pagination...");
      const pkResult = await extClient.query("SELECT a.attname FROM pg_index i JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = ANY(i.indkey) WHERE i.indrelid = $1::regclass AND i.indisprimary LIMIT 1", [sourceTable]);
      let hasValidPk = false;
      let pkCol = "";
      if (pkResult.rows.length > 0) {
        pkCol = pkResult.rows[0].attname;
        hasValidPk = safeCols.some(c => c.name === this.safeColumnName(pkCol));
      }
      let ingested = 0;
      if (hasValidPk) {
        let lastPk: unknown = null;
        while (true) {
          let query: string;
          let params: unknown[];
          if (lastPk === null) {
            query = "SELECT * FROM \"" + sourceTable + "\" ORDER BY \"" + pkCol + "\" LIMIT " + this.BATCH_SIZE;
            params = [];
          } else {
            query = "SELECT * FROM \"" + sourceTable + "\" WHERE \"" + pkCol + "\" > $1 ORDER BY \"" + pkCol + "\" LIMIT " + this.BATCH_SIZE;
            params = [lastPk];
          }
          const dataResult = await extClient.query(query, params);
          const rows = dataResult.rows;
          if (rows.length === 0) break;
          await this.batchInsert(pgTable, safeCols, rows, pgClient);
          ingested += rows.length;
          lastPk = rows[rows.length - 1][pkCol];
        }
      } else {
        this.logger.warn("No valid primary key on " + sourceTable + ", using server-side cursor (O(n) instead of OFFSET)");
        await extClient.query("BEGIN");
        cursorTransaction = true;
        await extClient.query("DECLARE ingest_cursor CURSOR FOR SELECT * FROM \"" + sourceTable + "\"");
        let lastLog = Date.now();
        while (true) {
          const dataResult = await extClient.query("FETCH " + this.BATCH_SIZE + " FROM ingest_cursor");
          if (dataResult.rows.length === 0) break;
          await this.batchInsert(pgTable, safeCols, dataResult.rows, pgClient);
          ingested += dataResult.rows.length;
          if (Date.now() - lastLog > 5000) {
            this.logger.log("Cursored " + ingested + " rows from " + sourceTable + "...");
            lastLog = Date.now();
          }
        }
        await extClient.query("CLOSE ingest_cursor");
        await extClient.query("COMMIT");
        cursorTransaction = false;
      }
      this.logger.log("Ingested " + ingested + " rows from " + sourceTable);
      return { table: pgTable, datasetId, sourceTableId: tableName, liveTable, stagingTable: pgTable, rowCount: ingested };
    } catch (error) {
      if (cursorTransaction) await extClient.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      if (pgClient) await pgClient.end().catch(() => undefined);
      await extClient.end();
    }
  }

  async dropIngestedTables(datasetId: string): Promise<void> {
    const client = new Client({ connectionString: process.env["DATABASE_URL"] });
    await client.connect();
    try {
      const pattern = "ds_" + datasetId + "__%";
      const result = await client.query("SELECT tablename FROM pg_tables WHERE schemaname='public' AND tablename LIKE $1", [pattern]);
      for (const t of result.rows) {
        await client.query("DROP TABLE IF EXISTS \"" + t.tablename + "\"");
        this.logger.log("Dropped table: " + t.tablename);
      }
    } finally { await client.end(); }
  }

  async getRowCount(datasetId: string, tableName: string): Promise<number> {
    const pgTable = this.getIngestedTableName(datasetId, tableName);
    const client = new Client({ connectionString: process.env["DATABASE_URL"] });
    await client.connect();
    try {
      const r = await client.query("SELECT COUNT(*) AS cnt FROM \"" + pgTable + "\"");
      return parseInt(r.rows[0]?.cnt ?? "0", 10);
    } catch { return 0; }
    finally { await client.end(); }
  }

  async tableExists(datasetId: string, tableName: string): Promise<boolean> {
    const pgTable = this.getIngestedTableName(datasetId, tableName);
    const client = new Client({ connectionString: process.env["DATABASE_URL"] });
    await client.connect();
    try {
      const r = await client.query("SELECT EXISTS (SELECT 1 FROM pg_tables WHERE schemaname='public' AND tablename=$1)", [pgTable]);
      return r.rows[0]?.exists ?? false;
    } catch { return false; }
    finally { await client.end(); }
  }

  getIngestedTableName(datasetId: string, tableName: string): string {
    const safe = tableName.replace(/[^a-zA-Z0-9_\u4e00-\u9fff]/g, "_").replace(/_+/g, "_").replace(/^_|_$/g, "").toLowerCase() || "default";
    return "ds_" + datasetId + "__" + safe;
  }

  safeColumnName(raw: string): string {
    return raw.replace(/[^a-zA-Z0-9_\u4e00-\u9fff]/g, "_").replace(/_+/g, "_").replace(/^_|_$/g, "") || "col";
  }

  private stagingTableName(liveTable: string): string { return liveTable + "__staging_" + randomUUID().replace(/-/g, ""); }
  private q(identifier: string): string { return '"' + identifier.replace(/"/g, '""') + '"'; }

  private excelTypeToPg(t: string): string {
    const n = t.toLowerCase();
    if (n === "integer") return "NUMERIC";
    if (n === "number") return "NUMERIC";
    if (n === "boolean") return "BOOLEAN";
    if (n === "date") return "TIMESTAMP";
    return "TEXT";
  }

  private mySqlTypeToPg(t: string): string {
    const n = t.toLowerCase();
    if (n.includes("int")) return "NUMERIC";
    if (n.includes("decimal") || n.includes("numeric") || n.includes("float") || n.includes("double") || n.includes("real")) return "NUMERIC";
    if (n.includes("bool") || n === "tinyint(1)") return "BOOLEAN";
    if (n.includes("date") || n.includes("time") || n.includes("timestamp")) return "TIMESTAMP";
    return "TEXT";
  }

  private pgTypeNormalize(t: string): string {
    const n = t.toLowerCase();
    if (n.includes("int") || n.includes("serial")) return "NUMERIC";
    if (n.includes("numeric") || n.includes("decimal") || n.includes("float") || n.includes("double") || n.includes("real") || n.includes("money")) return "NUMERIC";
    if (n.includes("bool")) return "BOOLEAN";
    if (n.includes("date") || n.includes("time") || n.includes("timestamp")) return "TIMESTAMP";
    return "TEXT";
  }

  private async createTable(pgTable: string, columns: Array<{ name: string; type: string }>, existingClient?: Client): Promise<Client> {
    const client = existingClient || new Client({ connectionString: process.env["DATABASE_URL"] });
    if (!existingClient) await client.connect();
    if (await this.shouldRecreateTable(client, pgTable, columns)) {
      await client.query("DROP TABLE IF EXISTS \"" + pgTable + "\"");
    }
    const colDefs = columns.map((c) => "\"" + c.name + "\" " + c.type).join(",\n  ");
    const sql = "CREATE TABLE IF NOT EXISTS \"" + pgTable + "\" (\n  " + colDefs + "\n)";
    await client.query(sql);
    return client;
  }

  private async shouldRecreateTable(client: Client, pgTable: string, columns: Array<{ name: string; type: string }>): Promise<boolean> {
    const result = await client.query(
      "SELECT column_name, data_type FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1",
      [pgTable],
    );
    if (result.rows.length === 0) return false;
    const existing = new Map<string, string>();
    for (const row of result.rows as Array<{ column_name: string; data_type: string }>) {
      existing.set(this.safeColumnName(row.column_name), this.pgTypeNormalize(row.data_type));
    }
    if (existing.size !== columns.length) return true;
    return columns.some((column) => existing.get(column.name) !== this.pgTypeNormalize(column.type));
  }

  private async batchInsert(pgTable: string, columns: Array<{ name: string; type: string }>, rows: Record<string, unknown>[], existingClient?: Client): Promise<void> {
    if (rows.length === 0) return;
    const client = existingClient || new Client({ connectionString: process.env["DATABASE_URL"] });
    if (!existingClient) await client.connect();
    const colNames = columns.map((c) => "\"" + c.name + "\"");
    // PG has a 65535 parameter limit per query; compute safe batch size
    const maxBatch = columns.length > 0 ? Math.floor(65535 / columns.length) : 1000;
    const effectiveBatch = Math.min(this.BATCH_SIZE, maxBatch);
    if (effectiveBatch < this.BATCH_SIZE) this.logger.warn("Reducing batch size to " + effectiveBatch + " for " + pgTable + " (" + columns.length + " columns)");
    for (let i = 0; i < rows.length; i += effectiveBatch) {
      const batch = rows.slice(i, i + effectiveBatch);
      const valuePlaceholders: string[] = [];
      const params: unknown[] = [];
      let paramIdx = 1;
      for (const r of batch) {
        const placeholders = columns.map(function(col) { params.push(r[col.name] ?? null); return "$" + (paramIdx++); });
        valuePlaceholders.push("(" + placeholders.join(", ") + ")");
      }
      const sql = "INSERT INTO \"" + pgTable + "\" (" + colNames.join(", ") + ") VALUES " + valuePlaceholders.join(", ");
      await client.query(sql, params);
    }
    if (!existingClient) await client.end();
  }
}
