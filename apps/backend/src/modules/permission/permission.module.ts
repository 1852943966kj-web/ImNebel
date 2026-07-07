import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import {
  DashboardAccessRuleEntity,
  DataRuleEntity,
  DepartmentEntity,
  FieldRuleEntity,
  PermissionChangeLogEntity,
  PermissionEntity,
  RolePermissionRelEntity,
  UserEntity,
  UserOwnerRelEntity,
  UserRoleRelEntity,
} from '../../database';
import { PermissionController } from './permission.controller';
import { PermissionResolverService } from './permission-resolver.service';
import { PermissionService } from './permission.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      PermissionEntity,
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
