import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import {
  DepartmentEntity,
  OperationLogEntity,
  RoleEntity,
  UserEntity,
  UserOwnerRelEntity,
  UserRoleRelEntity,
} from '../../database';
import { OrgController } from './org.controller';
import { OrgService } from './org.service';
import { DashboardRevisionModule } from '../dashboard-revision/dashboard-revision.module';

@Module({
  imports: [
    DashboardRevisionModule,
    TypeOrmModule.forFeature([
      UserEntity,
      DepartmentEntity,
      RoleEntity,
      UserOwnerRelEntity,
      UserRoleRelEntity,
      OperationLogEntity,
    ]),
  ],
  controllers: [OrgController],
  providers: [OrgService],
  exports: [OrgService],
})
export class OrgModule {}
