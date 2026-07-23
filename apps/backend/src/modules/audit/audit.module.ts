import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import {
  OperationLogEntity,
  PermissionChangeLogEntity,
  DashboardPublishLogEntity,
  DataSyncLogEntity,
} from '../../database';
import { AuditController } from './audit.controller';
import { AuditService } from './audit.service';
import { AuditWriterService } from './audit-writer.service';
import { UserEntity } from '../../database';
import { AuditRequestContext } from '../../common/audit/audit-request-context';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      OperationLogEntity,
      PermissionChangeLogEntity,
      DashboardPublishLogEntity,
      DataSyncLogEntity,
      UserEntity,
    ]),
  ],
  controllers: [AuditController],
  providers: [AuditService, AuditWriterService, AuditRequestContext],
  exports: [AuditService, AuditWriterService, AuditRequestContext],
})
export class AuditModule {}
