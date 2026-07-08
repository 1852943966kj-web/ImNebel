import { Controller, Get, Param, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { AdminGuard } from '../../common/guards/admin.guard';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import { AuditService } from './audit.service';
import { QueryAuditLogDto } from './dto/query-audit-log.dto';

@UseGuards(JwtAuthGuard, AdminGuard)
@Controller('api/admin/logs')
export class AuditController {
  constructor(private readonly auditService: AuditService) {}

  @Get('operations')
  @RequirePermission('system:settings')
  getOperationLogs(@Query() query: QueryAuditLogDto) {
    return this.auditService.getOperationLogs(query);
  }

  @Get('operations/:id')
  @RequirePermission('system:settings')
  getOperationLogDetail(@Param('id') id: string) {
    return this.auditService.getOperationLogDetail(id);
  }

  @Get('permission-changes')
  @RequirePermission('system:settings')
  getPermissionChangeLogs(@Query() query: QueryAuditLogDto) {
    return this.auditService.getPermissionChangeLogs(query);
  }

  @Get('publishes')
  @RequirePermission('system:settings')
  getPublishLogs(@Query() query: QueryAuditLogDto) {
    return this.auditService.getPublishLogs(query);
  }

  @Get('data-syncs')
  @RequirePermission('system:settings')
  getSyncLogs(@Query() query: QueryAuditLogDto) {
    return this.auditService.getSyncLogs(query);
  }
}
