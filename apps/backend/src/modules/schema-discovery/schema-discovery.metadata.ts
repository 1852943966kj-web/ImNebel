import type {
  DiscoveredForeignKey,
  DiscoveredPrimaryKey,
  DiscoveredSchema,
  DiscoveredTableKind,
  NormalizedSchemaDataType,
  SchemaDiscoveryWarning,
} from './schema-discovery.types';

export interface RawTableMetadata {
  schemaName: string | null;
  tableName: string;
  kind: DiscoveredTableKind;
}

export interface RawColumnMetadata {
  schemaName: string | null;
  tableName: string;
  columnName: string;
  ordinalPosition: number;
  dataType: string;
  nativeType: string;
  nullable: boolean;
  characterMaximumLength: number | null;
  numericPrecision: number | null;
  numericScale: number | null;
}

export interface RawPrimaryKeyMetadata {
  schemaName: string | null;
  tableName: string;
  constraintName: string | null;
  columnName: string;
  ordinalPosition: number;
}

export interface RawForeignKeyMetadata {
  schemaName: string | null;
  tableName: string;
  constraintName: string;
  columnName: string;
  referencedSchemaName: string | null;
  referencedTableName: string;
  referencedColumnName: string;
  ordinalPosition: number;
  updateRule?: string | null;
  deleteRule?: string | null;
}

export function nullableNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function primitiveString(value: unknown) {
  return ['string', 'number', 'bigint', 'boolean'].includes(typeof value)
    ? String(value)
    : '';
}

export function normalizeSchemaDataType(
  dataTypeValue: unknown,
  nativeTypeValue?: unknown,
): NormalizedSchemaDataType {
  const dataType = primitiveString(dataTypeValue).trim().toLowerCase();
  const nativeType = primitiveString(nativeTypeValue).trim().toLowerCase();
  const value = `${dataType} ${nativeType}`;
  if (/\b(bool|boolean)\b/.test(value) || /tinyint\(1\)/.test(value)) {
    return 'boolean';
  }
  if (
    /\b(smallint|integer|bigint|int2|int4|int8|tinyint|mediumint|serial|bigserial)\b/.test(
      value,
    )
  ) {
    return 'integer';
  }
  if (
    /\b(decimal|numeric|real|double|float|float4|float8|money)\b/.test(value)
  ) {
    return 'decimal';
  }
  if (/\b(timestamp|datetime)\b/.test(value)) return 'datetime';
  if (/\bdate\b/.test(value)) return 'date';
  if (/\btime\b/.test(value)) return 'time';
  if (/\b(json|jsonb)\b/.test(value)) return 'json';
  if (/\buuid\b/.test(value)) return 'uuid';
  if (/\b(bytea|blob|binary|varbinary|bit varying)\b/.test(value))
    return 'binary';
  if (
    /\b(char|varchar|text|enum|set|xml|citext|character varying)\b/.test(value)
  ) {
    return 'string';
  }
  return 'unknown';
}

function metadataKey(schemaName: string | null, tableName: string) {
  return `${schemaName ?? ''}\u0000${tableName}`;
}

export function assembleDiscoveredSchema(input: {
  tables: RawTableMetadata[];
  columns: RawColumnMetadata[];
  primaryKeys: RawPrimaryKeyMetadata[];
  foreignKeys: RawForeignKeyMetadata[];
  warnings?: SchemaDiscoveryWarning[];
}): DiscoveredSchema {
  const primaryKeyByTable = new Map<string, DiscoveredPrimaryKey>();
  for (const row of [...input.primaryKeys].sort(
    (left, right) => left.ordinalPosition - right.ordinalPosition,
  )) {
    const key = metadataKey(row.schemaName, row.tableName);
    const primaryKey = primaryKeyByTable.get(key) ?? {
      name: row.constraintName,
      columnNames: [],
    };
    primaryKey.columnNames.push(row.columnName);
    primaryKeyByTable.set(key, primaryKey);
  }

  const foreignKeyByConstraint = new Map<string, DiscoveredForeignKey>();
  for (const row of [...input.foreignKeys].sort(
    (left, right) => left.ordinalPosition - right.ordinalPosition,
  )) {
    const constraintKey = `${metadataKey(row.schemaName, row.tableName)}\u0000${row.constraintName}`;
    const foreignKey = foreignKeyByConstraint.get(constraintKey) ?? {
      name: row.constraintName,
      columnNames: [],
      referencedSchemaName: row.referencedSchemaName,
      referencedTableName: row.referencedTableName,
      referencedColumnNames: [],
      updateRule: row.updateRule ?? null,
      deleteRule: row.deleteRule ?? null,
    };
    foreignKey.columnNames.push(row.columnName);
    foreignKey.referencedColumnNames.push(row.referencedColumnName);
    foreignKeyByConstraint.set(constraintKey, foreignKey);
  }

  const foreignKeysByTable = new Map<string, DiscoveredForeignKey[]>();
  for (const [constraintKey, foreignKey] of foreignKeyByConstraint) {
    const tableKey = constraintKey.slice(
      0,
      constraintKey.lastIndexOf('\u0000'),
    );
    const list = foreignKeysByTable.get(tableKey) ?? [];
    list.push(foreignKey);
    foreignKeysByTable.set(tableKey, list);
  }

  const columnsByTable = new Map<string, RawColumnMetadata[]>();
  for (const column of input.columns) {
    const key = metadataKey(column.schemaName, column.tableName);
    const list = columnsByTable.get(key) ?? [];
    list.push(column);
    columnsByTable.set(key, list);
  }

  return {
    tables: input.tables.map((table) => {
      const key = metadataKey(table.schemaName, table.tableName);
      const primaryKey = primaryKeyByTable.get(key) ?? null;
      const primaryColumns = new Set(primaryKey?.columnNames ?? []);
      return {
        schemaName: table.schemaName,
        physicalTableName: table.tableName,
        displayName: table.tableName,
        kind: table.kind,
        columns: (columnsByTable.get(key) ?? [])
          .sort((left, right) => left.ordinalPosition - right.ordinalPosition)
          .map((column) => ({
            physicalColumnName: column.columnName,
            displayName: column.columnName,
            ordinalPosition: column.ordinalPosition,
            nativeType: column.nativeType || column.dataType,
            normalizedType: normalizeSchemaDataType(
              column.dataType,
              column.nativeType,
            ),
            nullable: column.nullable,
            characterMaximumLength: column.characterMaximumLength,
            numericPrecision: column.numericPrecision,
            numericScale: column.numericScale,
            isPrimaryKey: primaryColumns.has(column.columnName),
          })),
        primaryKey,
        foreignKeys: (foreignKeysByTable.get(key) ?? []).sort((left, right) =>
          left.name.localeCompare(right.name),
        ),
      };
    }),
    warnings: input.warnings ?? [],
  };
}
