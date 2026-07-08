import { Body, Controller, Delete, Get, Param, Patch, Post, Put, Query, UseGuards } from '@nestjs/common';
import { CreateDepartmentDto } from './dto/create-department.dto';
import { CreateRoleDto } from './dto/create-role.dto';
import { CreateUserOwnerRelationDto } from './dto/create-user-owner-relation.dto';
import { CreateUserDto } from './dto/create-user.dto';
import { QueryDepartmentsDto } from './dto/query-departments.dto';
import { QueryUsersDto } from './dto/query-users.dto';
import { UpdateDepartmentDto } from './dto/update-department.dto';
import { UpdateRoleDto } from './dto/update-role.dto';
import { UpdateUserDto } from './dto/update-user.dto';
import { OrgService } from './org.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { AdminGuard } from '../../common/guards/admin.guard';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';

@UseGuards(JwtAuthGuard, AdminGuard)
@Controller('api/admin')
export class OrgController {
  constructor(private readonly orgService: OrgService) {}

  @Get('users')
  @RequirePermission('user:manage')
  getUsers(@Query() query: QueryUsersDto) {
    return this.orgService.getUsers(query);
  }

  @Post('org/internal-bi-accounts/ensure')
  @RequirePermission('user:manage')
  ensureInternalBiAccounts() {
    return this.orgService.ensureInternalBiAccounts();
  }

  @Post('users')
  @RequirePermission('user:manage')
  createUser(@Body() payload: CreateUserDto) {
    return this.orgService.createUser(payload);
  }

  @Put('users/:id')
  @RequirePermission('user:manage')
  updateUser(@Param('id') id: string, @Body() payload: UpdateUserDto) {
    return this.orgService.updateUser(id, payload);
  }

  @Patch('users/:id/disable')
  @RequirePermission('user:manage')
  disableUser(@Param('id') id: string) {
    return this.orgService.disableUser(id);
  }

  @Patch('users/:id/enable')
  @RequirePermission('user:manage')
  enableUser(@Param('id') id: string) {
    return this.orgService.enableUser(id);
  }

  @Delete('users/:id')
  @RequirePermission('user:manage')
  deleteUser(@Param('id') id: string) {
    return this.orgService.deleteUser(id);
  }

  @Get('departments')
  @RequirePermission('user:manage')
  getDepartments(@Query() query: QueryDepartmentsDto) {
    return this.orgService.getDepartments(query);
  }

  @Get('departments/tree')
  @RequirePermission('user:manage')
  getDepartmentTree() {
    return this.orgService.getDepartmentTree();
  }

  @Post('departments')
  @RequirePermission('user:manage')
  createDepartment(@Body() payload: CreateDepartmentDto) {
    return this.orgService.createDepartment(payload);
  }

  @Put('departments/:id')
  @RequirePermission('user:manage')
  updateDepartment(@Param('id') id: string, @Body() payload: UpdateDepartmentDto) {
    return this.orgService.updateDepartment(id, payload);
  }

  @Patch('departments/:id/disable')
  @RequirePermission('user:manage')
  disableDepartment(@Param('id') id: string) {
    return this.orgService.disableDepartment(id);
  }

  @Patch('departments/:id/enable')
  @RequirePermission('user:manage')
  enableDepartment(@Param('id') id: string) {
    return this.orgService.enableDepartment(id);
  }

  @Delete('departments/:id')
  @RequirePermission('user:manage')
  deleteDepartment(@Param('id') id: string) {
    return this.orgService.deleteDepartment(id);
  }

  @Get('roles')
  @RequirePermission('role:manage')
  getRoles() {
    return this.orgService.getRoles();
  }

  @Post('roles')
  @RequirePermission('role:manage')
  createRole(@Body() payload: CreateRoleDto) {
    return this.orgService.createRole(payload);
  }

  @Put('roles/:id')
  @RequirePermission('role:manage')
  updateRole(@Param('id') id: string, @Body() payload: UpdateRoleDto) {
    return this.orgService.updateRole(id, payload);
  }

  @Patch('roles/:id/disable')
  @RequirePermission('role:manage')
  disableRole(@Param('id') id: string) {
    return this.orgService.disableRole(id);
  }

  @Patch('roles/:id/enable')
  @RequirePermission('role:manage')
  enableRole(@Param('id') id: string) {
    return this.orgService.enableRole(id);
  }

  @Delete('roles/:id')
  @RequirePermission('role:manage')
  deleteRole(@Param('id') id: string) {
    return this.orgService.deleteRole(id);
  }

  @Get('user-owner-relations')
  @RequirePermission('user:manage')
  getUserOwnerRelations() {
    return this.orgService.getUserOwnerRelations();
  }

  @Post('user-owner-relations')
  @RequirePermission('user:manage')
  createUserOwnerRelation(@Body() payload: CreateUserOwnerRelationDto) {
    return this.orgService.createUserOwnerRelation(payload);
  }

  @Delete('user-owner-relations/:id')
  @RequirePermission('user:manage')
  deleteUserOwnerRelation(@Param('id') id: string) {
    return this.orgService.deleteUserOwnerRelation(id);
  }
}
