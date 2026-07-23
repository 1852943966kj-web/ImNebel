import {
  BadRequestException,
  Optional,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleInit,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import * as bcrypt from 'bcrypt';
import { DataSource, EntityManager, In, Like, Repository } from 'typeorm';
import {
  CommonStatus,
  DashboardAccessRuleEntity,
  DashboardScopeRuleEntity,
  DataRuleEntity,
  DepartmentEntity,
  FieldRuleEntity,
  OperationLogEntity,
  RoleEntity,
  RolePermissionRelEntity,
  UserEntity,
  UserOwnerRelEntity,
  UserRoleRelEntity,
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
import { DashboardRevisionService } from '../dashboard-revision/dashboard-revision.service';

const INTERNAL_BI_DEPARTMENTS = [
  { deptCode: 'tmall', deptName: '天猫部', sortNo: 10 },
  { deptCode: 'jd', deptName: '京东部', sortNo: 20 },
  { deptCode: 'content_ecommerce', deptName: '内容电商部', sortNo: 30 },
  { deptCode: 'pdd', deptName: '拼多多部', sortNo: 40 },
  { deptCode: 'finance', deptName: '财务部', sortNo: 50 },
  { deptCode: 'tech', deptName: '技术部', sortNo: 60 },
] as const;

const INTERNAL_BI_TEST_ACCOUNTS = [
  { deptCode: 'tmall', deptName: '天猫部', userCode: 'tmall_test', username: '天猫部测试账号', password: 'tmall123' },
  { deptCode: 'jd', deptName: '京东部', userCode: 'jd_test', username: '京东部测试账号', password: 'jd123' },
  { deptCode: 'content_ecommerce', deptName: '内容电商部', userCode: 'content_test', username: '内容电商部测试账号', password: 'content123' },
  { deptCode: 'pdd', deptName: '拼多多部', userCode: 'pdd_test', username: '拼多多部测试账号', password: 'pdd123' },
  { deptCode: 'finance', deptName: '财务部', userCode: 'finance_test', username: '财务部测试账号', password: 'finance123' },
  { deptCode: 'tech', deptName: '技术部', userCode: 'tech_test', username: '技术部测试账号', password: 'tech123' },
] as const;

const TEST_ACCOUNT_PASSWORD_SALT_ROUNDS = 10;

@Injectable()
export class OrgService implements OnModuleInit {
  private readonly logger = new Logger(OrgService.name);

  constructor(
    @InjectRepository(UserEntity)
    private readonly userRepository: Repository<UserEntity>,
    @InjectRepository(DepartmentEntity)
    private readonly departmentRepository: Repository<DepartmentEntity>,
    @InjectRepository(RoleEntity)
    private readonly roleRepository: Repository<RoleEntity>,
    @InjectRepository(UserOwnerRelEntity)
    private readonly userOwnerRelRepository: Repository<UserOwnerRelEntity>,
    @InjectRepository(UserRoleRelEntity)
    private readonly userRoleRelRepository?: Repository<UserRoleRelEntity>,
    @Optional()
    @InjectRepository(OperationLogEntity)
    private readonly operationLogRepository?: Repository<OperationLogEntity>,
    @Optional()
    private readonly dashboardRevisionService?: DashboardRevisionService,
    @Optional()
    private readonly dataSource?: DataSource,
  ) {}

  async onModuleInit() {
    if (!this.isInternalBiAccountInitializationEnabled()) {
      this.logger.warn('生产环境未启用内部测试账号初始化，已跳过自动创建');
      return;
    }

    try {
      await this.ensureInternalBiAccounts();
    } catch (error: any) {
      this.logger.warn(`ensure internal BI accounts failed: ${error?.message || error}`);
    }
  }

  async getUsers(query: QueryUsersDto) {
    const baseWhere: Record<string, unknown> = {};
    if (query.deptId) baseWhere.deptId = query.deptId;
    const status = this.normalizeCommonStatus(query.status);
    if (status) baseWhere.status = status;
    const where = query.keyword
      ? [
          { ...baseWhere, username: Like(`%${query.keyword}%`) },
          { ...baseWhere, userCode: Like(`%${query.keyword}%`) },
          { ...baseWhere, mobile: Like(`%${query.keyword}%`) },
          { ...baseWhere, email: Like(`%${query.keyword}%`) },
        ]
      : baseWhere;

    const [list, total] = await this.userRepository.findAndCount({
      where,
      order: { createdAt: 'DESC' },
      skip: (query.pageNo - 1) * query.pageSize,
      take: query.pageSize,
    });

    const deptIds = [...new Set(list.map((item) => item.deptId).filter(Boolean))] as string[];
    const departments = deptIds.length
      ? await this.departmentRepository.find({ where: { id: In(deptIds) } })
      : [];
    const deptMap = new Map(departments.map((item) => [item.id, item]));

    return {
      list: list.map((item) => {
        const testAccount = this.getInternalTestAccount(item.userCode);
        return {
          ...item,
          deptName: item.deptId ? deptMap.get(item.deptId)?.deptName ?? '' : '',
          deptCode: item.deptId ? deptMap.get(item.deptId)?.deptCode ?? '' : '',
          isInternalTestAccount: Boolean(testAccount),
          initialPassword: testAccount?.password ?? item.initialPassword ?? null,
          testPassword: testAccount?.password ?? null,
        };
      }),
      total,
      pageNo: query.pageNo,
      pageSize: query.pageSize,
    };
  }

  async ensureInternalBiAccounts() {
    if (!this.isInternalBiAccountInitializationEnabled()) {
      throw new ForbiddenException('生产环境未启用内部测试账号初始化');
    }

    const departments: DepartmentEntity[] = [];
    for (const item of INTERNAL_BI_DEPARTMENTS) {
      const department = await this.ensureDepartment(item);
      departments.push(department);
    }

    const role = await this.getDefaultViewerRole();
    const testAccounts: Array<{
      deptCode: string;
      deptName: string;
      userId: string;
      userCode: string;
      username: string;
      password: string;
      roleCode: string | null;
    }> = [];
    for (const item of INTERNAL_BI_TEST_ACCOUNTS) {
      const department = departments.find((dept) => dept.deptCode === item.deptCode);
      if (!department) continue;
      const user = await this.ensureTestUser(item, department.id);
      if (role && this.userRoleRelRepository) {
        await this.ensureUserRole(user.id, role.id);
      }
      testAccounts.push({
        deptCode: item.deptCode,
        deptName: item.deptName,
        userId: user.id,
        userCode: item.userCode,
        username: user.username,
        password: item.password,
        roleCode: role?.roleCode ?? null,
      });
    }

    return {
      departments: departments.map((item) => ({
        id: item.id,
        deptCode: item.deptCode,
        deptName: item.deptName,
      })),
      testAccounts,
    };
  }

  async createUser(payload: CreateUserDto, operatorUserId?: string) {
    const exists = await this.userRepository.findOne({ where: { userCode: payload.userCode } });
    if (exists) {
      throw new ConflictException('User code already exists');
    }

    const defaultPassword = payload.password || `${payload.userCode}123`;
    const entity = this.userRepository.create({
      userCode: payload.userCode,
      username: payload.username,
      mobile: payload.mobile ?? null,
      email: payload.email ?? null,
      passwordHash: await bcrypt.hash(defaultPassword, TEST_ACCOUNT_PASSWORD_SALT_ROUNDS),
      initialPassword: defaultPassword,
      deptId: payload.deptId ?? null,
      adminLevel: payload.adminLevel ?? 'user',
    });

    const saved = await this.userRepository.save(entity);
    await this.writeOperationLog(operatorUserId, 'create_user', 'user', saved.id, saved.username, { userCode: saved.userCode });
    await this.commitDashboardPermissionRevision();
    return saved;
  }

  async updateUser(id: string, payload: UpdateUserDto, operatorUserId?: string) {
    const entity = await this.userRepository.findOne({ where: { id } });
    if (!entity) {
      throw new NotFoundException('User not found');
    }

    Object.assign(entity, {
      username: payload.username ?? entity.username,
      mobile: payload.mobile ?? entity.mobile,
      email: payload.email ?? entity.email,
      deptId: payload.deptId ?? entity.deptId,
      adminLevel: payload.adminLevel ?? entity.adminLevel,
    });

    const saved = await this.userRepository.save(entity);
    await this.writeOperationLog(operatorUserId, 'update_user', 'user', saved.id, saved.username, { userCode: saved.userCode });
    await this.commitDashboardPermissionRevision();
    return saved;
  }

  async disableUser(id: string, operatorUserId?: string) {
    const entity = await this.userRepository.findOne({ where: { id } });
    if (!entity) {
      throw new NotFoundException('User not found');
    }

    entity.status = CommonStatus.INACTIVE;
    const saved = await this.userRepository.save(entity);
    await this.writeOperationLog(operatorUserId, 'disable_user', 'user', saved.id, saved.username, { userCode: saved.userCode });
    await this.commitDashboardPermissionRevision();
    return saved;
  }

  async enableUser(id: string, operatorUserId?: string) {
    const entity = await this.userRepository.findOne({ where: { id } });
    if (!entity) {
      throw new NotFoundException('User not found');
    }

    entity.status = CommonStatus.ACTIVE;
    const saved = await this.userRepository.save(entity);
    await this.writeOperationLog(operatorUserId, 'enable_user', 'user', saved.id, saved.username, { userCode: saved.userCode });
    await this.commitDashboardPermissionRevision();
    return saved;
  }

  async deleteUser(id: string, operatorUserId?: string) {
    const entity = await this.userRepository.findOne({ where: { id } });
    if (!entity) {
      throw new NotFoundException('User not found');
    }

    if (this.userRoleRelRepository) {
      await this.userRoleRelRepository.delete({ userId: id });
    }
    await this.userOwnerRelRepository.delete({ userId: id });
    await this.userRepository.delete({ id });
    await this.writeOperationLog(operatorUserId, 'delete_user', 'user', entity.id, entity.username, { userCode: entity.userCode });
    await this.commitDashboardPermissionRevision();
    return { success: true };
  }

  async getDepartments(query: QueryDepartmentsDto) {
    const baseWhere: Record<string, unknown> = {};
    if (query.parentId) baseWhere.parentId = query.parentId;
    const status = this.normalizeCommonStatus(query.status);
    if (status) baseWhere.status = status;
    const where = query.keyword
      ? [
          { ...baseWhere, deptName: Like(`%${query.keyword}%`) },
          { ...baseWhere, deptCode: Like(`%${query.keyword}%`) },
        ]
      : baseWhere;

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

  async createDepartment(payload: CreateDepartmentDto, operatorUserId?: string) {
    const exists = await this.departmentRepository.findOne({ where: { deptCode: payload.deptCode } });
    if (exists) {
      throw new ConflictException('Department code already exists');
    }

    const entity = this.departmentRepository.create({
      deptCode: payload.deptCode,
      deptName: payload.deptName,
      parentId: payload.parentId ?? null,
      deptPath: payload.deptPath ?? null,
    });

    const saved = await this.departmentRepository.save(entity);
    await this.writeOperationLog(operatorUserId, 'create_department', 'department', saved.id, saved.deptName, { deptCode: saved.deptCode });
    await this.commitDashboardPermissionRevision();
    return saved;
  }

  async updateDepartment(id: string, payload: UpdateDepartmentDto, operatorUserId?: string) {
    const entity = await this.departmentRepository.findOne({ where: { id } });
    if (!entity) {
      throw new NotFoundException('Department not found');
    }

    Object.assign(entity, {
      deptName: payload.deptName ?? entity.deptName,
      parentId: payload.parentId ?? entity.parentId,
      deptPath: payload.deptPath ?? entity.deptPath,
    });

    const saved = await this.departmentRepository.save(entity);
    await this.writeOperationLog(operatorUserId, 'update_department', 'department', saved.id, saved.deptName, { deptCode: saved.deptCode });
    await this.commitDashboardPermissionRevision();
    return saved;
  }

  async disableDepartment(id: string, operatorUserId?: string) {
    const entity = await this.departmentRepository.findOne({ where: { id } });
    if (!entity) {
      throw new NotFoundException('Department not found');
    }

    entity.status = CommonStatus.INACTIVE;
    const saved = await this.departmentRepository.save(entity);
    await this.writeOperationLog(operatorUserId, 'disable_department', 'department', saved.id, saved.deptName, { deptCode: saved.deptCode });
    await this.commitDashboardPermissionRevision();
    return saved;
  }

  async enableDepartment(id: string, operatorUserId?: string) {
    const entity = await this.departmentRepository.findOne({ where: { id } });
    if (!entity) {
      throw new NotFoundException('Department not found');
    }

    entity.status = CommonStatus.ACTIVE;
    const saved = await this.departmentRepository.save(entity);
    await this.writeOperationLog(operatorUserId, 'enable_department', 'department', saved.id, saved.deptName, { deptCode: saved.deptCode });
    await this.commitDashboardPermissionRevision();
    return saved;
  }

  async deleteDepartment(id: string, operatorUserId?: string) {
    const entity = await this.departmentRepository.findOne({ where: { id } });
    if (!entity) {
      throw new NotFoundException('Department not found');
    }

    await this.departmentRepository.delete({ id });
    await this.writeOperationLog(operatorUserId, 'delete_department', 'department', entity.id, entity.deptName, { deptCode: entity.deptCode });
    await this.commitDashboardPermissionRevision();
    return { success: true };
  }

  async getRoles() {
    return this.roleRepository.find({
      order: { createdAt: 'DESC' },
    });
  }

  async createRole(payload: CreateRoleDto, operatorUserId?: string) {
    const exists = await this.roleRepository.findOne({ where: { roleCode: payload.roleCode } });
    if (exists) {
      throw new ConflictException('Role code already exists');
    }

    const entity = this.roleRepository.create({
      roleCode: payload.roleCode,
      roleName: payload.roleName,
      roleType: payload.roleType ?? null,
      description: payload.description ?? null,
    });

    const saved = await this.roleRepository.save(entity);
    await this.writeOperationLog(operatorUserId, 'create_role', 'role', saved.id, saved.roleName, { roleCode: saved.roleCode });
    await this.commitDashboardPermissionRevision();
    return saved;
  }

  async updateRole(id: string, payload: UpdateRoleDto, operatorUserId?: string) {
    const entity = await this.roleRepository.findOne({ where: { id } });
    if (!entity) {
      throw new NotFoundException('Role not found');
    }

    Object.assign(entity, {
      roleName: payload.roleName ?? entity.roleName,
      roleType: payload.roleType ?? entity.roleType,
      description: payload.description ?? entity.description,
    });

    const saved = await this.roleRepository.save(entity);
    await this.writeOperationLog(operatorUserId, 'update_role', 'role', saved.id, saved.roleName, { roleCode: saved.roleCode });
    await this.commitDashboardPermissionRevision();
    return saved;
  }

  async disableRole(id: string, operatorUserId?: string) {
    const entity = await this.roleRepository.findOne({ where: { id } });
    if (!entity) {
      throw new NotFoundException('Role not found');
    }

    const saved = await this.saveRoleStatus(entity, CommonStatus.INACTIVE);
    await this.writeOperationLog(operatorUserId, 'disable_role', 'role', saved.id, saved.roleName, { roleCode: saved.roleCode });
    return saved;
  }

  async enableRole(id: string, operatorUserId?: string) {
    const entity = await this.roleRepository.findOne({ where: { id } });
    if (!entity) {
      throw new NotFoundException('Role not found');
    }

    const saved = await this.saveRoleStatus(entity, CommonStatus.ACTIVE);
    await this.writeOperationLog(operatorUserId, 'enable_role', 'role', saved.id, saved.roleName, { roleCode: saved.roleCode });
    return saved;
  }

  async deleteRole(id: string, operatorUserId?: string) {
    const entity = await this.roleRepository.findOne({ where: { id } });
    if (!entity) {
      throw new NotFoundException('Role not found');
    }

    if (this.dataSource) {
      await this.dataSource.transaction(async (manager) => {
        await manager.getRepository(UserRoleRelEntity).delete({ roleId: id });
        await manager.getRepository(RolePermissionRelEntity).delete({ roleId: id });
        await manager.getRepository(DashboardAccessRuleEntity).delete({ subjectType: 'role', subjectId: id });
        await manager.getRepository(DashboardScopeRuleEntity).delete({ subjectType: 'role', subjectId: id });
        await manager.getRepository(DataRuleEntity).delete({ subjectType: 'role', subjectId: id });
        await manager.getRepository(FieldRuleEntity).delete({ subjectType: 'role', subjectId: id });
        await manager.getRepository(RoleEntity).delete({ id });
        await this.commitDashboardPermissionRevision(manager);
      });
    } else {
      await this.userRoleRelRepository?.delete({ roleId: id });
      await this.roleRepository.delete({ id });
      await this.commitDashboardPermissionRevision();
    }
    await this.writeOperationLog(operatorUserId, 'delete_role', 'role', entity.id, entity.roleName, { roleCode: entity.roleCode });
    return { success: true };
  }

  async getUserOwnerRelations() {
    const relations = await this.userOwnerRelRepository.find({
      order: { createdAt: 'DESC' },
    });
    const userIds = [...new Set(relations.map((item) => item.userId).filter(Boolean))];
    const users = userIds.length
      ? await this.userRepository.find({ where: { id: In(userIds) } })
      : [];
    const userMap = new Map(users.map((user) => [user.id, user]));

    return relations.map((relation) => {
      const user = userMap.get(relation.userId);
      return {
        ...relation,
        username: user?.username ?? relation.userId,
        userName: user?.username ?? relation.userId,
        userCode: user?.userCode ?? '',
      };
    });
  }

  async createUserOwnerRelation(payload: CreateUserOwnerRelationDto, operatorUserId?: string) {
    const normalized = this.normalizeUserOwnerPayload(payload);
    const user = await this.userRepository.findOne({ where: { id: payload.userId } });
    if (!user) {
      throw new NotFoundException('User not found');
    }

    const exists = await this.userOwnerRelRepository.findOne({
      where: {
        userId: payload.userId,
        ownerType: payload.ownerType,
        ownerObjectCode: normalized.ownerObjectCode,
      },
    });

    if (exists) {
      throw new ConflictException('Owner relation already exists');
    }

    const entity = this.userOwnerRelRepository.create({
      userId: payload.userId,
      ownerType: payload.ownerType,
      ownerObjectCode: normalized.ownerObjectCode,
      ownerObjectName: normalized.ownerObjectName,
      status: CommonStatus.ACTIVE,
      effectiveFrom: normalized.effectiveFrom ? new Date(normalized.effectiveFrom) : null,
      effectiveTo: normalized.effectiveTo ? new Date(normalized.effectiveTo) : null,
    });

    if (entity.effectiveFrom && entity.effectiveTo && entity.effectiveFrom > entity.effectiveTo) {
      throw new BadRequestException('Invalid effective date range');
    }

    const saved = await this.userOwnerRelRepository.save(entity);
    await this.writeOperationLog(operatorUserId, 'create_user_owner_relation', 'user_owner_relation', saved.id, saved.ownerObjectName, {
      userId: saved.userId,
      ownerType: saved.ownerType,
      ownerObjectCode: saved.ownerObjectCode,
    });
    await this.commitDashboardPermissionRevision();
    return saved;
  }

  private normalizeUserOwnerPayload(payload: CreateUserOwnerRelationDto) {
    const aliasPayload = payload as CreateUserOwnerRelationDto & {
      ownerCode?: string;
      ownerName?: string;
      validFrom?: string;
      validTo?: string;
    };
    const ownerObjectCode = (payload.ownerObjectCode || aliasPayload.ownerCode || '').trim();
    const ownerObjectName = (payload.ownerObjectName || aliasPayload.ownerName || '').trim();

    if (!ownerObjectCode) {
      throw new BadRequestException('归属对象编码不能为空');
    }
    if (!ownerObjectName) {
      throw new BadRequestException('归属对象名称不能为空');
    }

    return {
      ownerObjectCode,
      ownerObjectName,
      effectiveFrom: payload.effectiveFrom || aliasPayload.validFrom,
      effectiveTo: payload.effectiveTo || aliasPayload.validTo,
    };
  }

  async deleteUserOwnerRelation(id: string, operatorUserId?: string) {
    const entity = await this.userOwnerRelRepository.findOne({ where: { id } });
    if (!entity) {
      throw new NotFoundException('Owner relation not found');
    }

    await this.userOwnerRelRepository.delete({ id });
    await this.writeOperationLog(operatorUserId, 'delete_user_owner_relation', 'user_owner_relation', entity.id, entity.ownerObjectName, {
      userId: entity.userId,
      ownerType: entity.ownerType,
      ownerObjectCode: entity.ownerObjectCode,
    });
    await this.commitDashboardPermissionRevision();
    return { success: true };
  }

  private async saveRoleStatus(entity: RoleEntity, status: CommonStatus) {
    if (!this.dataSource) {
      entity.status = status;
      const saved = await this.roleRepository.save(entity);
      await this.commitDashboardPermissionRevision();
      return saved;
    }

    return this.dataSource.transaction(async (manager) => {
      entity.status = status;
      const saved = await manager.getRepository(RoleEntity).save(entity);
      await this.commitDashboardPermissionRevision(manager);
      return saved;
    });
  }

  private async commitDashboardPermissionRevision(manager?: EntityManager) {
    if (!this.dashboardRevisionService) return;
    if (manager) await this.dashboardRevisionService.commitPermissionRevision({}, manager);
    else await this.dashboardRevisionService.commitPermissionRevision({});
  }

  private normalizeOperatorUserId(operatorUserId?: string) {
    return String(operatorUserId || '').trim() || 'system';
  }

  private async writeOperationLog(
    operatorUserId: string | undefined,
    actionCode: string,
    objectType: string,
    objectId: string | null,
    objectName: string | null,
    requestSnapshot: Record<string, unknown> = {},
  ) {
    if (!this.operationLogRepository) return;
    await this.operationLogRepository.save(this.operationLogRepository.create({
      operatorUserId: this.normalizeOperatorUserId(operatorUserId),
      moduleCode: 'org',
      actionCode,
      objectType,
      objectId,
      objectName,
      resultStatus: 'success',
      requestSnapshot,
    }));
  }

  private async ensureDepartment(item: { deptCode: string; deptName: string; sortNo: number }) {
    const exists = await this.departmentRepository.findOne({ where: { deptCode: item.deptCode } });
    if (exists) {
      let changed = false;
      if (exists.deptName !== item.deptName) {
        exists.deptName = item.deptName;
        changed = true;
      }
      if (exists.status !== CommonStatus.ACTIVE) {
        exists.status = CommonStatus.ACTIVE;
        changed = true;
      }
      if (exists.sortNo !== item.sortNo) {
        exists.sortNo = item.sortNo;
        changed = true;
      }
      return changed ? this.departmentRepository.save(exists) : exists;
    }

    return this.departmentRepository.save(
      this.departmentRepository.create({
        deptCode: item.deptCode,
        deptName: item.deptName,
        parentId: null,
        deptPath: item.deptCode,
        sortNo: item.sortNo,
        status: CommonStatus.ACTIVE,
      }),
    );
  }

  private async ensureTestUser(
    item: { userCode: string; username: string; password: string },
    deptId: string,
  ) {
    const exists = await this.userRepository.findOne({ where: { userCode: item.userCode } });
    const passwordHash = await bcrypt.hash(item.password, TEST_ACCOUNT_PASSWORD_SALT_ROUNDS);
    if (exists) {
      let changed = false;
      if (exists.username !== item.username) {
        exists.username = item.username;
        changed = true;
      }
      if (exists.deptId !== deptId) {
        exists.deptId = deptId;
        changed = true;
      }
      if (exists.status !== CommonStatus.ACTIVE) {
        exists.status = CommonStatus.ACTIVE;
        changed = true;
      }
      if (exists.adminLevel !== 'user') {
        exists.adminLevel = 'user';
        changed = true;
      }
      if (!exists.passwordHash) {
        exists.passwordHash = passwordHash;
        changed = true;
      }
      if (exists.initialPassword !== item.password) {
        exists.initialPassword = item.password;
        changed = true;
      }
      return changed ? this.userRepository.save(exists) : exists;
    }

    return this.userRepository.save(
      this.userRepository.create({
        userCode: item.userCode,
        username: item.username,
        passwordHash,
        initialPassword: item.password,
        deptId,
        adminLevel: 'user',
        status: CommonStatus.ACTIVE,
      }),
    );
  }

  private async getDefaultViewerRole() {
    return this.roleRepository.findOne({ where: { roleCode: 'user' } });
  }

  private isInternalBiAccountInitializationEnabled() {
    const explicit = String(process.env.ENABLE_INTERNAL_BI_ACCOUNTS ?? '').trim().toLowerCase();
    if (['true', '1', 'yes', 'on'].includes(explicit)) return true;
    if (['false', '0', 'no', 'off'].includes(explicit)) return false;
    return String(process.env.NODE_ENV ?? '').trim().toLowerCase() !== 'production';
  }

  private normalizeCommonStatus(status?: string): CommonStatus | undefined {
    const normalized = String(status ?? '').trim().toLowerCase();
    if (normalized === CommonStatus.ACTIVE) return CommonStatus.ACTIVE;
    if (normalized === CommonStatus.INACTIVE) return CommonStatus.INACTIVE;
    return undefined;
  }

  private getInternalTestAccount(userCode: string) {
    return INTERNAL_BI_TEST_ACCOUNTS.find((account) => account.userCode === userCode);
  }

  private async ensureUserRole(userId: string, roleId: string) {
    if (!this.userRoleRelRepository) return;
    const exists = await this.userRoleRelRepository.findOne({ where: { userId, roleId } });
    if (exists) return exists;
    return this.userRoleRelRepository.save(
      this.userRoleRelRepository.create({
        userId,
        roleId,
      }),
    );
  }
}
