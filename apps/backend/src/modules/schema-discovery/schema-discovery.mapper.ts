import { createHash } from 'node:crypto';
import { stableFingerprint } from '@sanqingqi/schemas';
import type { SemanticModelDefinition } from '../semantic-model/semantic-model.types';
import type {
  DiscoveredColumn,
  DiscoveredSchema,
  DiscoveredTable,
  PublicDiscoveredTable,
  SchemaDiscoveryResponse,
  SchemaDiscoveryWarning,
} from './schema-discovery.types';

const MAX_DEFAULT_SELECTED_TABLES = 128;

function hashSuffix(value: string, length = 10) {
  return createHash('sha256').update(value).digest('hex').slice(0, length);
}

function asciiCode(value: string, prefix: string, maxLength: number) {
  const normalized = value
    .normalize('NFKD')
    .replace(/[^A-Za-z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .toLowerCase();
  const startsWithLetter = /^[a-z]/.test(normalized)
    ? normalized
    : normalized
      ? `${prefix}_${normalized}`
      : `${prefix}_${hashSuffix(value)}`;
  return startsWithLetter.slice(0, maxLength);
}

function uniqueCode(
  preferred: string,
  identity: string,
  used: Set<string>,
  maxLength: number,
) {
  if (!used.has(preferred)) {
    used.add(preferred);
    return preferred;
  }
  for (let attempt = 0; ; attempt += 1) {
    const suffix = `_${hashSuffix(
      attempt === 0 ? identity : `${identity}\u0000${attempt}`,
      8,
    )}`;
    const candidate = `${preferred.slice(0, maxLength - suffix.length)}${suffix}`;
    if (used.has(candidate)) continue;
    used.add(candidate);
    return candidate;
  }
}

export function schemaTableKey(
  schemaName: string | null,
  physicalTableName: string,
) {
  const tableSegment = encodeURIComponent(physicalTableName);
  return schemaName === null
    ? `default/${tableSegment}`
    : `schema/${encodeURIComponent(schemaName)}/${tableSegment}`;
}

function tableIdentity(table: DiscoveredTable) {
  return `${table.schemaName ?? ''}\u0000${table.physicalTableName}`;
}

function isForeignKeyColumn(table: DiscoveredTable, columnName: string) {
  return table.foreignKeys.some((foreignKey) =>
    foreignKey.columnNames.includes(columnName),
  );
}

function semanticRole(table: DiscoveredTable, column: DiscoveredColumn) {
  if (
    column.isPrimaryKey ||
    isForeignKeyColumn(table, column.physicalColumnName)
  ) {
    return 'dimension' as const;
  }
  return ['integer', 'decimal'].includes(column.normalizedType)
    ? ('measure' as const)
    : ('dimension' as const);
}

function sensitiveTag(columnName: string): string | null {
  const normalized = columnName.toLowerCase();
  if (
    /password|passwd|token|secret|api[_-]?key|private[_-]?key/.test(normalized)
  ) {
    return 'secret';
  }
  if (
    /email|e_mail|phone|mobile|id[_-]?card|identity|passport/.test(normalized)
  ) {
    return 'pii';
  }
  return null;
}

function isRlsCandidate(columnName: string) {
  return /(^|_)(tenant|org|dept|department|user|owner|region)_?id$/i.test(
    columnName,
  );
}

function displayFormat(column: DiscoveredColumn): string | null {
  if (column.normalizedType === 'date') return 'yyyy-MM-dd';
  if (column.normalizedType === 'datetime') return 'yyyy-MM-dd HH:mm:ss';
  if (column.normalizedType === 'decimal') return '#,##0.00';
  if (column.normalizedType === 'integer') return '#,##0';
  return null;
}

function buildSemanticDraft(
  sourceId: string,
  tables: PublicDiscoveredTable[],
  warnings: SchemaDiscoveryWarning[],
): SemanticModelDefinition {
  const selectedTables = tables
    .filter((table) => table.selected)
    .sort((left, right) => left.tableKey.localeCompare(right.tableKey));
  const usedTableCodes = new Set<string>();
  const usedFieldCodes = new Set<string>();
  const usedRelationshipCodes = new Set<string>();
  const tableCodeByKey = new Map<string, string>();
  const fieldCodeByTableAndColumn = new Map<string, string>();

  const semanticTables = selectedTables.map((table, index) => {
    const identity = tableIdentity(table);
    const preferred = asciiCode(
      [table.schemaName, table.physicalTableName].filter(Boolean).join('_'),
      'table',
      64,
    );
    const tableCode = uniqueCode(preferred, identity, usedTableCodes, 64);
    tableCodeByKey.set(table.tableKey, tableCode);
    return {
      tableCode,
      tableName: table.displayName,
      sourceId,
      schemaName: table.schemaName,
      physicalTableName: table.physicalTableName,
      tableAlias: `t${index + 1}`,
      description: null,
      sortNo: index,
    };
  });

  const semanticFields = selectedTables.flatMap((table) => {
    const tableCode = tableCodeByKey.get(table.tableKey)!;
    return [...table.columns]
      .sort((left, right) => left.ordinalPosition - right.ordinalPosition)
      .map((column, index) => {
        const identity = `${table.tableKey}\u0000${column.physicalColumnName}`;
        const preferred = asciiCode(
          `${tableCode}_${column.physicalColumnName}`,
          'field',
          128,
        );
        const fieldCode = uniqueCode(preferred, identity, usedFieldCodes, 128);
        fieldCodeByTableAndColumn.set(identity, fieldCode);
        const role = semanticRole(table, column);
        return {
          tableCode,
          fieldCode,
          fieldName: column.displayName,
          physicalFieldName: column.physicalColumnName,
          dataType: column.normalizedType,
          semanticRole: role,
          isVisible: true,
          isNullable: column.nullable,
          isPrimaryKey: column.isPrimaryKey,
          isRlsCandidate: isRlsCandidate(column.physicalColumnName),
          sensitiveTag: sensitiveTag(column.physicalColumnName),
          defaultAggregation: role === 'measure' ? 'sum' : null,
          displayFormat: displayFormat(column),
          description: null,
          sortNo: index,
        };
      });
  });

  const selectedByIdentity = new Map(
    selectedTables.map((table) => [tableIdentity(table), table]),
  );
  const relationships = selectedTables.flatMap((table) =>
    table.foreignKeys.flatMap((foreignKey, foreignKeyIndex) => {
      const referencedIdentity = `${foreignKey.referencedSchemaName ?? ''}\u0000${foreignKey.referencedTableName}`;
      const referencedTable = selectedByIdentity.get(referencedIdentity);
      if (!referencedTable) return [];
      if (
        foreignKey.columnNames.length === 0 ||
        foreignKey.columnNames.length !==
          foreignKey.referencedColumnNames.length
      ) {
        warnings.push({
          code: 'FOREIGN_KEY_COLUMN_MAPPING_INVALID',
          message: `外键 ${foreignKey.name} 的字段映射不完整，未生成语义关系`,
          tableKey: table.tableKey,
        });
        return [];
      }
      const joinConditions = foreignKey.columnNames.flatMap(
        (columnName, columnIndex) => {
          const leftFieldCode = fieldCodeByTableAndColumn.get(
            `${table.tableKey}\u0000${columnName}`,
          );
          const rightFieldCode = fieldCodeByTableAndColumn.get(
            `${referencedTable.tableKey}\u0000${foreignKey.referencedColumnNames[columnIndex]}`,
          );
          return leftFieldCode && rightFieldCode
            ? [{ leftFieldCode, rightFieldCode, operator: 'eq' as const }]
            : [];
        },
      );
      if (joinConditions.length !== foreignKey.columnNames.length) {
        warnings.push({
          code: 'FOREIGN_KEY_FIELD_NOT_DISCOVERED',
          message: `外键 ${foreignKey.name} 的字段未完整发现，未生成语义关系`,
          tableKey: table.tableKey,
        });
        return [];
      }
      const identity = `${table.tableKey}\u0000${foreignKey.name}\u0000${foreignKeyIndex}`;
      const preferred = asciiCode(
        foreignKey.name ||
          `${table.physicalTableName}_${referencedTable.physicalTableName}`,
        'relation',
        64,
      );
      return [
        {
          relationshipCode: uniqueCode(
            preferred,
            identity,
            usedRelationshipCodes,
            64,
          ),
          relationshipName:
            foreignKey.name ||
            `${table.displayName} -> ${referencedTable.displayName}`,
          leftTableCode: tableCodeByKey.get(table.tableKey)!,
          rightTableCode: tableCodeByKey.get(referencedTable.tableKey)!,
          joinType: 'left' as const,
          cardinality: 'many_to_one' as const,
          joinConditions,
          description: null,
          sortNo: foreignKeyIndex,
        },
      ];
    }),
  );

  return {
    tables: semanticTables,
    fields: semanticFields,
    relationships,
    metrics: [],
  };
}

export function buildSchemaDiscoveryResponse(input: {
  sourceId: string;
  sourceType: 'postgresql' | 'mysql' | 'excel' | 'csv';
  discovered: DiscoveredSchema;
  selectedTableKeys?: string[];
  discoveredAt?: string;
}): SchemaDiscoveryResponse {
  const warnings = input.discovered.warnings.map((warning) => ({ ...warning }));
  const orderedTables = [...input.discovered.tables].sort((left, right) =>
    tableIdentity(left).localeCompare(tableIdentity(right)),
  );
  const availableKeys = new Set(
    orderedTables.map((table) =>
      schemaTableKey(table.schemaName, table.physicalTableName),
    ),
  );
  const requested = input.selectedTableKeys
    ? [...new Set(input.selectedTableKeys)]
    : orderedTables
        .slice(0, MAX_DEFAULT_SELECTED_TABLES)
        .map((table) =>
          schemaTableKey(table.schemaName, table.physicalTableName),
        );
  if (
    !input.selectedTableKeys &&
    orderedTables.length > MAX_DEFAULT_SELECTED_TABLES
  ) {
    warnings.push({
      code: 'DEFAULT_SELECTION_TRUNCATED',
      message: `默认只选择前 ${MAX_DEFAULT_SELECTED_TABLES} 张表，请显式选择其余表`,
    });
  }
  const selected = requested.filter((key) => availableKeys.has(key));
  const selectedSet = new Set(selected);
  const missing = requested.filter((key) => !availableKeys.has(key));
  const tables: PublicDiscoveredTable[] = orderedTables.map((table) => {
    const tableKey = schemaTableKey(table.schemaName, table.physicalTableName);
    return {
      ...table,
      columns: table.columns.map((column) => ({ ...column })),
      primaryKey: table.primaryKey
        ? {
            ...table.primaryKey,
            columnNames: [...table.primaryKey.columnNames],
          }
        : null,
      foreignKeys: table.foreignKeys.map((foreignKey) => ({
        ...foreignKey,
        columnNames: [...foreignKey.columnNames],
        referencedColumnNames: [...foreignKey.referencedColumnNames],
      })),
      tableKey,
      selected: selectedSet.has(tableKey),
    };
  });
  const semanticDraft = buildSemanticDraft(input.sourceId, tables, warnings);
  const fingerprint = stableFingerprint({
    sourceId: input.sourceId,
    sourceType: input.sourceType,
    tables,
  });
  return {
    source: { sourceId: input.sourceId, sourceType: input.sourceType },
    discoveredAt: input.discoveredAt ?? new Date().toISOString(),
    fingerprint,
    tables,
    selection: {
      requestedTableKeys: requested,
      selectedTableKeys: selected,
      missingTableKeys: missing,
    },
    semanticDraft,
    warnings,
  };
}
