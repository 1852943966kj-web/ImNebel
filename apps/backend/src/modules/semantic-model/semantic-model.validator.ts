import { stableFingerprint } from '@sanqingqi/schemas';
import type {
  SemanticModelDefinition,
  SemanticModelValidationIssue,
  SemanticModelValidationResult,
} from './semantic-model.types';

const JOIN_TYPES = new Set(['inner', 'left', 'right', 'full']);
const CARDINALITIES = new Set([
  'one_to_one',
  'one_to_many',
  'many_to_one',
  'many_to_many',
]);

function addIssue(
  issues: SemanticModelValidationIssue[],
  code: string,
  path: string,
  message: string,
) {
  issues.push({ code, path, message });
}

function normalizedDataType(value: string) {
  const type = value
    .trim()
    .toLowerCase()
    .replace(/\(.+\)$/, '');
  if (
    [
      'smallint',
      'int',
      'integer',
      'bigint',
      'decimal',
      'numeric',
      'real',
      'float',
      'double',
    ].includes(type)
  ) {
    return 'number';
  }
  if (['char', 'varchar', 'text', 'string', 'uuid'].includes(type))
    return 'string';
  if (['date', 'timestamp', 'timestamptz', 'datetime', 'time'].includes(type))
    return 'temporal';
  if (['bool', 'boolean'].includes(type)) return 'boolean';
  return type;
}

function duplicateCodes<T>(
  values: T[],
  codeOf: (value: T) => string,
  path: string,
  issueCode: string,
  label: string,
  issues: SemanticModelValidationIssue[],
) {
  const seen = new Set<string>();
  values.forEach((value, index) => {
    const code = codeOf(value);
    if (seen.has(code))
      addIssue(issues, issueCode, `${path}[${index}]`, `${label} ${code} 重复`);
    seen.add(code);
  });
}

function validateRelationshipGraph(
  definition: SemanticModelDefinition,
  issues: SemanticModelValidationIssue[],
) {
  const parent = new Map(
    definition.tables.map((table) => [table.tableCode, table.tableCode]),
  );
  const find = (value: string): string => {
    const current = parent.get(value);
    if (!current || current === value) return value;
    const root = find(current);
    parent.set(value, root);
    return root;
  };
  definition.relationships.forEach((relationship, index) => {
    if (
      !parent.has(relationship.leftTableCode) ||
      !parent.has(relationship.rightTableCode)
    )
      return;
    if (relationship.leftTableCode === relationship.rightTableCode) return;
    const leftRoot = find(relationship.leftTableCode);
    const rightRoot = find(relationship.rightTableCode);
    if (leftRoot === rightRoot) {
      addIssue(
        issues,
        'RELATIONSHIP_CYCLE',
        `relationships[${index}]`,
        `关系 ${relationship.relationshipCode} 形成循环 JOIN`,
      );
      return;
    }
    parent.set(leftRoot, rightRoot);
  });
}

function validateMetricGraph(
  definition: SemanticModelDefinition,
  issues: SemanticModelValidationIssue[],
) {
  const metrics = new Map(
    definition.metrics.map((metric) => [metric.metricCode, metric]),
  );
  const state = new Map<string, 'visiting' | 'visited'>();
  const reported = new Set<string>();
  const visit = (metricCode: string, path: string[]) => {
    const currentState = state.get(metricCode);
    if (currentState === 'visited') return;
    if (currentState === 'visiting') {
      const cycleStart = path.indexOf(metricCode);
      const cycle = [...path.slice(cycleStart), metricCode];
      const key = [...new Set(cycle)].sort().join('|');
      if (!reported.has(key)) {
        reported.add(key);
        addIssue(
          issues,
          'METRIC_DEPENDENCY_CYCLE',
          'metrics',
          `指标依赖形成循环：${cycle.join(' -> ')}`,
        );
      }
      return;
    }
    const metric = metrics.get(metricCode);
    if (!metric) return;
    state.set(metricCode, 'visiting');
    for (const dependency of metric.metricDependencies) {
      if (metrics.has(dependency)) visit(dependency, [...path, metricCode]);
    }
    state.set(metricCode, 'visited');
  };
  for (const metricCode of metrics.keys()) visit(metricCode, []);
}

export function validateSemanticModelDefinition(
  definition: SemanticModelDefinition,
): SemanticModelValidationResult {
  const issues: SemanticModelValidationIssue[] = [];
  if (!definition.tables.length)
    addIssue(issues, 'TABLE_REQUIRED', 'tables', '至少需要一张数据表');
  if (!definition.fields.length)
    addIssue(issues, 'FIELD_REQUIRED', 'fields', '至少需要一个字段');

  duplicateCodes(
    definition.tables,
    (item) => item.tableCode,
    'tables',
    'TABLE_CODE_DUPLICATE',
    '表编码',
    issues,
  );
  duplicateCodes(
    definition.fields,
    (item) => item.fieldCode,
    'fields',
    'FIELD_CODE_DUPLICATE',
    '字段编码',
    issues,
  );
  duplicateCodes(
    definition.relationships,
    (item) => item.relationshipCode,
    'relationships',
    'RELATIONSHIP_CODE_DUPLICATE',
    '关系编码',
    issues,
  );
  duplicateCodes(
    definition.metrics,
    (item) => item.metricCode,
    'metrics',
    'METRIC_CODE_DUPLICATE',
    '指标编码',
    issues,
  );

  const tableByCode = new Map(
    definition.tables.map((table) => [table.tableCode, table]),
  );
  const aliasOwner = new Map<string, string>();
  definition.tables.forEach((table, index) => {
    const owner = aliasOwner.get(table.tableAlias);
    if (owner && owner !== table.tableCode) {
      addIssue(
        issues,
        'TABLE_ALIAS_DUPLICATE',
        `tables[${index}].tableAlias`,
        `表别名 ${table.tableAlias} 重复`,
      );
    }
    aliasOwner.set(table.tableAlias, table.tableCode);
  });

  const fieldByCode = new Map(
    definition.fields.map((field) => [field.fieldCode, field]),
  );
  const physicalFields = new Set<string>();
  definition.fields.forEach((field, index) => {
    if (!tableByCode.has(field.tableCode)) {
      addIssue(
        issues,
        'FIELD_TABLE_NOT_FOUND',
        `fields[${index}].tableCode`,
        `字段 ${field.fieldCode} 引用的表 ${field.tableCode} 不存在`,
      );
    }
    const physicalKey = `${field.tableCode}\u0000${field.physicalFieldName}`;
    if (physicalFields.has(physicalKey)) {
      addIssue(
        issues,
        'FIELD_PHYSICAL_NAME_DUPLICATE',
        `fields[${index}].physicalFieldName`,
        `表 ${field.tableCode} 的物理字段 ${field.physicalFieldName} 重复`,
      );
    }
    physicalFields.add(physicalKey);
  });

  definition.relationships.forEach((relationship, relationshipIndex) => {
    const path = `relationships[${relationshipIndex}]`;
    const leftTable = tableByCode.get(relationship.leftTableCode);
    const rightTable = tableByCode.get(relationship.rightTableCode);
    if (!leftTable) {
      addIssue(
        issues,
        'RELATIONSHIP_LEFT_TABLE_NOT_FOUND',
        `${path}.leftTableCode`,
        '关系左表不存在',
      );
    }
    if (!rightTable) {
      addIssue(
        issues,
        'RELATIONSHIP_RIGHT_TABLE_NOT_FOUND',
        `${path}.rightTableCode`,
        '关系右表不存在',
      );
    }
    if (
      leftTable &&
      rightTable &&
      leftTable.tableCode === rightTable.tableCode
    ) {
      addIssue(
        issues,
        'RELATIONSHIP_SELF_JOIN',
        path,
        '当前版本不允许关系连接同一张表',
      );
    }
    if (!JOIN_TYPES.has(relationship.joinType)) {
      addIssue(
        issues,
        'RELATIONSHIP_JOIN_TYPE_INVALID',
        `${path}.joinType`,
        'JOIN 类型无效',
      );
    }
    if (!CARDINALITIES.has(relationship.cardinality)) {
      addIssue(
        issues,
        'RELATIONSHIP_CARDINALITY_INVALID',
        `${path}.cardinality`,
        '关系基数无效',
      );
    }
    if (!relationship.joinConditions.length) {
      addIssue(
        issues,
        'RELATIONSHIP_JOIN_CONDITION_REQUIRED',
        `${path}.joinConditions`,
        '关系至少需要一个 JOIN 条件',
      );
    }
    relationship.joinConditions.forEach((condition, conditionIndex) => {
      const conditionPath = `${path}.joinConditions[${conditionIndex}]`;
      const leftField = fieldByCode.get(condition.leftFieldCode);
      const rightField = fieldByCode.get(condition.rightFieldCode);
      if (!leftField) {
        addIssue(
          issues,
          'RELATIONSHIP_LEFT_FIELD_NOT_FOUND',
          `${conditionPath}.leftFieldCode`,
          'JOIN 左字段不存在',
        );
      } else if (leftField.tableCode !== relationship.leftTableCode) {
        addIssue(
          issues,
          'RELATIONSHIP_LEFT_FIELD_WRONG_TABLE',
          `${conditionPath}.leftFieldCode`,
          'JOIN 左字段不属于关系左表',
        );
      }
      if (!rightField) {
        addIssue(
          issues,
          'RELATIONSHIP_RIGHT_FIELD_NOT_FOUND',
          `${conditionPath}.rightFieldCode`,
          'JOIN 右字段不存在',
        );
      } else if (rightField.tableCode !== relationship.rightTableCode) {
        addIssue(
          issues,
          'RELATIONSHIP_RIGHT_FIELD_WRONG_TABLE',
          `${conditionPath}.rightFieldCode`,
          'JOIN 右字段不属于关系右表',
        );
      }
      if (condition.operator !== 'eq') {
        addIssue(
          issues,
          'RELATIONSHIP_OPERATOR_INVALID',
          `${conditionPath}.operator`,
          '只允许等值 JOIN',
        );
      }
      if (
        leftField &&
        rightField &&
        normalizedDataType(leftField.dataType) !==
          normalizedDataType(rightField.dataType)
      ) {
        addIssue(
          issues,
          'RELATIONSHIP_FIELD_TYPE_MISMATCH',
          conditionPath,
          'JOIN 两侧字段类型不兼容',
        );
      }
    });
  });
  validateRelationshipGraph(definition, issues);

  const metricByCode = new Map(
    definition.metrics.map((metric) => [metric.metricCode, metric]),
  );
  definition.metrics.forEach((metric, metricIndex) => {
    const path = `metrics[${metricIndex}]`;
    if (!metric.expression.trim())
      addIssue(
        issues,
        'METRIC_EXPRESSION_REQUIRED',
        `${path}.expression`,
        '指标公式不能为空',
      );
    for (const fieldCode of metric.fieldDependencies) {
      if (!fieldByCode.has(fieldCode)) {
        addIssue(
          issues,
          'METRIC_FIELD_NOT_FOUND',
          `${path}.fieldDependencies`,
          `指标字段依赖 ${fieldCode} 不存在`,
        );
      }
    }
    for (const dependencyCode of metric.metricDependencies) {
      if (dependencyCode === metric.metricCode) {
        addIssue(
          issues,
          'METRIC_SELF_DEPENDENCY',
          `${path}.metricDependencies`,
          '指标不能依赖自身',
        );
      } else if (!metricByCode.has(dependencyCode)) {
        addIssue(
          issues,
          'METRIC_DEPENDENCY_NOT_FOUND',
          `${path}.metricDependencies`,
          `指标依赖 ${dependencyCode} 不存在`,
        );
      }
    }
  });
  validateMetricGraph(definition, issues);

  return { valid: issues.length === 0, issues };
}

export function semanticModelContentFingerprint(
  definition: SemanticModelDefinition,
) {
  const normalized: SemanticModelDefinition = {
    tables: [...definition.tables].sort((left, right) =>
      left.tableCode.localeCompare(right.tableCode),
    ),
    fields: [...definition.fields].sort((left, right) =>
      left.fieldCode.localeCompare(right.fieldCode),
    ),
    relationships: [...definition.relationships]
      .map((relationship) => ({
        ...relationship,
        joinConditions: [...relationship.joinConditions].sort((left, right) =>
          `${left.leftFieldCode}:${left.rightFieldCode}`.localeCompare(
            `${right.leftFieldCode}:${right.rightFieldCode}`,
          ),
        ),
      }))
      .sort((left, right) =>
        left.relationshipCode.localeCompare(right.relationshipCode),
      ),
    metrics: [...definition.metrics]
      .map((metric) => ({
        ...metric,
        fieldDependencies: [...metric.fieldDependencies].sort(),
        metricDependencies: [...metric.metricDependencies].sort(),
      }))
      .sort((left, right) => left.metricCode.localeCompare(right.metricCode)),
  };
  return stableFingerprint(normalized);
}
