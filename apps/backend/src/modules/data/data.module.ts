import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import {
  ComputedFieldEntity,
  DataSyncLogEntity,
  DashboardEntity,
  DataSourceEntity,
  DatasetEntity,
  DatasetFieldEntity,
  FieldMappingEntity,
  OperationLogEntity,
  SyncTaskEntity,
} from '../../database';
import { DataController } from './data.controller';
import { DataService } from './data.service';
import { IngestionService } from './ingestion.service';
import { PermissionModule } from '../permission/permission.module';
import { DashboardRevisionModule } from '../dashboard-revision/dashboard-revision.module';
import { SecretProtectionModule } from '../security/secret-protection/secret-protection.module';
import { AuditModule } from '../audit/audit.module';

@Module({
  imports: [
    AuditModule,
    PermissionModule,
    DashboardRevisionModule,
    SecretProtectionModule,
    TypeOrmModule.forFeature([
      DataSourceEntity,
      DatasetEntity,
      DatasetFieldEntity,
      FieldMappingEntity,
      ComputedFieldEntity,
      DashboardEntity,
      SyncTaskEntity,
      DataSyncLogEntity,
      OperationLogEntity,
    ]),
  ],
  controllers: [DataController],
  providers: [DataService, IngestionService],
  exports: [DataService, IngestionService],
})
export class DataModule {}
