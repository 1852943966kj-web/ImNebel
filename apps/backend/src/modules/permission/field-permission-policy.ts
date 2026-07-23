import { ForbiddenException } from '@nestjs/common';

export type FieldPermissionUsage =
  | 'select'
  | 'aggregate'
  | 'filter'
  | 'sort'
  | 'derived'
  | 'join';

export type FieldPermissionReference = {
  field: string;
  usage: FieldPermissionUsage;
};

export type FieldPermissionDescriptor = {
  physicalFieldName?: string | null;
  businessFieldCode?: string | null;
  businessFieldName?: string | null;
  sourceTableName?: string | null;
  status?: string | null;
};

export type FieldPermissionPolicy = {
  hiddenFields: string[];
  hiddenIdentifiers: Set<string>;
  fields: FieldPermissionDescriptor[];
};

const USAGE_LABELS: Record<FieldPermissionUsage, string> = {
  select: '选择',
  aggregate: '聚合',
  filter: '筛选',
  sort: '排序',
  derived: '派生计算',
  join: '关联',
};

export function normalizeFieldIdentifier(value: unknown): string {
  return String(value ?? '').trim().toLocaleLowerCase();
}

export function fieldDescriptorIdentifiers(field: FieldPermissionDescriptor): string[] {
  return [field.physicalFieldName, field.businessFieldCode, field.businessFieldName]
    .map((value) => String(value ?? '').trim())
    .filter(Boolean);
}

export function buildFieldPermissionPolicy(
  hiddenFields: unknown,
  fields: FieldPermissionDescriptor[],
): FieldPermissionPolicy {
  const configured = [...new Set(
    (Array.isArray(hiddenFields) ? hiddenFields : [])
      .map((value) => String(value ?? '').trim())
      .filter(Boolean),
  )];
  const hiddenIdentifiers = new Set(configured.map(normalizeFieldIdentifier));

  for (const hiddenField of configured) {
    const hiddenKey = normalizeFieldIdentifier(hiddenField);
    for (const field of fields) {
      const identifiers = fieldDescriptorIdentifiers(field);
      if (!identifiers.some((identifier) => normalizeFieldIdentifier(identifier) === hiddenKey)) continue;
      identifiers.forEach((identifier) => hiddenIdentifiers.add(normalizeFieldIdentifier(identifier)));
    }
  }

  return { hiddenFields: configured, hiddenIdentifiers, fields };
}

export function isFieldHidden(policy: FieldPermissionPolicy, field: unknown): boolean {
  const key = normalizeFieldIdentifier(field);
  return Boolean(key) && policy.hiddenIdentifiers.has(key);
}

export function readablePhysicalFields(
  policy: FieldPermissionPolicy,
  tableName?: string | null,
): string[] {
  const normalizedTable = String(tableName ?? '').trim();
  return [...new Set(
    policy.fields
      .filter((field) => String(field.status ?? 'active').toLowerCase() !== 'inactive')
      .filter((field) => !normalizedTable || !field.sourceTableName || field.sourceTableName === normalizedTable)
      .filter((field) => !fieldDescriptorIdentifiers(field).some((identifier) => isFieldHidden(policy, identifier)))
      .map((field) => String(field.physicalFieldName ?? '').trim())
      .filter(Boolean),
  )];
}

export function assertFieldReferencesAllowed(
  policy: FieldPermissionPolicy,
  references: FieldPermissionReference[],
): void {
  const denied = references.filter((reference) => isFieldHidden(policy, reference.field));
  if (!denied.length) return;

  const details = [...new Set(
    denied.map((reference) => `${reference.field}（${USAGE_LABELS[reference.usage]}）`),
  )];
  throw new ForbiddenException(`字段权限拒绝：隐藏字段不能用于${details.join('、')}`);
}

export function extractExpressionFieldReferences(expression: unknown): string[] {
  const fields: string[] = [];
  String(expression ?? '').replace(/`([^`]*)`/g, (_match, field: string) => {
    const normalized = String(field ?? '').trim();
    if (normalized) fields.push(normalized);
    return _match;
  });
  return [...new Set(fields)];
}
