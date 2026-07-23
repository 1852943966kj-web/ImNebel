import { AuditWriterService } from './audit-writer.service';

function createRepository() {
  const items: any[] = [];
  return {
    items,
    create: jest.fn((payload: any) => ({ ...payload })),
    save: jest.fn(async (payload: any) => {
      items.push(payload);
      return payload;
    }),
  };
}

function createUserRepository() {
  return {
    findOne: jest.fn(async ({ where }: any) =>
      where?.id === 'u1' ? { id: 'u1', username: '业务管理员' } : null,
    ),
  };
}

describe('AuditWriterService', () => {
  function createService() {
    const operationLogRepository = createRepository();
    const permissionChangeLogRepository = createRepository();
    const publishLogRepository = createRepository();
    const dataSyncLogRepository = createRepository();
    const service = new AuditWriterService(
      operationLogRepository as any,
      permissionChangeLogRepository as any,
      publishLogRepository as any,
      dataSyncLogRepository as any,
    );
    return {
      service,
      operationLogRepository,
      permissionChangeLogRepository,
      publishLogRepository,
      dataSyncLogRepository,
    };
  }

  it('writes operation logs with the complete product audit context and redacts secrets', async () => {
    const { service, operationLogRepository } = createService();

    await service.writeOperation({
      operator: { id: '1', name: '管理员' },
      module: { code: 'data', name: '数据中心' },
      action: { code: 'create_source', name: '创建数据源' },
      target: { type: 'data_source', id: 'ds1', name: 'MySQL 生产库' },
      sourceIp: '127.0.0.1',
      result: 'success',
      requestId: 'req-1',
      details: {
        host: 'db.local',
          password: 'secret',
          apiKey: 'api-secret',
          api_key: 'api-secret-2',
          privateKey: 'private-secret',
          private_key: 'private-secret-2',
        nested: {
          token: 'token-value',
          connectionPassword: 'conn-secret',
          safe: 'keep',
        },
      },
    });

    expect(operationLogRepository.create).toHaveBeenCalledWith(
      expect.objectContaining({
        operatorUserId: '1',
        operatorUserName: '管理员',
        moduleCode: 'data',
        moduleName: '数据中心',
        actionCode: 'create_source',
        actionName: '创建数据源',
        objectType: 'data_source',
        objectId: 'ds1',
        objectName: 'MySQL 生产库',
        sourceIp: '127.0.0.1',
        resultStatus: 'success',
        failureReason: null,
        requestId: 'req-1',
        requestSnapshot: {
          host: 'db.local',
          password: '[REDACTED]',
          apiKey: '[REDACTED]',
          api_key: '[REDACTED]',
          privateKey: '[REDACTED]',
          private_key: '[REDACTED]',
          nested: {
            token: '[REDACTED]',
            connectionPassword: '[REDACTED]',
            safe: 'keep',
          },
        },
      }),
    );
    expect(operationLogRepository.save).toHaveBeenCalledTimes(1);
  });

  it('resolves a missing operator display name and applies request context defaults', async () => {
    const operationLogRepository = createRepository();
    const permissionChangeLogRepository = createRepository();
    const publishLogRepository = createRepository();
    const dataSyncLogRepository = createRepository();
    const userRepository = createUserRepository();
    const service = new AuditWriterService(
      operationLogRepository as any,
      permissionChangeLogRepository as any,
      publishLogRepository as any,
      dataSyncLogRepository as any,
      userRepository as any,
      { get: () => ({ requestId: 'req-context', sourceIp: '10.0.0.9' }) } as any,
    );

    await service.writeOperation({
      operator: { id: 'u1' },
      module: { code: 'data', name: '数据中心' },
      action: { code: 'create_source', name: '创建数据源' },
      target: { type: 'data_source', id: 'ds1', name: 'MySQL 生产库' },
      result: 'success',
    });

    expect(operationLogRepository.create).toHaveBeenCalledWith(
      expect.objectContaining({
        operatorUserId: 'u1',
        operatorUserName: '业务管理员',
        sourceIp: '10.0.0.9',
        requestId: 'req-context',
      }),
    );
  });

  it('routes permission, publish, and sync audit entries to their existing log tables', async () => {
    const {
      service,
      permissionChangeLogRepository,
      publishLogRepository,
      dataSyncLogRepository,
    } = createService();

    await service.writePermissionChange({
      operator: { id: '1', name: '管理员' },
      action: { code: 'role_permissions_update', name: '更新角色权限' },
      target: { type: 'role', id: 'role1', name: '运营管理员' },
      before: { permissionCodes: ['dashboard:view'] },
      after: { permissionCodes: ['dashboard:view', 'dashboard:publish'] },
      sourceIp: '10.0.0.1',
      result: 'success',
      requestId: 'req-perm',
    });
    await service.writePublish({
      operator: { id: '1', name: '管理员' },
      action: { code: 'publish', name: '发布看板' },
      target: { type: 'dashboard', id: 'dash1', name: '销售看板' },
      before: {},
      after: { publishRevision: '2' },
      sourceIp: '10.0.0.2',
      result: 'success',
      requestId: 'req-pub',
    });
    await service.writeDataSync({
      operator: { id: '1', name: '管理员' },
      action: { code: 'sync_success', name: '同步成功' },
      target: { type: 'data_source', id: 'source1', name: 'CRM 数据源' },
      sourceId: 'source1',
      datasetId: 'dataset1',
      taskId: 'task1',
      sourceIp: '10.0.0.3',
      result: 'success',
      requestId: 'req-sync',
      details: { rowCount: 10 },
    });

    expect(permissionChangeLogRepository.create).toHaveBeenCalledWith(
      expect.objectContaining({
        operatorUserId: '1',
        operatorUserName: '管理员',
        changeType: 'role_permissions_update',
        actionName: '更新角色权限',
        targetType: 'role',
        targetId: 'role1',
        targetName: '运营管理员',
        sourceIp: '10.0.0.1',
        requestId: 'req-perm',
      }),
    );
    expect(publishLogRepository.create).toHaveBeenCalledWith(
      expect.objectContaining({
        dashboardId: 'dash1',
        operatorUserId: '1',
        operatorUserName: '管理员',
        actionType: 'publish',
        actionName: '发布看板',
        targetName: '销售看板',
        sourceIp: '10.0.0.2',
        requestId: 'req-pub',
      }),
    );
    expect(dataSyncLogRepository.create).toHaveBeenCalledWith(
      expect.objectContaining({
        sourceId: 'source1',
        datasetId: 'dataset1',
        taskId: 'task1',
        operatorUserId: '1',
        operatorUserName: '管理员',
        actionCode: 'sync_success',
        actionName: '同步成功',
        targetName: 'CRM 数据源',
        sourceIp: '10.0.0.3',
        requestId: 'req-sync',
      }),
    );
  });
});
