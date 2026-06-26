import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import {
  DepartmentEntity,
  RoleEntity,
  UserEntity,
  UserOwnerRelEntity,
} from '../../database';
import { OrgController } from './org.controller';
import { OrgService } from './org.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      UserEntity,
      DepartmentEntity,
      RoleEntity,
      UserOwnerRelEntity,
    ]),
  ],
  controllers: [OrgController],
  providers: [OrgService],
  exports: [OrgService],
})
export class OrgModule {}