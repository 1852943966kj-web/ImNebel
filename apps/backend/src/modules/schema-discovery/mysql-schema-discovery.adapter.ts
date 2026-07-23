import { Injectable } from '@nestjs/common';
import { createConnection } from 'mysql2/promise';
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

const TABLE_SQL = `
  SELECT TABLE_NAME AS table_name, TABLE_TYPE AS table_type
  FROM information_schema.TABLES
  WHERE TABLE_SCHEMA = ?
    AND TABLE_TYPE IN ('BASE TABLE', 'VIEW')
  ORDER BY TABLE_NAME
  LIMIT 501
`;

const COLUMN_SQL = `
  SELECT TABLE_NAME AS table_name, COLUMN_NAME AS column_name,
         ORDINAL_POSITION AS ordinal_position, DATA_TYPE AS data_type,
         COLUMN_TYPE AS column_type, IS_NULLABLE AS is_nullable,
         CHARACTER_MAXIMUM_LENGTH AS character_maximum_length,
         NUMERIC_PRECISION AS numeric_precision, NUMERIC_SCALE AS numeric_scale
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = ?
  ORDER BY TABLE_NAME, ORDINAL_POSITION
  LIMIT 10001
`;

const PRIMARY_KEY_SQL = `
  SELECT TABLE_NAME AS table_name, CONSTRAINT_NAME AS constraint_name,
         COLUMN_NAME AS column_name, ORDINAL_POSITION AS ordinal_position
  FROM information_schema.KEY_COLUMN_USAGE
  WHERE TABLE_SCHEMA = ?
    AND CONSTRAINT_NAME = 'PRIMARY'
  ORDER BY TABLE_NAME, ORDINAL_POSITION
  LIMIT 5001
`;

const FOREIGN_KEY_SQL = `
  SELECT TABLE_NAME AS table_name, CONSTRAINT_NAME AS constraint_name,
         COLUMN_NAME AS column_name, REFERENCED_TABLE_NAME AS referenced_table_name,
         REFERENCED_COLUMN_NAME AS referenced_column_name,
         ORDINAL_POSITION AS ordinal_position
  FROM information_schema.KEY_COLUMN_USAGE
  WHERE TABLE_SCHEMA = ?
    AND REFERENCED_TABLE_NAME IS NOT NULL
    AND REFERENCED_TABLE_SCHEMA = TABLE_SCHEMA
  ORDER BY TABLE_NAME, CONSTRAINT_NAME, ORDINAL_POSITION
  LIMIT 5001
`;

@Injectable()
export class MysqlSchemaDiscoveryAdapter {
  async discover(
    config: DatabaseDiscoveryConnection,
  ): Promise<DiscoveredSchema> {
    const connection = await createConnection({
      host: config.host,
      port: config.port,
      database: config.database,
      user: config.user,
      password: config.password,
      connectTimeout: 5000,
      multipleStatements: false,
    });
    let transactionStarted = false;
    try {
      await connection.query('START TRANSACTION READ ONLY');
      transactionStarted = true;
      await connection.query('SET SESSION MAX_EXECUTION_TIME = 10000');
      const tableResult = await connection.query(TABLE_SQL, [config.database]);
      const columnResult = await connection.query(COLUMN_SQL, [
        config.database,
      ]);
      const primaryKeyResult = await connection.query(PRIMARY_KEY_SQL, [
        config.database,
      ]);
      const foreignKeyResult = await connection.query(FOREIGN_KEY_SQL, [
        config.database,
      ]);
      await connection.query('COMMIT');
      transactionStarted = false;

      const tableRows = tableResult[0] as Array<Record<string, unknown>>;
      const columnRows = columnResult[0] as Array<Record<string, unknown>>;
      const primaryKeyRows = primaryKeyResult[0] as Array<
        Record<string, unknown>
      >;
      const foreignKeyRows = foreignKeyResult[0] as Array<
        Record<string, unknown>
      >;
      const warnings: SchemaDiscoveryWarning[] = [];
      if (tableRows.length > MAX_TABLES) {
        warnings.push({
          code: 'TABLE_LIMIT_REACHED',
          message: `仅返回前 ${MAX_TABLES} 张可见表`,
        });
      }
      if (columnRows.length > MAX_COLUMNS) {
        warnings.push({
          code: 'COLUMN_LIMIT_REACHED',
          message: `仅处理前 ${MAX_COLUMNS} 个字段`,
        });
      }
      if (
        primaryKeyRows.length > MAX_CONSTRAINT_COLUMNS ||
        foreignKeyRows.length > MAX_CONSTRAINT_COLUMNS
      ) {
        warnings.push({
          code: 'CONSTRAINT_LIMIT_REACHED',
          message: `仅处理前 ${MAX_CONSTRAINT_COLUMNS} 个约束字段`,
        });
      }

      const tables: RawTableMetadata[] = tableRows
        .slice(0, MAX_TABLES)
        .map((row) => ({
          schemaName: null,
          tableName: String(row.table_name),
          kind: row.table_type === 'VIEW' ? 'view' : 'table',
        }));
      const visibleTables = new Set(tables.map((table) => table.tableName));
      const columns: RawColumnMetadata[] = columnRows
        .slice(0, MAX_COLUMNS)
        .filter((row) => visibleTables.has(String(row.table_name)))
        .map((row) => ({
          schemaName: null,
          tableName: String(row.table_name),
          columnName: String(row.column_name),
          ordinalPosition: Number(row.ordinal_position),
          dataType: String(row.data_type),
          nativeType: String(row.column_type ?? row.data_type),
          nullable: row.is_nullable === 'YES',
          characterMaximumLength: nullableNumber(row.character_maximum_length),
          numericPrecision: nullableNumber(row.numeric_precision),
          numericScale: nullableNumber(row.numeric_scale),
        }));
      const primaryKeys: RawPrimaryKeyMetadata[] = primaryKeyRows
        .slice(0, MAX_CONSTRAINT_COLUMNS)
        .filter((row) => visibleTables.has(String(row.table_name)))
        .map((row) => ({
          schemaName: null,
          tableName: String(row.table_name),
          constraintName: String(row.constraint_name),
          columnName: String(row.column_name),
          ordinalPosition: Number(row.ordinal_position),
        }));
      const foreignKeys: RawForeignKeyMetadata[] = foreignKeyRows
        .slice(0, MAX_CONSTRAINT_COLUMNS)
        .filter((row) => visibleTables.has(String(row.table_name)))
        .map((row) => ({
          schemaName: null,
          tableName: String(row.table_name),
          constraintName: String(row.constraint_name),
          columnName: String(row.column_name),
          referencedSchemaName: null,
          referencedTableName: String(row.referenced_table_name),
          referencedColumnName: String(row.referenced_column_name),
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
        await connection.query('ROLLBACK').catch(() => undefined);
      }
      throw error;
    } finally {
      await connection.end().catch(() => undefined);
    }
  }
}
