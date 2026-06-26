import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Like, Repository } from 'typeorm';
import {
  CommonStatus,
  DepartmentEntity,
  RoleEntity,
  UserEntity,
  UserOwnerRelEntity,
} from '../../database';
import { CreateDepartmentDto } from './dto/create-department.dto';
import { CreateRoleDto } from './dto/create-role.dto';
import { CreateUserOwnerRelationDto } from './dto/create-user-owner-relation.dto';
import { CreateUserDto } from './dto/create-user.dto';
import { QueryDepartmentsDto } from './dto/query-departments.dto';
import { QueryUsersDto } from './dto/query-users.dto';
import { UpdateDepartmentDto } from './dto/update-department.dto';
import { UpdateRoleDto } from './dto/update-role.dto';
import { UpdateUserDto } from './dto/update-user.dto';

@Injectable()
export class OrgService {
  constructor(
    @InjectRepository(UserEntity)
    private readonly userRepository: Repository<UserEntity>,
    @InjectRepository(DepartmentEntity)
    private readonly departmentRepository: Repository<DepartmentEntity>,
    @InjectRepository(RoleEntity)
    private readonly roleRepository: Repository<RoleEntity>,
    @InjectRepository(UserOwnerRelEntity)
    private readonly userOwnerRelRepository: Repository<UserOwnerRelEntity>,
  ) {}

  async getUsers(query: QueryUsersDto) {
    const where = query.keyword
      ? [{ username: Like(`%${query.keyword}%`) }, { userCode: Like(`%${query.keyword}%`) }]
      : {};

    const [list, total] = await this.userRepository.findAndCount({
      where,
      order: { createdAt: 'DESC' },
      skip: (query.pageNo - 1) * query.pageSize,
      take: query.pageSize,
    });

    return {
      list,
      total,
      pageNo: query.pageNo,
      pageSize: query.pageSize,
    };
  }

  async createUser(payload: CreateUserDto) {
    const exists = await this.userRepository.findOne({ where: { userCode: payload.userCode } });
    if (exists) {
      throw new ConflictException('用户编码已存在');
    }

    const entity = this.userRepository.create({
      userCode: payload.userCode,
      username: payload.username,
      mobile: payload.mobile ?? null,
      email: payload.email ?? null,
      deptId: payload.deptId ?? null,
      adminLevel: payload.adminLevel ?? 'user',
    });

    return this.userRepository.save(entity);
  }

  async updateUser(id: string, payload: UpdateUserDto) {
    const entity = await this.userRepository.findOne({ where: { id } });
    if (!entity) {
      throw new NotFoundException('用户不存在');
    }

    Object.assign(entity, {
      username: payload.username ?? entity.username,
      mobile: payload.mobile ?? entity.mobile,
      email: payload.email ?? entity.email,
      deptId: payload.deptId ?? entity.deptId,
      adminLevel: payload.adminLevel ?? entity.adminLevel,
    });

    return this.userRepository.save(entity);
  }

  async disableUser(id: string) {
    const entity = await this.userRepository.findOne({ where: { id } });
    if (!entity) {
      throw new NotFoundException('用户不存在');
    }

    entity.status = CommonStatus.INACTIVE;
    return this.userRepository.save(entity);
  }

  async getDepartments(query: QueryDepartmentsDto) {
    const where = query.keyword
      ? [{ deptName: Like(`%${query.keyword}%`) }, { deptCode: Like(`%${query.keyword}%`) }]
      : {};

    const [list, total] = await this.departmentRepository.findAndCount({
      where,
      order: { createdAt: 'DESC' },
      skip: (query.pageNo - 1) * query.pageSize,
      take: query.pageSize,
    });

    return {
      list,
      total,
      pageNo: query.pageNo,
      pageSize: query.pageSize,
    };
  }

  async getDepartmentTree() {
    return this.departmentRepository.find({
      order: { sortNo: 'ASC', createdAt: 'ASC' },
    });
  }

  async createDepartment(payload: CreateDepartmentDto) {
    const exists = await this.departmentRepository.findOne({ where: { deptCode: payload.deptCode } });
    if (exists) {
      throw new ConflictException('部门编码已存在');
    }

    const entity = this.departmentRepository.create({
      deptCode: payload.deptCode,
      deptName: payload.deptName,
      parentId: payload.parentId ?? null,
      deptPath: payload.deptPath ?? null,
    });

    return this.departmentRepository.save(entity);
  }

  async updateDepartment(id: string, payload: UpdateDepartmentDto) {
    const entity = await this.departmentRepository.findOne({ where: { id } });
    if (!entity) {
      throw new NotFoundException('部门不存在');
    }

    Object.assign(entity, {
      deptName: payload.deptName ?? entity.deptName,
      parentId: payload.parentId ?? entity.parentId,
      deptPath: payload.deptPath ?? entity.deptPath,
    });

    return this.departmentRepository.save(entity);
  }

  async disableDepartment(id: string) {
    const entity = await this.departmentRepository.findOne({ where: { id } });
    if (!entity) {
      throw new NotFoundException('部门不存在');
    }

    entity.status = CommonStatus.INACTIVE;
    return this.departmentRepository.save(entity);
  }

  async getRoles() {
    return this.roleRepository.find({
      order: { createdAt: 'DESC' },
    });
  }

  async createRole(payload: CreateRoleDto) {
    const exists = await this.roleRepository.findOne({ where: { roleCode: payload.roleCode } });
    if (exists) {
      throw new ConflictException('角色编码已存在');
    }

    const entity = this.roleRepository.create({
      roleCode: payload.roleCode,
      roleName: payload.roleName,
      roleType: payload.roleType ?? null,
      description: payload.description ?? null,
    });

    return this.roleRepository.save(entity);
  }

  async updateRole(id: string, payload: UpdateRoleDto) {
    const entity = await this.roleRepository.findOne({ where: { id } });
    if (!entity) {
      throw new NotFoundException('角色不存在');
    }

    Object.assign(entity, {
      roleName: payload.roleName ?? entity.roleName,
      roleType: payload.roleType ?? entity.roleType,
      description: payload.description ?? entity.description,
    });

    return this.roleRepository.save(entity);
  }

  async disableRole(id: string) {
    const entity = await this.roleRepository.findOne({ where: { id } });
    if (!entity) {
      throw new NotFoundException('角色不存在');
    }

    entity.status = CommonStatus.INACTIVE;
    return this.roleRepository.save(entity);
  }

  async getUserOwnerRelations() {
    return this.userOwnerRelRepository.find({
      order: { createdAt: 'DESC' },
    });
  }

  async createUserOwnerRelation(payload: CreateUserOwnerRelationDto) {
    const user = await this.userRepository.findOne({ where: { id: payload.userId } });
    if (!user) {
      throw new NotFoundException('用户不存在');
    }

    const exists = await this.userOwnerRelRepository.findOne({
      where: {
        userId: payload.userId,
        ownerType: payload.ownerType,
        ownerObjectCode: payload.ownerObjectCode,
      },
    });

    if (exists) {
      throw new ConflictException('归属关系已存在');
    }

    const entity = this.userOwnerRelRepository.create({
      userId: payload.userId,
      ownerType: payload.ownerType,
      ownerObjectCode: payload.ownerObjectCode,
      ownerObjectName: payload.ownerObjectName,
      effectiveFrom: payload.effectiveFrom ? new Date(payload.effectiveFrom) : null,
      effectiveTo: payload.effectiveTo ? new Date(payload.effectiveTo) : null,
    });

    if (entity.effectiveFrom && entity.effectiveTo && entity.effectiveFrom > entity.effectiveTo) {
      throw new BadRequestException('生效开始时间不能晚于结束时间');
    }

    return this.userOwnerRelRepository.save(entity);
  }

  async deleteUserOwnerRelation(id: string) {
    const entity = await this.userOwnerRelRepository.findOne({ where: { id } });
    if (!entity) {
      throw new NotFoundException('归属关系不存在');
    }

    await this.userOwnerRelRepository.delete({ id });
    return { success: true };
  }
}