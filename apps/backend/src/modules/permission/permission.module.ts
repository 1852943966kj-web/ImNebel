import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import {
  DashboardAccessRuleEntity,
  DataRuleEntity,
  DepartmentEntity,
  FieldRuleEntity,
  PermissionChangeLogEntity,
  PermissionEntity,
  RoleEntity,
  RolePermissionRelEntity,
  UserEntity,
  UserOwnerRelEntity,
  UserRoleRelEntity,
} from '../../database';
import { PermissionController } from './permission.controller';
import { PermissionResolverService } from './permission-resolver.service';
import { PermissionService } from './permission.service';
import { DashboardRevisionModule } from '../dashboard-revision/dashboard-revision.module';
import { AuditModule } from '../audit/audit.module';

@Module({
  imports: [
    AuditModule,
    DashboardRevisionModule,
    TypeOrmModule.forFeature([
      PermissionEntity,
      RoleEntity,
      RolePermissionRelEntity,
      DashboardAccessRuleEntity,
      DataRuleEntity,
      DepartmentEntity,
      FieldRuleEntity,
      UserEntity,
      UserRoleRelEntity,
      UserOwnerRelEntity,
      PermissionChangeLogEntity,
    ]),
  ],
  controllers: [PermissionController],
  providers: [PermissionService, PermissionResolverService],
  exports: [PermissionService, PermissionResolverService],
})
export class PermissionModule {}
