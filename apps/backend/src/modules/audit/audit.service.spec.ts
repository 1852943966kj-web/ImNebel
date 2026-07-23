import { AuditService } from './audit.service';

function createRepository(rows: any[] = []) {
  return {
    findAndCount: jest.fn(async () => [rows, rows.length]),
    findOne: jest.fn(async () => rows[0] ?? null),
  };
}

describe('AuditService unified audit DTO', () => {
  function createService() {
    const operationLogRepository = createRepository([
      {
        id: 'op1',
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
        requestSnapshot: { host: 'db.local' },
        createdAt: new Date('2026-07-15T08:00:00.000Z'),
      },
    ]);
    const permissionChangeLogRepository = createRepository([
      {
        id: 'perm1',
        operatorUserId: '2',
        operatorUserName: null,
        changeType: 'role_permissions_update',
        actionName: '更新角色权限',
        targetType: 'role',
        targetId: 'role1',
        targetName: null,
        beforeSnapshot: {},
        afterSnapshot: { permissionCodes: ['dashboard:view'] },
        sourceIp: '127.0.0.2',
        resultStatus: 'success',
        failureReason: null,
        requestId: 'req-2',
        createdAt: new Date('2026-07-15T09:00:00.000Z'),
      },
    ]);
    const publishLogRepository = createRepository([
      {
        id: 'pub1',
        dashboardId: 'dash1',
        operatorUserId: '3',
        operatorUserName: '发布员',
        actionType: 'publish',
        actionName: '发布看板',
        targetName: '销售看板',
        beforeSnapshot: {},
        afterSnapshot: { publishRevision: '2' },
        sourceIp: '127.0.0.3',
        resultStatus: 'success',
        failureReason: null,
        requestId: 'req-3',
        createdAt: new Date('2026-07-15T10:00:00.000Z'),
      },
    ]);
    const dataSyncLogRepository = createRepository([
      {
        id: 'sync1',
        sourceId: 'source1',
        datasetId: 'dataset1',
        taskId: 'task1',
        operatorUserId: '4',
        operatorUserName: '同步员',
        actionCode: 'sync_success',
        actionName: '同步成功',
        targetName: 'CRM 数据源',
        resultStatus: 'success',
        failureReason: null,
        requestId: 'req-4',
        sourceIp: '127.0.0.4',
        summary: '同步 10 行',
        createdAt: new Date('2026-07-15T11:00:00.000Z'),
      },
    ]);
    const service = new AuditService(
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

  it('returns operation logs in the unified product audit DTO and fixed query shape', async () => {
    const { service, operationLogRepository } = createService();

    const result = await service.getOperationLogs({
      pageNo: 2,
      pageSize: 5,
      startTime: '2026-07-15T00:00:00.000Z',
      endTime: '2026-07-16T00:00:00.000Z',
      userId: '1',
      module: 'data',
      actionType: 'create_source',
      status: 'success',
    });

    expect(operationLogRepository.findAndCount).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          operatorUserId: '1',
          moduleCode: 'data',
          actionCode: 'create_source',
          resultStatus: 'success',
        }),
        skip: 5,
        take: 5,
      }),
    );
    expect(result).toMatchObject({
      total: 1,
      pageNo: 2,
      pageSize: 5,
      list: [
        {
          id: 'op1',
          operatorId: '1',
          operatorName: '管理员',
          moduleCode: 'data',
          moduleName: '数据中心',
          actionCode: 'create_source',
          actionName: '创建数据源',
          targetType: 'data_source',
          targetId: 'ds1',
          targetName: 'MySQL 生产库',
          sourceIp: '127.0.0.1',
          resultStatus: 'success',
          failureReason: null,
          requestId: 'req-1',
          detail: { host: 'db.local' },
          createdAt: '2026-07-15T08:00:00.000Z',
        },
      ],
    });
  });

  it('filters each audit log source by request id', async () => {
    const { service, operationLogRepository, permissionChangeLogRepository, publishLogRepository, dataSyncLogRepository } = createService();

    await service.getOperationLogs({ requestId: 'req-op' });
    await service.getPermissionChangeLogs({ requestId: 'req-perm' });
    await service.getPublishLogs({ requestId: 'req-pub' });
    await service.getSyncLogs({ requestId: 'req-sync' });

    expect(operationLogRepository.findAndCount.mock.calls[0][0].where).toEqual(expect.objectContaining({ requestId: 'req-op' }));
    expect(permissionChangeLogRepository.findAndCount.mock.calls[0][0].where).toEqual(expect.objectContaining({ requestId: 'req-perm' }));
    expect(publishLogRepository.findAndCount.mock.calls[0][0].where).toEqual(expect.objectContaining({ requestId: 'req-pub' }));
    expect(dataSyncLogRepository.findAndCount.mock.calls[0][0].where).toEqual(expect.objectContaining({ requestId: 'req-sync' }));
  });

  it('normalizes permission, publish, and sync logs to the same DTO with historical name fallback', async () => {
    const { service } = createService();

    await expect(service.getPermissionChangeLogs({ pageNo: 1, pageSize: 20 })).resolves.toMatchObject({
      list: [
        {
          operatorId: '2',
          operatorName: '历史名称不可用',
          moduleCode: 'permission',
          moduleName: '权限中心',
          actionCode: 'role_permissions_update',
          actionName: '更新角色权限',
          targetType: 'role',
          targetId: 'role1',
          targetName: '历史名称不可用',
          sourceIp: '127.0.0.2',
          resultStatus: 'success',
          failureReason: null,
          requestId: 'req-2',
        },
      ],
      total: 1,
      pageNo: 1,
      pageSize: 20,
    });
    await expect(service.getPublishLogs({ pageNo: 1, pageSize: 20 })).resolves.toMatchObject({
      list: [
        {
          operatorId: '3',
          operatorName: '发布员',
          moduleCode: 'publish',
          moduleName: '发布中心',
          actionCode: 'publish',
          actionName: '发布看板',
          targetType: 'dashboard',
          targetId: 'dash1',
          targetName: '销售看板',
        },
      ],
    });
    await expect(service.getSyncLogs({ pageNo: 1, pageSize: 20 })).resolves.toMatchObject({
      list: [
        {
          operatorId: '4',
          operatorName: '同步员',
          moduleCode: 'data',
          moduleName: '数据中心',
          actionCode: 'sync_success',
          actionName: '同步成功',
          targetType: 'data_source',
          targetId: 'source1',
          targetName: 'CRM 数据源',
          detail: { summary: '同步 10 行', datasetId: 'dataset1', taskId: 'task1' },
        },
      ],
    });
  });
});
