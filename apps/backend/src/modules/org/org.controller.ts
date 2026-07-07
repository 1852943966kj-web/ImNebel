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
import { CurrentUser } from '../../common/decorators/current-user.decorator';

@UseGuards(JwtAuthGuard, AdminGuard)
@Controller('api/admin')
export class OrgController {
  constructor(private readonly orgService: OrgService) {}

  @Get('users')
  getUsers(@Query() query: QueryUsersDto) {
    return this.orgService.getUsers(query);
  }

  @Post('org/internal-bi-accounts/ensure')
  ensureInternalBiAccounts() {
    return this.orgService.ensureInternalBiAccounts();
  }

  @Post('users')
  createUser(@Body() payload: CreateUserDto) {
    return this.orgService.createUser(payload);
  }

  @Put('users/:id')
  updateUser(@Param('id') id: string, @Body() payload: UpdateUserDto) {
    return this.orgService.updateUser(id, payload);
  }

  @Patch('users/:id/disable')
  disableUser(@Param('id') id: string) {
    return this.orgService.disableUser(id);
  }

  @Patch('users/:id/enable')
  enableUser(@Param('id') id: string) {
    return this.orgService.enableUser(id);
  }

  @Delete('users/:id')
  deleteUser(@Param('id') id: string) {
    return this.orgService.deleteUser(id);
  }

  @Get('departments')
  getDepartments(@Query() query: QueryDepartmentsDto) {
    return this.orgService.getDepartments(query);
  }

  @Get('departments/tree')
  getDepartmentTree() {
    return this.orgService.getDepartmentTree();
  }

  @Post('departments')
  createDepartment(@Body() payload: CreateDepartmentDto) {
    return this.orgService.createDepartment(payload);
  }

  @Put('departments/:id')
  updateDepartment(@Param('id') id: string, @Body() payload: UpdateDepartmentDto) {
    return this.orgService.updateDepartment(id, payload);
  }

  @Patch('departments/:id/disable')
  disableDepartment(@Param('id') id: string) {
    return this.orgService.disableDepartment(id);
  }

  @Patch('departments/:id/enable')
  enableDepartment(@Param('id') id: string) {
    return this.orgService.enableDepartment(id);
  }

  @Delete('departments/:id')
  deleteDepartment(@Param('id') id: string) {
    return this.orgService.deleteDepartment(id);
  }

  @Get('roles')
  getRoles() {
    return this.orgService.getRoles();
  }

  @Post('roles')
  createRole(@Body() payload: CreateRoleDto) {
    return this.orgService.createRole(payload);
  }

  @Put('roles/:id')
  updateRole(@Param('id') id: string, @Body() payload: UpdateRoleDto) {
    return this.orgService.updateRole(id, payload);
  }

  @Patch('roles/:id/disable')
  disableRole(@Param('id') id: string) {
    return this.orgService.disableRole(id);
  }

  @Patch('roles/:id/enable')
  enableRole(@Param('id') id: string) {
    return this.orgService.enableRole(id);
  }

  @Delete('roles/:id')
  deleteRole(@Param('id') id: string) {
    return this.orgService.deleteRole(id);
  }

  @Get('user-owner-relations')
  getUserOwnerRelations() {
    return this.orgService.getUserOwnerRelations();
  }

  @Post('user-owner-relations')
  createUserOwnerRelation(@Body() payload: CreateUserOwnerRelationDto) {
    return this.orgService.createUserOwnerRelation(payload);
  }

  @Delete('user-owner-relations/:id')
  deleteUserOwnerRelation(@Param('id') id: string) {
    return this.orgService.deleteUserOwnerRelation(id);
  }
}
