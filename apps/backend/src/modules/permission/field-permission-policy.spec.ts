import {
  assertFieldReferencesAllowed,
  buildFieldPermissionPolicy,
  extractExpressionFieldReferences,
  isFieldHidden,
  readablePhysicalFields,
} from './field-permission-policy';

describe('field permission policy', () => {
  const fields = [
    {
      physicalFieldName: 'internal_cost',
      businessFieldCode: 'cost',
      businessFieldName: '成本',
      sourceTableName: 'Sales',
      status: 'active',
    },
    {
      physicalFieldName: 'amount',
      businessFieldCode: 'salesAmount',
      businessFieldName: '销售额',
      sourceTableName: 'Sales',
      status: 'active',
    },
  ];

  it('expands a hidden business code to every identifier of the physical field', () => {
    const policy = buildFieldPermissionPolicy(['cost'], fields);

    expect(isFieldHidden(policy, 'cost')).toBe(true);
    expect(isFieldHidden(policy, 'internal_cost')).toBe(true);
    expect(isFieldHidden(policy, '成本')).toBe(true);
    expect(readablePhysicalFields(policy, 'Sales')).toEqual(['amount']);
  });

  it.each(['select', 'aggregate', 'filter', 'sort', 'derived', 'join'] as const)(
    'rejects a hidden field used for %s',
    (usage) => {
      const policy = buildFieldPermissionPolicy(['cost'], fields);
      expect(() => assertFieldReferencesAllowed(policy, [{ field: 'internal_cost', usage }]))
        .toThrow('字段权限拒绝');
    },
  );

  it('extracts deduplicated backtick field references from a derived expression', () => {
    expect(extractExpressionFieldReferences('`amount` - `cost` + `amount`')).toEqual(['amount', 'cost']);
  });
});
