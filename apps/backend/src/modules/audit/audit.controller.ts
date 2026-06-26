import { Controller, Get, Param, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { AdminGuard } from '../../common/guards/admin.guard';
import { AuditService } from './audit.service';
import { QueryAuditLogDto } from './dto/query-audit-log.dto';

@UseGuards(JwtAuthGuard, AdminGuard)
@Controller('api/admin/logs')
export class AuditController {
  constructor(private readonly auditService: AuditService) {}

  @Get('operations')
  getOperationLogs(@Query() query: QueryAuditLogDto) {
    return this.auditService.getOperationLogs(query);
  }

  @Get('operations/:id')
  getOperationLogDetail(@Param('id') id: string) {
    return this.auditService.getOperationLogDetail(id);
  }

  @Get('permission-changes')
  getPermissionChangeLogs(@Query() query: QueryAuditLogDto) {
    return this.auditService.getPermissionChangeLogs(query);
  }

  @Get('publishes')
  getPublishLogs(@Query() query: QueryAuditLogDto) {
    return this.auditService.getPublishLogs(query);
  }

  @Get('data-syncs')
  getSyncLogs(@Query() query: QueryAuditLogDto) {
    return this.auditService.getSyncLogs(query);
  }
}
