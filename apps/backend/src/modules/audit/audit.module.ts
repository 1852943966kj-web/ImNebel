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

@Module({
  imports: [
    TypeOrmModule.forFeature([
      OperationLogEntity,
      PermissionChangeLogEntity,
      DashboardPublishLogEntity,
      DataSyncLogEntity,
    ]),
  ],
  controllers: [AuditController],
  providers: [AuditService],
  exports: [AuditService],
})
export class AuditModule {}
