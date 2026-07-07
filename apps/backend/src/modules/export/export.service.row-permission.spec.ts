import { ExportService } from './export.service';
import { SyncTaskStatus } from '../../database';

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
    return {
      find: jest.fn(async () => items),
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

    expect(dashboardService.previewDashboard).toHaveBeenCalledWith('dash1', {
      filters: { region: '华东' },
      userId: 'u1',
    });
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
        }),
      }),
    );
    expect(result).toEqual(
      expect.objectContaining({
        id: 'export1',
        status: SyncTaskStatus.SUCCESS,
        componentCount: 1,
      }),
    );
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

  it('fails export when the current user cannot access the published dashboard', async () => {
    const exportRecordRepository = createRepository();
    const dashboardService = { previewDashboard: jest.fn() };
    const service = new ExportService(
      exportRecordRepository as any,
      dashboardService as any,
      createAccessRepository([{ dashboardId: 'dash1', publishStatus: 'published' }]) as any,
      createAccessRepository([]) as any,
      createAccessRepository([]) as any,
      createAccessRepository([{ id: 'u1', deptId: 'd1' }]) as any,
      createAccessRepository([]) as any,
    );

    const result = await service.createExportTask('u1', 'dash1', 'xlsx', {});

    expect(dashboardService.previewDashboard).not.toHaveBeenCalled();
    expect(result.status).toBe(SyncTaskStatus.FAILED);
    expect(result.message).toContain('无权');
  });
});
