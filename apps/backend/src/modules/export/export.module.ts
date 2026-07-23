import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import {
  DashboardAccessRuleEntity,
  DashboardExportRecordEntity,
  DashboardPublishEntity,
  DashboardScopeRuleEntity,
  OperationLogEntity,
  RoleEntity,
  UserEntity,
  UserRoleRelEntity,
} from '../../database';
import { DashboardModule } from '../dashboard/dashboard.module';
import { ExportController } from './export.controller';
import { ExportService } from './export.service';

@Module({
  imports: [
    DashboardModule,
    TypeOrmModule.forFeature([
      DashboardAccessRuleEntity,
      DashboardExportRecordEntity,
      DashboardPublishEntity,
      DashboardScopeRuleEntity,
      UserEntity,
      UserRoleRelEntity,
      OperationLogEntity,
      RoleEntity,
    ]),
  ],
  controllers: [ExportController],
  providers: [ExportService],
  exports: [ExportService],
})
export class ExportModule {}
