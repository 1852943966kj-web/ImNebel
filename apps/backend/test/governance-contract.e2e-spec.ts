import 'reflect-metadata';

import { randomBytes } from 'node:crypto';
import { DataSource } from 'typeorm';
import {
  CommonStatus,
  DashboardAccessRuleEntity,
  DashboardPublishEntity,
  DashboardPublishLogEntity,
  DashboardScopeRuleEntity,
  DashboardStatus,
  DataRuleEntity,
  DataSyncLogEntity,
  DepartmentEntity,
  FieldRuleEntity,
  OperationLogEntity,
  PermissionChangeLogEntity,
  PermissionEntity,
  RoleEntity,
  RolePermissionRelEntity,
  UserEntity,
  UserOwnerRelEntity,
  UserRoleRelEntity,
} from '../src/database';
import { AuditWriterService } from '../src/modules/audit/audit-writer.service';
import { PermissionResolverService } from '../src/modules/permission/permission-resolver.service';
import { PermissionService } from '../src/modules/permission/permission.service';
import { evaluateDashboardPublishAccess } from '../src/modules/publish/publish-access.helper';

jest.setTimeout(120_000);

const databaseUrl = process.env.PRODUCT_UI_TEST_DATABASE_URL;
if (!databaseUrl) throw new Error('PRODUCT_UI_TEST_DATABASE_URL is required');
const databaseName = new URL(databaseUrl).pathname.replace(/^\//, '');
if (!databaseName.startsWith('product_ui_test_')) throw new Error('refusing non-test database');
const testPrefix = `product_ui_test_${Date.now()}_${randomBytes(4).toString('hex')}`;

describe('product UI governance contract e2e', () => {
  let dataSource: DataSource;
  let northRole: RoleEntity;
  let southRole: RoleEntity;
  let northUser: UserEntity;
  let southUser: UserEntity;
  const datasetId = String(8_000_000_000_000 + Date.now());
  const dashboardId = String(7_000_000_000_000 + Date.now());

  beforeAll(async () => {
    dataSource = new DataSource({
      type: 'postgres',
      url: databaseUrl,
      entities: [
        UserEntity, DepartmentEntity, RoleEntity, UserRoleRelEntity, UserOwnerRelEntity,
        PermissionEntity, RolePermissionRelEntity, DashboardAccessRuleEntity, DashboardScopeRuleEntity,
        DashboardPublishEntity, DataRuleEntity, FieldRuleEntity, OperationLogEntity,
        PermissionChangeLogEntity, DashboardPublishLogEntity, DataSyncLogEntity,
      ],
      synchronize: false,
      logging: false,
    });
    await dataSource.initialize();
    const roleRepository = dataSource.getRepository(RoleEntity);
    [northRole, southRole] = await roleRepository.save([
      roleRepository.create({ roleCode: `${testPrefix}_north`, roleName: `${testPrefix} 北区角色`, roleType: 'business', description: null, status: CommonStatus.ACTIVE }),
      roleRepository.create({ roleCode: `${testPrefix}_south`, roleName: `${testPrefix} 南区角色`, roleType: 'business', description: null, status: CommonStatus.ACTIVE }),
    ]);
    const userRepository = dataSource.getRepository(UserEntity);
    [northUser, southUser] = await userRepository.save([
      userRepository.create({ userCode: `${testPrefix}_north`, username: `${testPrefix} 北区用户`, mobile: null, email: null, passwordHash: null, initialPassword: null, deptId: null, adminLevel: 'user', status: CommonStatus.ACTIVE, lastLoginAt: null }),
      userRepository.create({ userCode: `${testPrefix}_south`, username: `${testPrefix} 南区用户`, mobile: null, email: null, passwordHash: null, initialPassword: null, deptId: null, adminLevel: 'user', status: CommonStatus.ACTIVE, lastLoginAt: null }),
    ]);
    const userRoleRepository = dataSource.getRepository(UserRoleRelEntity);
    await userRoleRepository.save([
      userRoleRepository.create({ userId: northUser.id, roleId: northRole.id }),
      userRoleRepository.create({ userId: southUser.id, roleId: southRole.id }),
    ]);
    const publishRepository = dataSource.getRepository(DashboardPublishEntity);
    await publishRepository.save(publishRepository.create({
      dashboardId, activePublishRevision: '1', catalogId: null, categoryId: null,
      publishStatus: DashboardStatus.PUBLISHED, publishedAt: new Date(), isHomeRecommend: false,
      sortWeight: 0, allowExport: true, inheritDataRule: true, allowCrossDept: true,
    }));
    const accessRepository = dataSource.getRepository(DashboardAccessRuleEntity);
    await accessRepository.save(accessRepository.create({ dashboardId, subjectType: 'role', subjectId: northRole.id, subjectName: northRole.roleName, status: CommonStatus.ACTIVE }));
    const dataRuleRepository = dataSource.getRepository(DataRuleEntity);
    await dataRuleRepository.save(dataRuleRepository.create({
      datasetId, subjectType: 'role', subjectId: northRole.id, subjectName: northRole.roleName,
      subjectSecondaryLabel: null, fieldCode: 'region_code', operator: 'eq',
      ruleValue: { name: `${testPrefix} 北区规则`, value: 'NORTH' }, priority: 100, status: CommonStatus.ACTIVE,
    }));
    const fieldRuleRepository = dataSource.getRepository(FieldRuleEntity);
    await fieldRuleRepository.save(fieldRuleRepository.create({
      datasetId, fieldCode: 'cost', subjectType: 'role', subjectId: northRole.id,
      subjectName: northRole.roleName, subjectSecondaryLabel: null, accessType: 'hidden', maskPattern: null,
      status: CommonStatus.ACTIVE,
    }));
  });

  afterAll(async () => {
    if (!dataSource?.isInitialized) return;
    await dataSource.getRepository(OperationLogEntity).delete({ requestId: `${testPrefix}:operation` });
    await dataSource.getRepository(PermissionChangeLogEntity).delete({ requestId: `${testPrefix}:permission` });
    await dataSource.getRepository(DashboardPublishLogEntity).delete({ requestId: `${testPrefix}:publish` });
    await dataSource.getRepository(DataSyncLogEntity).delete({ requestId: `${testPrefix}:sync` });
    await dataSource.getRepository(FieldRuleEntity).delete({ datasetId });
    await dataSource.getRepository(DataRuleEntity).delete({ datasetId });
    await dataSource.getRepository(DashboardAccessRuleEntity).delete({ dashboardId });
    await dataSource.getRepository(DashboardScopeRuleEntity).delete({ dashboardId });
    await dataSource.getRepository(DashboardPublishEntity).delete({ dashboardId });
    await dataSource.getRepository(UserRoleRelEntity).delete({ userId: northUser.id });
    await dataSource.getRepository(UserRoleRelEntity).delete({ userId: southUser.id });
    await dataSource.getRepository(UserEntity).delete([{ id: northUser.id }, { id: southUser.id }]);
    await dataSource.getRepository(RoleEntity).delete([{ id: northRole.id }, { id: southRole.id }]);
    await dataSource.destroy();
  });

  function permissionServices() {
    const resolver = new PermissionResolverService(
      dataSource.getRepository(DataRuleEntity), dataSource.getRepository(UserEntity),
      dataSource.getRepository(DepartmentEntity), dataSource.getRepository(UserRoleRelEntity),
      dataSource.getRepository(RoleEntity), dataSource.getRepository(UserOwnerRelEntity),
    );
    const service = new PermissionService(
      dataSource.getRepository(PermissionEntity), dataSource.getRepository(RolePermissionRelEntity),
      dataSource.getRepository(DashboardAccessRuleEntity), dataSource.getRepository(DataRuleEntity),
      dataSource.getRepository(FieldRuleEntity), dataSource.getRepository(UserEntity),
      dataSource.getRepository(UserRoleRelEntity), dataSource.getRepository(UserOwnerRelEntity),
      dataSource.getRepository(PermissionChangeLogEntity), resolver, undefined, undefined,
      dataSource.getRepository(RoleEntity), dataSource.getRepository(DepartmentEntity),
    );
    return { resolver, service };
  }

  it('enforces cross-role dashboard visibility plus row permission and field permission', async () => {
    const publish = await dataSource.getRepository(DashboardPublishEntity).findOneByOrFail({ dashboardId });
    const accessRules = await dataSource.getRepository(DashboardAccessRuleEntity).find({ where: { dashboardId } });
    expect(evaluateDashboardPublishAccess({ publish, accessRules, user: { userId: northUser.id, roleIds: [northRole.id] } }).visible).toBe(true);
    expect(evaluateDashboardPublishAccess({ publish, accessRules, user: { userId: southUser.id, roleIds: [southRole.id] } })).toMatchObject({ visible: false, reason: 'subject_mismatch' });

    const { resolver, service } = permissionServices();
    const northRows = await resolver.resolveRowPermission({ userId: northUser.id, datasetId, tableAlias: 't0', availableFields: ['region_code', 'cost'] });
    const southRows = await resolver.resolveRowPermission({ userId: southUser.id, datasetId, tableAlias: 't0', availableFields: ['region_code', 'cost'] });
    expect(northRows).toMatchObject({ denied: false, params: ['NORTH'] });
    expect(southRows).toMatchObject({ denied: true });
    expect(await service.resolveFieldPermissions({ datasetId, userId: northUser.id })).toMatchObject({ hiddenFields: ['cost'] });
    expect(await service.resolveFieldPermissions({ datasetId, userId: southUser.id })).toMatchObject({ hiddenFields: [] });
  });

  it('persists complete audit context for operation, permission, publish, and sync audit', async () => {
    const writer = new AuditWriterService(
      dataSource.getRepository(OperationLogEntity), dataSource.getRepository(PermissionChangeLogEntity),
      dataSource.getRepository(DashboardPublishLogEntity), dataSource.getRepository(DataSyncLogEntity),
    );
    const operator = { id: northUser.id, name: northUser.username };
    await writer.writeOperation({ operator, module: { code: 'dashboard', name: '看板中心' }, action: { code: 'save', name: '保存看板' }, target: { type: 'dashboard', id: dashboardId, name: `${testPrefix} 看板` }, sourceIp: '127.0.0.1', result: 'success', requestId: `${testPrefix}:operation`, details: { token: 'must-redact' } });
    await writer.writePermissionChange({ operator, action: { code: 'rule', name: '更新规则' }, target: { type: 'role', id: northRole.id, name: northRole.roleName }, sourceIp: '127.0.0.1', result: 'success', requestId: `${testPrefix}:permission` });
    await writer.writePublish({ operator, action: { code: 'publish', name: '发布看板' }, target: { type: 'dashboard', id: dashboardId, name: `${testPrefix} 看板` }, sourceIp: '127.0.0.1', result: 'success', requestId: `${testPrefix}:publish` });
    await writer.writeDataSync({ operator, action: { code: 'sync', name: '同步数据' }, target: { type: 'dataset', id: datasetId, name: `${testPrefix} 数据集` }, sourceId: datasetId, datasetId, sourceIp: '127.0.0.1', result: 'success', requestId: `${testPrefix}:sync`, details: { rowCount: 2 } });

    expect(await dataSource.getRepository(OperationLogEntity).findOneByOrFail({ requestId: `${testPrefix}:operation` })).toMatchObject({ operatorUserName: northUser.username, moduleName: '看板中心', actionName: '保存看板', requestSnapshot: { token: '[REDACTED]' } });
    expect(await dataSource.getRepository(PermissionChangeLogEntity).findOneByOrFail({ requestId: `${testPrefix}:permission` })).toMatchObject({ targetName: northRole.roleName, actionName: '更新规则' });
    expect(await dataSource.getRepository(DashboardPublishLogEntity).findOneByOrFail({ requestId: `${testPrefix}:publish` })).toMatchObject({ targetName: `${testPrefix} 看板`, actionName: '发布看板' });
    expect(await dataSource.getRepository(DataSyncLogEntity).findOneByOrFail({ requestId: `${testPrefix}:sync` })).toMatchObject({ targetName: `${testPrefix} 数据集`, actionName: '同步数据', detailSnapshot: { rowCount: 2 } });
  });
});
