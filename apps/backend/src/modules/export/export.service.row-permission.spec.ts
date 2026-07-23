import { ExportService } from './export.service';
import { CommonStatus, DashboardStatus, SyncTaskStatus } from '../../database';

describe('ExportService row permission integration', () => {
  function createRepository() {
    return {
      create: jest.fn((payload: any) => ({ id: 'export1', ...payload })),
      save: jest.fn(async (payload: any) => payload),
      findAndCount: jest.fn(),
      findOne: jest.fn(),
    };
  }

  function createAccessRepository<T>(items: T[]) {
    const matchesValue = (actual: unknown, expected: any) => {
      if (expected && typeof expected === 'object' && Array.isArray(expected._value)) {
        return expected._value.includes(actual);
      }
      return actual === expected;
    };
    const matchesWhere = (item: any, where?: Record<string, unknown>) =>
      !where || Object.entries(where).every(([key, value]) => matchesValue(item[key], value));
    return {
      find: jest.fn(async (options?: any) => items.filter((item: any) => matchesWhere(item, options?.where))),
      findOne: jest.fn(async (options?: any) => {
        if (!options?.where) return items[0] ?? null;
        return items.find((item: any) => matchesWhere(item, options.where)) ?? null;
      }),
    };
  }

  it('creates export task from the same permission-filtered dashboard preview data', async () => {
    const exportRecordRepository = createRepository();
    const dashboardService = {
      previewDashboard: jest.fn().mockResolvedValue({
        dashboardId: 'dash1',
        filters: { region: '华东' },
        components: [
          {
            componentCode: 'chart1',
            series: [{ name: '销售额', data: [100] }],
          },
        ],
      }),
    };

    const service = new ExportService(exportRecordRepository as any, dashboardService as any);

    const result = await service.createExportTask('u1', 'dash1', 'xlsx', {
      filters: { region: '华东' },
    });

    expect(dashboardService.previewDashboard).toHaveBeenCalledWith('dash1', expect.objectContaining({
      filters: { region: '华东' },
      userId: 'u1',
    }));
    expect(exportRecordRepository.create).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'u1',
        dashboardId: 'dash1',
        exportType: 'xlsx',
        status: SyncTaskStatus.SUCCESS,
        exportScope: expect.objectContaining({
          filters: { region: '华东' },
          rowPermissionApplied: true,
          previewComponentCount: 1,
          exportedComponents: expect.any(Array),
        }),
      }),
    );
    expect(result).toEqual(
      expect.objectContaining({
        id: 'export1',
        status: SyncTaskStatus.SUCCESS,
        componentCount: 1,
        downloadUrl: '/api/portal/export-records/export1/download',
      }),
    );
    expect(exportRecordRepository.create).toHaveBeenCalledWith(
      expect.objectContaining({
        fileName: expect.stringMatching(/^dashboard-dash1-\d+\.xlsx$/),
      }),
    );
  });

  it('passes publish data rule mode into export preview queries', async () => {
    const exportRecordRepository = createRepository();
    const dashboardService = {
      previewDashboard: jest.fn().mockResolvedValue({ dashboardId: 'dash1', components: [] }),
    };
    const service = new ExportService(
      exportRecordRepository as any,
      dashboardService as any,
      createAccessRepository([{ dashboardId: 'dash1', publishStatus: DashboardStatus.PUBLISHED, allowExport: true, inheritDataRule: false }]) as any,
      createAccessRepository([{ dashboardId: 'dash1', status: CommonStatus.ACTIVE, subjectType: 'user', subjectId: 'u1' }]) as any,
      createAccessRepository([]) as any,
      createAccessRepository([{ id: 'u1', deptId: 'd1', status: CommonStatus.ACTIVE }]) as any,
      createAccessRepository([]) as any,
    );

    await service.createExportTask('u1', 'dash1', 'xlsx', {});

    expect(dashboardService.previewDashboard).toHaveBeenCalledWith('dash1', expect.objectContaining({
      userId: 'u1',
      accessContext: 'export',
      dataRuleMode: 'skip',
    }));
  });

  it('fails export across departments when allowCrossDept is disabled', async () => {
    const exportRecordRepository = createRepository();
    const dashboardService = { previewDashboard: jest.fn() };
    const service = new ExportService(
      exportRecordRepository as any,
      dashboardService as any,
      createAccessRepository([{ dashboardId: 'dash1', publishStatus: DashboardStatus.PUBLISHED, allowExport: true, allowCrossDept: false }]) as any,
      createAccessRepository([{ dashboardId: 'dash1', status: CommonStatus.ACTIVE, subjectType: 'dept', subjectId: 'dept-a' }]) as any,
      createAccessRepository([{ dashboardId: 'dash1', status: CommonStatus.ACTIVE, subjectType: 'user', subjectId: 'u2' }]) as any,
      createAccessRepository([{ id: 'u2', deptId: 'dept-b', status: CommonStatus.ACTIVE }]) as any,
      createAccessRepository([]) as any,
    );

    await expect(service.createExportTask('u2', 'dash1', 'xlsx', {})).rejects.toThrow('无权');
    expect(dashboardService.previewDashboard).not.toHaveBeenCalled();
    expect(exportRecordRepository.create).not.toHaveBeenCalled();
  });

    const exportRecordRepository = createRepository();
  it('rejects unsupported export formats before querying dashboard data', async () => {
    const dashboardService = { previewDashboard: jest.fn() };
    const service = new ExportService(exportRecordRepository as any, dashboardService as any);

    await expect(service.createExportTask('u1', 'dash1', 'html', {})).rejects.toThrow('不支持的导出格式');
    expect(dashboardService.previewDashboard).not.toHaveBeenCalled();
    expect(exportRecordRepository.create).not.toHaveBeenCalled();
  });

  it('only returns export records owned by the current user', async () => {
    const exportRecordRepository = createRepository();
    exportRecordRepository.findOne.mockResolvedValue({
      id: 'export1',
      userId: 'u1',
      dashboardId: 'dash1',
    });
    const dashboardService = { previewDashboard: jest.fn() };
    const service = new ExportService(exportRecordRepository as any, dashboardService as any);

    const result = await service.getExportRecord('u1', 'export1');

    expect(exportRecordRepository.findOne).toHaveBeenCalledWith({
      where: { id: 'export1', userId: 'u1' },
    });
    expect(result).toEqual(expect.objectContaining({ id: 'export1', userId: 'u1' }));
  });

  it('revokes export access immediately when the related role is inactive', async () => {
    const exportRecordRepository = createRepository();
    const dashboardService = { previewDashboard: jest.fn() };
    const service = new ExportService(
      exportRecordRepository as any,
      dashboardService as any,
      createAccessRepository([{
        dashboardId: 'dash1',
        publishStatus: DashboardStatus.PUBLISHED,
        allowExport: true,
      }]) as any,
      createAccessRepository([{
        dashboardId: 'dash1',
        status: CommonStatus.ACTIVE,
        subjectType: 'role',
        subjectId: 'role1',
      }]) as any,
      createAccessRepository([{
        dashboardId: 'dash1',
        status: CommonStatus.ACTIVE,
        subjectType: 'role',
        subjectId: 'role1',
      }]) as any,
      createAccessRepository([{
        id: 'u1',
        deptId: null,
        status: CommonStatus.ACTIVE,
      }]) as any,
      createAccessRepository([{ userId: 'u1', roleId: 'role1' }]) as any,
      undefined,
      createAccessRepository([{ id: 'role1', status: CommonStatus.INACTIVE }]) as any,
    );

    await expect(service.createExportTask('u1', 'dash1', 'xlsx', {})).rejects.toThrow('无权');
    expect(dashboardService.previewDashboard).not.toHaveBeenCalled();
    expect(exportRecordRepository.create).not.toHaveBeenCalled();
  });

  it('allows export access through an active related role', async () => {
    const exportRecordRepository = createRepository();
    const dashboardService = {
      previewDashboard: jest.fn().mockResolvedValue({ dashboardId: 'dash1', components: [] }),
    };
    const service = new ExportService(
      exportRecordRepository as any,
      dashboardService as any,
      createAccessRepository([{
        dashboardId: 'dash1',
        publishStatus: DashboardStatus.PUBLISHED,
        allowExport: true,
      }]) as any,
      createAccessRepository([{
        dashboardId: 'dash1',
        status: CommonStatus.ACTIVE,
        subjectType: 'role',
        subjectId: 'role1',
      }]) as any,
      createAccessRepository([{
        dashboardId: 'dash1',
        status: CommonStatus.ACTIVE,
        subjectType: 'role',
        subjectId: 'role1',
      }]) as any,
      createAccessRepository([{
        id: 'u1',
        deptId: null,
        status: CommonStatus.ACTIVE,
      }]) as any,
      createAccessRepository([{ userId: 'u1', roleId: 'role1' }]) as any,
      undefined,
      createAccessRepository([{ id: 'role1', status: CommonStatus.ACTIVE }]) as any,
    );

    await expect(service.createExportTask('u1', 'dash1', 'xlsx', {})).resolves.toMatchObject({
      status: SyncTaskStatus.SUCCESS,
    });
    expect(dashboardService.previewDashboard).toHaveBeenCalled();
  });

  it('rejects export access for an inactive user', async () => {
    const exportRecordRepository = createRepository();
    const dashboardService = { previewDashboard: jest.fn() };
    const service = new ExportService(
      exportRecordRepository as any,
      dashboardService as any,
      createAccessRepository([{
        dashboardId: 'dash1',
        publishStatus: DashboardStatus.PUBLISHED,
        allowExport: true,
      }]) as any,
      createAccessRepository([{
        dashboardId: 'dash1',
        status: CommonStatus.ACTIVE,
        subjectType: 'user',
        subjectId: 'u1',
      }]) as any,
      createAccessRepository([]) as any,
      createAccessRepository([{
        id: 'u1',
        deptId: null,
        status: CommonStatus.INACTIVE,
      }]) as any,
      createAccessRepository([]) as any,
    );

    await expect(service.createExportTask('u1', 'dash1', 'xlsx', {})).rejects.toThrow('已停用');
    expect(dashboardService.previewDashboard).not.toHaveBeenCalled();
    expect(exportRecordRepository.create).not.toHaveBeenCalled();
  });

  it('builds a downloadable file from a successful export record', async () => {
    const exportRecordRepository = createRepository();
    exportRecordRepository.findOne.mockResolvedValue({
      id: 'export1',
      userId: 'u1',
      dashboardId: 'dash1',
      exportType: 'xlsx',
      fileName: 'dashboard-dash1-1710000000000.xlsx',
      status: SyncTaskStatus.SUCCESS,
      exportScope: {
        exportedComponents: [
          {
            componentCode: 'chart1',
            title: '销售额',
            rows: [{ region: '华东', amount: 100 }],
          },
        ],
      },
    });
    const dashboardService = { previewDashboard: jest.fn() };
    const operationLogRepository = createRepository();
    const service = new (ExportService as any)(
      exportRecordRepository as any,
      dashboardService as any,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      operationLogRepository as any,
    ) as ExportService;

    const result = await service.buildExportDownload('u1', 'export1');

    expect(result.fileName).toBe('dashboard-dash1-1710000000000.xlsx');
    expect(result.contentType).toBe('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    expect(Buffer.isBuffer(result.buffer)).toBe(true);
    expect(result.buffer.length).toBeGreaterThan(0);
    expect(operationLogRepository.create).toHaveBeenCalledWith(expect.objectContaining({
      operatorUserId: 'u1',
      moduleCode: 'export',
      actionCode: 'download',
      objectType: 'export_record',
      objectId: 'export1',
      objectName: 'dashboard-dash1-1710000000000.xlsx',
      resultStatus: 'success',
    }));
  });

  it('fails export when the current user cannot access the published dashboard', async () => {
    const exportRecordRepository = createRepository();
    const dashboardService = { previewDashboard: jest.fn() };
    const service = new ExportService(
      exportRecordRepository as any,
      dashboardService as any,
      createAccessRepository([{ dashboardId: 'dash1', publishStatus: 'published', allowExport: true }]) as any,
      createAccessRepository([]) as any,
      createAccessRepository([]) as any,
      createAccessRepository([{ id: 'u1', deptId: 'd1', status: CommonStatus.ACTIVE }]) as any,
      createAccessRepository([]) as any,
    );

    await expect(service.createExportTask('u1', 'dash1', 'xlsx', {})).rejects.toThrow('无权');
    expect(dashboardService.previewDashboard).not.toHaveBeenCalled();
    expect(exportRecordRepository.create).not.toHaveBeenCalled();
  });

  it('fails export when published dashboard disables allowExport', async () => {
    const exportRecordRepository = createRepository();
    const dashboardService = { previewDashboard: jest.fn() };
    const service = new ExportService(
      exportRecordRepository as any,
      dashboardService as any,
      createAccessRepository([
        {
          dashboardId: 'dash1',
          publishStatus: DashboardStatus.PUBLISHED,
          allowExport: false,
        },
      ]) as any,
      createAccessRepository([
        {
          dashboardId: 'dash1',
          status: CommonStatus.ACTIVE,
          subjectType: 'user',
          subjectId: 'u1',
        },
      ]) as any,
      createAccessRepository([]) as any,
      createAccessRepository([{ id: 'u1', deptId: 'd1', status: CommonStatus.ACTIVE }]) as any,
      createAccessRepository([]) as any,
    );

    await expect(service.createExportTask('u1', 'dash1', 'xlsx', {})).rejects.toThrow('不允许导出');
    expect(dashboardService.previewDashboard).not.toHaveBeenCalled();
    expect(exportRecordRepository.create).not.toHaveBeenCalled();
  });
});
