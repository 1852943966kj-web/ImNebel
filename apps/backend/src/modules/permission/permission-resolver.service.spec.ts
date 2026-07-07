import { CommonStatus } from '../../database';
import { PermissionResolverService } from './permission-resolver.service';

describe('PermissionResolverService', () => {
  function createRepository<T extends { id?: string }>(items: T[] = []) {
    return {
      find: jest.fn(async (options?: any) => {
        if (!options?.where) return items;
        return items.filter((item: any) =>
          Object.entries(options.where).every(([key, value]) => item[key] === value),
        );
      }),
      findOne: jest.fn(async (options?: any) => {
        if (!options?.where) return items[0] ?? null;
        return (
          items.find((item: any) =>
            Object.entries(options.where).every(([key, value]) => item[key] === value),
          ) ?? null
        );
      }),
    };
  }

  function createService(options?: {
    user?: any;
    departments?: any[];
    roles?: any[];
    owners?: any[];
    rules?: any[];
  }) {
    return new PermissionResolverService(
      createRepository(options?.rules ?? []) as any,
      createRepository(options?.user ? [options.user] : []) as any,
      createRepository(options?.departments ?? []) as any,
      createRepository(options?.roles ?? []) as any,
      createRepository(options?.owners ?? []) as any,
    );
  }

  it('does not restrict data when no row permission rule exists in scope', async () => {
    const service = createService({
      user: { id: 'u1', deptId: 'd1', adminLevel: 'user', status: CommonStatus.ACTIVE },
    });

    const result = await service.resolveRowPermission({
      userId: 'u1',
      datasetId: 'ds1',
      tableAlias: 't0',
      availableFields: ['region'],
    });

    expect(result).toEqual({
      whereSql: '',
      params: [],
      matchedRules: [],
      denied: false,
    });
  });

  it('denies controlled data when scoped rules exist but the user matches none', async () => {
    const service = createService({
      user: { id: 'u1', deptId: 'd1', adminLevel: 'user', status: CommonStatus.ACTIVE },
      rules: [
        {
          id: 'r1',
          datasetId: 'ds1',
          subjectType: 'dept',
          subjectId: 'd2',
          fieldCode: 'region',
          operator: 'eq',
          ruleValue: { valueSource: 'fixed', value: '华东' },
          status: CommonStatus.ACTIVE,
        },
      ],
    });

    const result = await service.resolveRowPermission({
      userId: 'u1',
      datasetId: 'ds1',
      tableAlias: 't0',
      availableFields: ['region'],
    });

    expect(result.denied).toBe(true);
    expect(result.whereSql).toBe('1 = 0');
    expect(result.params).toEqual([]);
    expect(result.matchedRules).toEqual([]);
  });

  it('allows management designers to preview data in admin workspace without matching row rules', async () => {
    const service = createService({
      user: { id: 'admin1', deptId: 'd_admin', adminLevel: 'super_admin', status: CommonStatus.ACTIVE },
      rules: [
        {
          id: 'r1',
          datasetId: 'ds1',
          subjectType: 'dept',
          subjectId: 'd_tmall',
          fieldCode: 'store',
          operator: 'eq',
          ruleValue: { name: '天猫门店规则', valueSource: 'fixed', value: '三青漆旗舰店' },
          status: CommonStatus.ACTIVE,
        },
      ],
    });

    const result = await service.resolveRowPermission({
      userId: 'admin1',
      datasetId: 'ds1',
      dashboardId: 'dash1',
      chartId: 'chart1',
      tableAlias: 't0',
      availableFields: ['store'],
      accessContext: 'adminDesign',
    });

    expect(result).toEqual({
      whereSql: '',
      params: [],
      matchedRules: [
        {
          ruleId: '__admin_design__',
          ruleName: '管理端制作预览',
          reason: 'adminLevel:super_admin',
        },
      ],
      denied: false,
    });
  });

  it('builds parameterized SQL for a matching fixed-value rule', async () => {
    const service = createService({
      user: { id: 'u1', deptId: 'd1', adminLevel: 'user', status: CommonStatus.ACTIVE },
      rules: [
        {
          id: 'r1',
          datasetId: 'ds1',
          subjectType: 'dept',
          subjectId: 'd1',
          fieldCode: 'region',
          operator: 'eq',
          ruleValue: { name: '华东区域规则', valueSource: 'fixed', value: '华东' },
          status: CommonStatus.ACTIVE,
        },
      ],
    });

    const result = await service.resolveRowPermission({
      userId: 'u1',
      datasetId: 'ds1',
      tableAlias: 't0',
      availableFields: ['region'],
    });

    expect(result.denied).toBe(false);
    expect(result.whereSql).toBe('"t0"."region" = $1');
    expect(result.params).toEqual(['华东']);
    expect(result.matchedRules).toEqual([
      { ruleId: 'r1', ruleName: '华东区域规则', reason: 'dept:d1' },
    ]);
  });

  it('maps business field codes to physical columns before building SQL', async () => {
    const service = createService({
      user: { id: 'u1', deptId: 'd1', adminLevel: 'user', status: CommonStatus.ACTIVE },
      rules: [
        {
          id: 'r1',
          datasetId: 'ds1',
          subjectType: 'dept',
          subjectId: 'd1',
          fieldCode: 'salesAmount',
          operator: 'gt',
          ruleValue: { name: '销售额规则', valueSource: 'fixed', value: 100 },
          status: CommonStatus.ACTIVE,
        },
      ],
    });

    const result = await service.resolveRowPermission({
      userId: 'u1',
      datasetId: 'ds1',
      tableAlias: 't0',
      availableFields: ['salesAmount', 'amount'],
      fieldMap: { salesAmount: 'amount' },
    });

    expect(result.denied).toBe(false);
    expect(result.whereSql).toBe('"t0"."amount" > $1');
    expect(result.params).toEqual([100]);
  });

  it('resolves current user owner relations into an IN condition', async () => {
    const service = createService({
      user: { id: 'u1', deptId: null, adminLevel: 'user', status: CommonStatus.ACTIVE },
      owners: [
        {
          id: 'o1',
          userId: 'u1',
          ownerType: 'store',
          ownerObjectCode: 'S001',
          ownerObjectName: '门店1',
          status: CommonStatus.ACTIVE,
        },
        {
          id: 'o2',
          userId: 'u1',
          ownerType: 'store',
          ownerObjectCode: 'S002',
          ownerObjectName: '门店2',
          status: CommonStatus.ACTIVE,
        },
      ],
      rules: [
        {
          id: 'r1',
          datasetId: 'ds1',
          subjectType: 'user',
          subjectId: 'u1',
          fieldCode: 'store_code',
          operator: 'in',
          ruleValue: { valueSource: 'currentUserOwner', ownerType: 'store' },
          status: CommonStatus.ACTIVE,
        },
      ],
    });

    const result = await service.resolveRowPermission({
      userId: 'u1',
      datasetId: 'ds1',
      tableAlias: 'sales',
      availableFields: ['store_code'],
      startParamIndex: 3,
    });

    expect(result.denied).toBe(false);
    expect(result.whereSql).toBe('"sales"."store_code" IN ($3, $4)');
    expect(result.params).toEqual(['S001', 'S002']);
  });

  it('intersects multiple matching restriction rules', async () => {
    const service = createService({
      user: { id: 'u1', deptId: 'd1', adminLevel: 'user', status: CommonStatus.ACTIVE },
      roles: [{ userId: 'u1', roleId: 'role1' }],
      rules: [
        {
          id: 'r1',
          datasetId: 'ds1',
          subjectType: 'dept',
          subjectId: 'd1',
          fieldCode: 'region',
          operator: 'eq',
          ruleValue: { value: '华东' },
          status: CommonStatus.ACTIVE,
        },
        {
          id: 'r2',
          datasetId: 'ds1',
          subjectType: 'role',
          subjectId: 'role1',
          fieldCode: 'store_code',
          operator: 'contains',
          ruleValue: { value: '直营' },
          status: CommonStatus.ACTIVE,
        },
      ],
    });

    const result = await service.resolveRowPermission({
      userId: 'u1',
      datasetId: 'ds1',
      tableAlias: 't0',
      availableFields: ['region', 'store_code'],
    });

    expect(result.whereSql).toBe('"t0"."region" = $1 AND "t0"."store_code"::text ILIKE $2');
    expect(result.params).toEqual(['华东', '%直营%']);
  });

  it('applies chart scoped rules only to the matching chart', async () => {
    const service = createService({
      user: { id: 'u1', deptId: 'd1', adminLevel: 'user', status: CommonStatus.ACTIVE },
      rules: [
        {
          id: 'r1',
          datasetId: 'ds1',
          subjectType: 'dept',
          subjectId: 'd1',
          fieldCode: 'region',
          operator: 'eq',
          ruleValue: {
            value: '华东',
            scope: { type: 'chart', dashboardId: 'dash1', chartId: 'chart_a' },
          },
          status: CommonStatus.ACTIVE,
        },
      ],
    });

    const unmatched = await service.resolveRowPermission({
      userId: 'u1',
      datasetId: 'ds1',
      dashboardId: 'dash1',
      chartId: 'chart_b',
      tableAlias: 't0',
      availableFields: ['region'],
    });
    const matched = await service.resolveRowPermission({
      userId: 'u1',
      datasetId: 'ds1',
      dashboardId: 'dash1',
      chartId: 'chart_a',
      tableAlias: 't0',
      availableFields: ['region'],
    });

    expect(unmatched.whereSql).toBe('');
    expect(unmatched.denied).toBe(false);
    expect(matched.whereSql).toBe('"t0"."region" = $1');
    expect(matched.params).toEqual(['华东']);
  });

  it('resolves current user department into department name/code/id candidates', async () => {
    const service = createService({
      user: { id: 'u1', deptId: 'dept_tmall', adminLevel: 'user', status: CommonStatus.ACTIVE },
      departments: [
        {
          id: 'dept_tmall',
          deptCode: 'tmall',
          deptName: '天猫部',
          status: CommonStatus.ACTIVE,
        },
      ],
      rules: [
        {
          id: 'r1',
          datasetId: 'ds1',
          subjectType: 'dept',
          subjectId: 'dept_tmall',
          fieldCode: 'department',
          operator: 'in',
          ruleValue: { name: '部门字段规则', valueSource: 'currentUserDept' },
          status: CommonStatus.ACTIVE,
        },
      ],
    });

    const result = await service.resolveRowPermission({
      userId: 'u1',
      datasetId: 'ds1',
      tableAlias: 't0',
      availableFields: ['department'],
    });

    expect(result.denied).toBe(false);
    expect(result.whereSql).toBe('"t0"."department" IN ($1, $2, $3)');
    expect(result.params).toEqual(['dept_tmall', 'tmall', '天猫部']);
  });
  it('treats dynamic multi-value department rules as IN even when old rules use eq', async () => {
    const service = createService({
      user: { id: 'u1', deptId: 'dept_tmall', adminLevel: 'user', status: CommonStatus.ACTIVE },
      departments: [
        {
          id: 'dept_tmall',
          deptCode: 'tmall',
          deptName: 'Tmall Department',
          status: CommonStatus.ACTIVE,
        },
      ],
      rules: [
        {
          id: 'r1',
          datasetId: 'ds1',
          subjectType: 'dept',
          subjectId: 'dept_tmall',
          fieldCode: 'department',
          operator: 'eq',
          ruleValue: { name: 'Department field rule', valueSource: 'currentUserDept' },
          status: CommonStatus.ACTIVE,
        },
      ],
    });

    const result = await service.resolveRowPermission({
      userId: 'u1',
      datasetId: 'ds1',
      tableAlias: 't0',
      availableFields: ['department'],
    });

    expect(result.denied).toBe(false);
    expect(result.whereSql).toBe('"t0"."department" IN ($1, $2, $3)');
    expect(result.params).toEqual(['dept_tmall', 'tmall', 'Tmall Department']);
  });
});
