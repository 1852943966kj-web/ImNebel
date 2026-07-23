import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { AuditController } from './audit.controller';
import { QueryAuditLogDto } from './dto/query-audit-log.dto';

describe('AuditController query contract', () => {
  it('passes the fixed audit query parameters to each list endpoint', async () => {
    const auditService = {
      getOperationLogs: jest.fn(async () => ({ list: [], total: 0, pageNo: 1, pageSize: 20 })),
      getPermissionChangeLogs: jest.fn(async () => ({ list: [], total: 0, pageNo: 1, pageSize: 20 })),
      getPublishLogs: jest.fn(async () => ({ list: [], total: 0, pageNo: 1, pageSize: 20 })),
      getSyncLogs: jest.fn(async () => ({ list: [], total: 0, pageNo: 1, pageSize: 20 })),
    };
    const controller = new AuditController(auditService as any);
    const query = {
      pageNo: 1,
      pageSize: 20,
      startTime: '2026-07-15T00:00:00.000Z',
      endTime: '2026-07-16T00:00:00.000Z',
      userId: '1',
      module: 'publish',
      actionType: 'publish',
      status: 'success',
    };

    await controller.getOperationLogs(query);
    await controller.getPermissionChangeLogs(query);
    await controller.getPublishLogs(query);
    await controller.getSyncLogs(query);

    expect(auditService.getOperationLogs).toHaveBeenCalledWith(query);
    expect(auditService.getPermissionChangeLogs).toHaveBeenCalledWith(query);
    expect(auditService.getPublishLogs).toHaveBeenCalledWith(query);
    expect(auditService.getSyncLogs).toHaveBeenCalledWith(query);
  });

  it('rejects legacy date and operation parameter names at the DTO boundary', () => {
    const dto = plainToInstance(QueryAuditLogDto, {
      startDate: '2026-07-15',
      endDate: '2026-07-16',
      operationType: 'publish',
      pageNo: 1,
      pageSize: 20,
    });

    expect(validateSync(dto, { whitelist: true, forbidNonWhitelisted: true })).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ property: 'startDate' }),
        expect.objectContaining({ property: 'endDate' }),
        expect.objectContaining({ property: 'operationType' }),
      ]),
    );
  });
});
