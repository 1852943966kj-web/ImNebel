import { Injectable } from '@nestjs/common';
import { Client, type QueryResultRow } from 'pg';
import type {
  DatabaseDiscoveryConnection,
  DiscoveredSchema,
  SchemaDiscoveryWarning,
} from './schema-discovery.types';
import {
  assembleDiscoveredSchema,
  nullableNumber,
  type RawColumnMetadata,
  type RawForeignKeyMetadata,
  type RawPrimaryKeyMetadata,
  type RawTableMetadata,
} from './schema-discovery.metadata';

const MAX_TABLES = 500;
const MAX_COLUMNS = 10000;
const MAX_CONSTRAINT_COLUMNS = 5000;

interface PostgresTableRow extends QueryResultRow {
  table_schema: string;
  table_name: string;
  table_type: string;
}

interface PostgresColumnRow extends QueryResultRow {
  table_schema: string;
  table_name: string;
  column_name: string;
  ordinal_position: number | string;
  data_type: string;
  udt_name: string | null;
  is_nullable: string;
  character_maximum_length: number | string | null;
  numeric_precision: number | string | null;
  numeric_scale: number | string | null;
}

interface PostgresPrimaryKeyRow extends QueryResultRow {
  table_schema: string;
  table_name: string;
  constraint_name: string;
  column_name: string;
  ordinal_position: number | string;
}

interface PostgresForeignKeyRow extends QueryResultRow {
  table_schema: string;
  table_name: string;
  constraint_name: string;
  column_name: string;
  foreign_table_schema: string;
  foreign_table_name: string;
  foreign_column_name: string;
  ordinal_position: number | string;
}

const TABLE_SQL = `
  SELECT table_schema, table_name, table_type
  FROM information_schema.tables
  WHERE table_schema NOT IN ('pg_catalog', 'information_schema')
    AND table_schema NOT LIKE 'pg_toast%'
    AND table_schema NOT LIKE 'pg_temp%'
    AND table_type IN ('BASE TABLE', 'VIEW')
  ORDER BY table_schema, table_name
  LIMIT 501
`;

const COLUMN_SQL = `
  SELECT table_schema, table_name, column_name, ordinal_position,
         data_type, udt_name, is_nullable, character_maximum_length,
         numeric_precision, numeric_scale
  FROM information_schema.columns
  WHERE table_schema NOT IN ('pg_catalog', 'information_schema')
    AND table_schema NOT LIKE 'pg_toast%'
    AND table_schema NOT LIKE 'pg_temp%'
  ORDER BY table_schema, table_name, ordinal_position
  LIMIT 10001
`;

const PRIMARY_KEY_SQL = `
  SELECT tc.table_schema, tc.table_name, tc.constraint_name,
         kcu.column_name, kcu.ordinal_position
  FROM information_schema.table_constraints tc
  JOIN information_schema.key_column_usage kcu
    ON kcu.constraint_catalog = tc.constraint_catalog
   AND kcu.constraint_schema = tc.constraint_schema
   AND kcu.constraint_name = tc.constraint_name
  WHERE tc.constraint_type = 'PRIMARY KEY'
    AND tc.table_schema NOT IN ('pg_catalog', 'information_schema')
  ORDER BY tc.table_schema, tc.table_name, kcu.ordinal_position
  LIMIT 5001
`;

const FOREIGN_KEY_SQL = `
  SELECT source_ns.nspname AS table_schema,
         source_table.relname AS table_name,
         con.conname AS constraint_name,
         source_column.attname AS column_name,
         target_ns.nspname AS foreign_table_schema,
         target_table.relname AS foreign_table_name,
         target_column.attname AS foreign_column_name,
         source_key.ordinality AS ordinal_position
  FROM pg_catalog.pg_constraint con
  JOIN pg_catalog.pg_class source_table ON source_table.oid = con.conrelid
  JOIN pg_catalog.pg_namespace source_ns ON source_ns.oid = source_table.relnamespace
  JOIN pg_catalog.pg_class target_table ON target_table.oid = con.confrelid
  JOIN pg_catalog.pg_namespace target_ns ON target_ns.oid = target_table.relnamespace
  JOIN LATERAL unnest(con.conkey) WITH ORDINALITY AS source_key(attnum, ordinality) ON true
  JOIN LATERAL unnest(con.confkey) WITH ORDINALITY AS target_key(attnum, ordinality)
    ON target_key.ordinality = source_key.ordinality
  JOIN pg_catalog.pg_attribute source_column
    ON source_column.attrelid = source_table.oid AND source_column.attnum = source_key.attnum
  JOIN pg_catalog.pg_attribute target_column
    ON target_column.attrelid = target_table.oid AND target_column.attnum = target_key.attnum
  WHERE con.contype = 'f'
    AND source_ns.nspname NOT IN ('pg_catalog', 'information_schema')
    AND source_ns.nspname NOT LIKE 'pg_toast%'
    AND source_ns.nspname NOT LIKE 'pg_temp%'
    AND has_table_privilege(source_table.oid, 'SELECT')
    AND has_table_privilege(target_table.oid, 'SELECT')
  ORDER BY source_ns.nspname, source_table.relname, con.conname, source_key.ordinality
  LIMIT 5001
`;

function tableKey(schemaName: string, tableName: string) {
  return `${schemaName}\u0000${tableName}`;
}

@Injectable()
export class PostgresSchemaDiscoveryAdapter {
  async discover(
    config: DatabaseDiscoveryConnection,
  ): Promise<DiscoveredSchema> {
    const client = new Client({
      host: config.host,
      port: config.port,
      database: config.database,
      user: config.user,
      password: config.password,
      connectionTimeoutMillis: 5000,
      application_name: 'sanqingqi_schema_discovery',
    });
    let transactionStarted = false;
    try {
      await client.connect();
      await client.query('BEGIN TRANSACTION READ ONLY');
      transactionStarted = true;
      await client.query("SET LOCAL statement_timeout = '10000ms'");
      const tableResult = await client.query<PostgresTableRow>(TABLE_SQL);
      const columnResult = await client.query<PostgresColumnRow>(COLUMN_SQL);
      const primaryKeyResult =
        await client.query<PostgresPrimaryKeyRow>(PRIMARY_KEY_SQL);
      const foreignKeyResult =
        await client.query<PostgresForeignKeyRow>(FOREIGN_KEY_SQL);
      await client.query('COMMIT');
      transactionStarted = false;

      const warnings: SchemaDiscoveryWarning[] = [];
      if (tableResult.rows.length > MAX_TABLES) {
        warnings.push({
          code: 'TABLE_LIMIT_REACHED',
          message: `仅返回前 ${MAX_TABLES} 张可见表`,
        });
      }
      if (columnResult.rows.length > MAX_COLUMNS) {
        warnings.push({
          code: 'COLUMN_LIMIT_REACHED',
          message: `仅处理前 ${MAX_COLUMNS} 个字段`,
        });
      }
      if (
        primaryKeyResult.rows.length > MAX_CONSTRAINT_COLUMNS ||
        foreignKeyResult.rows.length > MAX_CONSTRAINT_COLUMNS
      ) {
        warnings.push({
          code: 'CONSTRAINT_LIMIT_REACHED',
          message: `仅处理前 ${MAX_CONSTRAINT_COLUMNS} 个约束字段`,
        });
      }

      const tables: RawTableMetadata[] = tableResult.rows
        .slice(0, MAX_TABLES)
        .map((row) => ({
          schemaName: String(row.table_schema),
          tableName: String(row.table_name),
          kind: row.table_type === 'VIEW' ? 'view' : 'table',
        }));
      const visibleTables = new Set(
        tables.map((table) => tableKey(table.schemaName!, table.tableName)),
      );
      const columns: RawColumnMetadata[] = columnResult.rows
        .slice(0, MAX_COLUMNS)
        .filter((row) =>
          visibleTables.has(
            tableKey(String(row.table_schema), String(row.table_name)),
          ),
        )
        .map((row) => ({
          schemaName: String(row.table_schema),
          tableName: String(row.table_name),
          columnName: String(row.column_name),
          ordinalPosition: Number(row.ordinal_position),
          dataType: String(row.data_type),
          nativeType: String(row.udt_name ?? row.data_type),
          nullable: row.is_nullable === 'YES',
          characterMaximumLength: nullableNumber(row.character_maximum_length),
          numericPrecision: nullableNumber(row.numeric_precision),
          numericScale: nullableNumber(row.numeric_scale),
        }));
      const primaryKeys: RawPrimaryKeyMetadata[] = primaryKeyResult.rows
        .slice(0, MAX_CONSTRAINT_COLUMNS)
        .filter((row) =>
          visibleTables.has(
            tableKey(String(row.table_schema), String(row.table_name)),
          ),
        )
        .map((row) => ({
          schemaName: String(row.table_schema),
          tableName: String(row.table_name),
          constraintName: String(row.constraint_name),
          columnName: String(row.column_name),
          ordinalPosition: Number(row.ordinal_position),
        }));
      const foreignKeys: RawForeignKeyMetadata[] = foreignKeyResult.rows
        .slice(0, MAX_CONSTRAINT_COLUMNS)
        .filter((row) =>
          visibleTables.has(
            tableKey(String(row.table_schema), String(row.table_name)),
          ),
        )
        .map((row) => ({
          schemaName: String(row.table_schema),
          tableName: String(row.table_name),
          constraintName: String(row.constraint_name),
          columnName: String(row.column_name),
          referencedSchemaName: String(row.foreign_table_schema),
          referencedTableName: String(row.foreign_table_name),
          referencedColumnName: String(row.foreign_column_name),
          ordinalPosition: Number(row.ordinal_position),
        }));
      return assembleDiscoveredSchema({
        tables,
        columns,
        primaryKeys,
        foreignKeys,
        warnings,
      });
    } catch (error) {
      if (transactionStarted) {
        await client.query('ROLLBACK').catch(() => undefined);
      }
      throw error;
    } finally {
      await client.end().catch(() => undefined);
    }
  }
}
