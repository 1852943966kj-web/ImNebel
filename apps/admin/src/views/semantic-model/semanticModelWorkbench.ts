import type {
  DiscoveredTable,
  SemanticModelDefinition,
  SemanticModelFieldDefinition,
  SemanticModelMetricDefinition,
  SemanticModelRelationshipDefinition,
  SemanticModelTableDefinition,
} from '../../types/semantic-model';

export interface SchemaMergeImpact {
  removedTableCodes: string[];
  removedFieldCodes: string[];
  removedRelationshipCodes: string[];
  removedMetricCodes: string[];
}

export interface SchemaMergeResult {
  definition: SemanticModelDefinition;
  impact: SchemaMergeImpact;
}

export function emptySemanticModelDefinition(): SemanticModelDefinition {
  return { tables: [], fields: [], relationships: [], metrics: [] };
}

export function cloneSemanticModelDefinition(
  definition: SemanticModelDefinition,
): SemanticModelDefinition {
  return JSON.parse(JSON.stringify(definition)) as SemanticModelDefinition;
}

function tableIdentity(
  table: Pick<
    SemanticModelTableDefinition,
    'sourceId' | 'schemaName' | 'physicalTableName'
  >,
) {
  return `${table.sourceId}\u0000${table.schemaName ?? ''}\u0000${table.physicalTableName}`;
}

function discoveredTableIdentity(
  sourceId: string,
  table: Pick<DiscoveredTable, 'schemaName' | 'physicalTableName'>,
) {
  return `${sourceId}\u0000${table.schemaName ?? ''}\u0000${table.physicalTableName}`;
}

function uniqueCode(preferred: string, used: Set<string>, maxLength: number) {
  const base = preferred.slice(0, maxLength);
  if (!used.has(base)) {
    used.add(base);
    return base;
  }
  for (let index = 2; ; index += 1) {
    const suffix = `_${index}`;
    const candidate = `${base.slice(0, maxLength - suffix.length)}${suffix}`;
    if (used.has(candidate)) continue;
    used.add(candidate);
    return candidate;
  }
}

function relationshipSignature(
  relationship: SemanticModelRelationshipDefinition,
) {
  const conditions = relationship.joinConditions
    .map(
      (condition) =>
        `${condition.leftFieldCode}:${condition.rightFieldCode}:${condition.operator}`,
    )
    .sort()
    .join('|');
  return `${relationship.leftTableCode}>${relationship.rightTableCode}:${conditions}`;
}

function stableMetrics(
  metrics: SemanticModelMetricDefinition[],
  validFieldCodes: Set<string>,
) {
  let remaining = metrics.filter((metric) =>
    metric.fieldDependencies.every((fieldCode) => validFieldCodes.has(fieldCode)),
  );
  for (;;) {
    const metricCodes = new Set(remaining.map((metric) => metric.metricCode));
    const next = remaining.filter((metric) =>
      metric.metricDependencies.every((metricCode) => metricCodes.has(metricCode)),
    );
    if (next.length === remaining.length) return next;
    remaining = next;
  }
}

export function selectedTableKeysForSource(
  definition: SemanticModelDefinition,
  sourceId: string,
  discoveredTables: DiscoveredTable[],
) {
  const identities = new Set(
    definition.tables
      .filter((table) => table.sourceId === sourceId)
      .map(tableIdentity),
  );
  return discoveredTables
    .filter((table) =>
      identities.has(discoveredTableIdentity(sourceId, table)),
    )
    .map((table) => table.tableKey);
}

export function mergeDiscoveredSourceDefinition(
  current: SemanticModelDefinition,
  sourceId: string,
  incoming: SemanticModelDefinition,
): SchemaMergeResult {
  const currentCopy = cloneSemanticModelDefinition(current);
  const existingSourceTables = currentCopy.tables.filter(
    (table) => table.sourceId === sourceId,
  );
  const existingSourceTableByIdentity = new Map(
    existingSourceTables.map((table) => [tableIdentity(table), table]),
  );
  const keptTables = currentCopy.tables.filter(
    (table) => table.sourceId !== sourceId,
  );
  const usedTableCodes = new Set(keptTables.map((table) => table.tableCode));
  const usedAliases = new Set(keptTables.map((table) => table.tableAlias));
  const tableCodeMap = new Map<string, string>();

  const sourceTables = incoming.tables.map((table) => {
    const identity = tableIdentity({ ...table, sourceId });
    const existing = existingSourceTableByIdentity.get(identity);
    const tableCode = uniqueCode(
      existing?.tableCode ?? table.tableCode,
      usedTableCodes,
      64,
    );
    const tableAlias = uniqueCode(
      existing?.tableAlias ?? table.tableAlias,
      usedAliases,
      64,
    );
    tableCodeMap.set(table.tableCode, tableCode);
    return {
      ...table,
      sourceId,
      tableCode,
      tableAlias,
      tableName: existing?.tableName ?? table.tableName,
      description: existing?.description ?? table.description,
    };
  });

  const currentTableByCode = new Map(
    currentCopy.tables.map((table) => [table.tableCode, table]),
  );
  const existingSourceFieldByIdentity = new Map<string, SemanticModelFieldDefinition>();
  for (const field of currentCopy.fields) {
    const table = currentTableByCode.get(field.tableCode);
    if (!table || table.sourceId !== sourceId) continue;
    existingSourceFieldByIdentity.set(
      `${tableIdentity(table)}\u0000${field.physicalFieldName}`,
      field,
    );
  }

  const keptTableCodes = new Set(keptTables.map((table) => table.tableCode));
  const keptFields = currentCopy.fields.filter((field) =>
    keptTableCodes.has(field.tableCode),
  );
  const usedFieldCodes = new Set(keptFields.map((field) => field.fieldCode));
  const incomingTableByCode = new Map(
    incoming.tables.map((table) => [table.tableCode, table]),
  );
  const fieldCodeMap = new Map<string, string>();
  const sourceFields = incoming.fields.map((field) => {
    const incomingTable = incomingTableByCode.get(field.tableCode)!;
    const identity = `${tableIdentity({ ...incomingTable, sourceId })}\u0000${field.physicalFieldName}`;
    const existing = existingSourceFieldByIdentity.get(identity);
    const fieldCode = uniqueCode(
      existing?.fieldCode ?? field.fieldCode,
      usedFieldCodes,
      128,
    );
    fieldCodeMap.set(field.fieldCode, fieldCode);
    return {
      ...field,
      tableCode: tableCodeMap.get(field.tableCode)!,
      fieldCode,
      fieldName: existing?.fieldName ?? field.fieldName,
      semanticRole: existing?.semanticRole ?? field.semanticRole,
      isVisible: existing?.isVisible ?? field.isVisible,
      isRlsCandidate: existing?.isRlsCandidate ?? field.isRlsCandidate,
      sensitiveTag: existing?.sensitiveTag ?? field.sensitiveTag,
      defaultAggregation:
        existing?.defaultAggregation ?? field.defaultAggregation,
      displayFormat: existing?.displayFormat ?? field.displayFormat,
      description: existing?.description ?? field.description,
    };
  });

  const tables = [...keptTables, ...sourceTables].map((table, index) => ({
    ...table,
    sortNo: index,
  }));
  const tableOrder = new Map(
    tables.map((table, index) => [table.tableCode, index]),
  );
  const fields = [...keptFields, ...sourceFields]
    .sort(
      (left, right) =>
        (tableOrder.get(left.tableCode) ?? 0) -
          (tableOrder.get(right.tableCode) ?? 0) ||
        left.sortNo - right.sortNo,
    )
    .map((field, index) => ({ ...field, sortNo: index }));
  const validTableCodes = new Set(tables.map((table) => table.tableCode));
  const validFieldCodes = new Set(fields.map((field) => field.fieldCode));

  const relationships = currentCopy.relationships.filter(
    (relationship) =>
      validTableCodes.has(relationship.leftTableCode) &&
      validTableCodes.has(relationship.rightTableCode) &&
      relationship.joinConditions.every(
        (condition) =>
          validFieldCodes.has(condition.leftFieldCode) &&
          validFieldCodes.has(condition.rightFieldCode),
      ),
  );
  const signatures = new Set(relationships.map(relationshipSignature));
  const usedRelationshipCodes = new Set(
    relationships.map((relationship) => relationship.relationshipCode),
  );
  for (const relationship of incoming.relationships) {
    const mapped: SemanticModelRelationshipDefinition = {
      ...relationship,
      relationshipCode: uniqueCode(
        relationship.relationshipCode,
        usedRelationshipCodes,
        64,
      ),
      leftTableCode: tableCodeMap.get(relationship.leftTableCode)!,
      rightTableCode: tableCodeMap.get(relationship.rightTableCode)!,
      joinConditions: relationship.joinConditions.map((condition) => ({
        ...condition,
        leftFieldCode: fieldCodeMap.get(condition.leftFieldCode)!,
        rightFieldCode: fieldCodeMap.get(condition.rightFieldCode)!,
      })),
    };
    const signature = relationshipSignature(mapped);
    if (signatures.has(signature)) continue;
    signatures.add(signature);
    relationships.push(mapped);
  }
  const normalizedRelationships = relationships.map((relationship, index) => ({
    ...relationship,
    sortNo: index,
  }));
  const metrics = stableMetrics(currentCopy.metrics, validFieldCodes).map(
    (metric, index) => ({ ...metric, sortNo: index }),
  );

  const definition: SemanticModelDefinition = {
    tables,
    fields,
    relationships: normalizedRelationships,
    metrics,
  };
  return {
    definition,
    impact: {
      removedTableCodes: existingSourceTables
        .map((table) => table.tableCode)
        .filter((code) => !validTableCodes.has(code)),
      removedFieldCodes: currentCopy.fields
        .map((field) => field.fieldCode)
        .filter((code) => !validFieldCodes.has(code)),
      removedRelationshipCodes: currentCopy.relationships
        .map((relationship) => relationship.relationshipCode)
        .filter(
          (code) =>
            !normalizedRelationships.some(
              (relationship) => relationship.relationshipCode === code,
            ),
        ),
      removedMetricCodes: currentCopy.metrics
        .map((metric) => metric.metricCode)
        .filter(
          (code) => !metrics.some((metric) => metric.metricCode === code),
        ),
    },
  };
}
