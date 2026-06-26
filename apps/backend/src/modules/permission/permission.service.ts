import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import {
  DashboardAccessRuleEntity,
  DataRuleEntity,
  FieldRuleEntity,
  PermissionChangeLogEntity,
  PermissionEntity,
  RolePermissionRelEntity,
  UserEntity,
  UserOwnerRelEntity,
  UserRoleRelEntity,
} from '../../database';
import { CreateDashboardAccessRuleDto } from './dto/create-dashboard-access-rule.dto';
import { CreateDataRuleDto } from './dto/create-data-rule.dto';
import { CreateFieldRuleDto } from './dto/create-field-rule.dto';
import { QueryPermissionPreviewDto } from './dto/query-permission-preview.dto';
import { SaveRolePermissionsDto } from './dto/save-role-permissions.dto';

@Injectable()
export class PermissionService {
  constructor(
    @InjectRepository(PermissionEntity)
    private readonly permissionRepository: Repository<PermissionEntity>,
    @InjectRepository(RolePermissionRelEntity)
    private readonly rolePermissionRelRepository: Repository<RolePermissionRelEntity>,
    @InjectRepository(DashboardAccessRuleEntity)
    private readonly dashboardAccessRuleRepository: Repository<DashboardAccessRuleEntity>,
    @InjectRepository(DataRuleEntity)
    private readonly dataRuleRepository: Repository<DataRuleEntity>,
    @InjectRepository(FieldRuleEntity)
    private readonly fieldRuleRepository: Repository<FieldRuleEntity>,
    @InjectRepository(UserEntity)
    private readonly userRepository: Repository<UserEntity>,
    @InjectRepository(UserRoleRelEntity)
    private readonly userRoleRelRepository: Repository<UserRoleRelEntity>,
    @InjectRepository(UserOwnerRelEntity)
    private readonly userOwnerRelRepository: Repository<UserOwnerRelEntity>,
    @InjectRepository(PermissionChangeLogEntity)
    private readonly permissionChangeLogRepository: Repository<PermissionChangeLogEntity>,
  ) {}

  async getPermissionTree() {
    const permissions = await this.permissionRepository.find({
      order: { moduleCode: 'ASC', createdAt: 'ASC' },
    });

    return permissions;
  }

  async getRolePermissions(roleId: string) {
    const relations = await this.rolePermissionRelRepository.find({ where: { roleId } });
    if (relations.length === 0) {
      return [];
    }

    const permissions = await this.permissionRepository.find({
      where: { id: In(relations.map((item) => item.permissionId)) },
    });

    return permissions.map((item) => item.permissionCode);
  }

  async saveRolePermissions(roleId: string, payload: SaveRolePermissionsDto) {
    const permissions = payload.permissionCodes.length
      ? await this.permissionRepository.find({
          where: { permissionCode: In(payload.permissionCodes) },
        })
      : [];

    await this.rolePermissionRelRepository.delete({ roleId });

    if (permissions.length === 0) {
      return { roleId, permissionCodes: [] };
    }

    const entities = permissions.map((permission) =>
      this.rolePermissionRelRepository.create({
        roleId,
        permissionId: permission.id,
      }),
    );

    await this.rolePermissionRelRepository.save(entities);

    await this.permissionChangeLogRepository.save(
      this.permissionChangeLogRepository.create({
        operatorUserId: '0',
        changeType: 'role_permission_update',
        targetType: 'role',
        targetId: roleId,
        beforeSnapshot: {},
        afterSnapshot: { permissionCodes: payload.permissionCodes },
      }),
    );

    return { roleId, permissionCodes: permissions.map((item) => item.permissionCode) };
  }

  async getDashboardAccessRules(dashboardId?: string) {
    return this.dashboardAccessRuleRepository.find({
      where: dashboardId ? { dashboardId } : {},
      order: { createdAt: 'DESC' },
    });
  }

  async createDashboardAccessRule(
    dashboardId: string,
    payload: CreateDashboardAccessRuleDto,
  ) {
    const entity = this.dashboardAccessRuleRepository.create({
      dashboardId,
      subjectType: payload.subjectType,
      subjectId: payload.subjectId,
      subjectName: payload.subjectName ?? null,
    });

    const saved = await this.dashboardAccessRuleRepository.save(entity);

    await this.permissionChangeLogRepository.save(
      this.permissionChangeLogRepository.create({
        operatorUserId: '0',
        changeType: 'dashboard_access_rule_create',
        targetType: 'dashboard',
        targetId: dashboardId,
        beforeSnapshot: {},
        afterSnapshot: { ruleId: saved.id, subjectType: payload.subjectType, subjectId: payload.subjectId },
      }),
    );

    return saved;
  }

  async deleteDashboardAccessRule(id: string) {
    await this.dashboardAccessRuleRepository.delete({ id });

    await this.permissionChangeLogRepository.save(
      this.permissionChangeLogRepository.create({
        operatorUserId: '0',
        changeType: 'dashboard_access_rule_delete',
        targetType: 'dashboard_access_rule',
        targetId: id,
        beforeSnapshot: {},
        afterSnapshot: {},
      }),
    );

    return { success: true };
  }

  async getDataRules(datasetId?: string) {
    return this.dataRuleRepository.find({
      where: datasetId ? { datasetId } : {},
      order: { createdAt: 'DESC' },
    });
  }

  async createDataRule(datasetId: string, payload: CreateDataRuleDto) {
    const entity = this.dataRuleRepository.create({
      datasetId,
      subjectType: payload.subjectType,
      subjectId: payload.subjectId,
      fieldCode: payload.fieldCode,
      operator: payload.operator,
      ruleValue: payload.ruleValue,
      priority: payload.priority ?? 0,
    });

    const saved = await this.dataRuleRepository.save(entity);

    await this.permissionChangeLogRepository.save(
      this.permissionChangeLogRepository.create({
        operatorUserId: '0',
        changeType: 'data_rule_create',
        targetType: 'dataset',
        targetId: datasetId,
        beforeSnapshot: {},
        afterSnapshot: { ruleId: saved.id, subjectType: payload.subjectType, subjectId: payload.subjectId },
      }),
    );

    return saved;
  }

  async getFieldRules(datasetId?: string) {
    return this.fieldRuleRepository.find({
      where: datasetId ? { datasetId } : {},
      order: { createdAt: 'DESC' },
    });
  }

  async createFieldRule(datasetId: string, payload: CreateFieldRuleDto) {
    const entity = this.fieldRuleRepository.create({
      datasetId,
      fieldCode: payload.fieldCode,
      subjectType: payload.subjectType,
      subjectId: payload.subjectId,
      accessType: payload.accessType,
      maskPattern: payload.maskPattern ?? null,
    });

    const saved = await this.fieldRuleRepository.save(entity);

    await this.permissionChangeLogRepository.save(
      this.permissionChangeLogRepository.create({
        operatorUserId: '0',
        changeType: 'field_rule_create',
        targetType: 'dataset',
        targetId: datasetId,
        beforeSnapshot: {},
        afterSnapshot: { ruleId: saved.id, fieldCode: payload.fieldCode, accessType: payload.accessType },
      }),
    );

    return saved;
  }

  async deleteFieldRule(id: string) {
    await this.fieldRuleRepository.delete({ id });

    await this.permissionChangeLogRepository.save(
      this.permissionChangeLogRepository.create({
        operatorUserId: '0',
        changeType: 'field_rule_delete',
        targetType: 'field_rule',
        targetId: id,
        beforeSnapshot: {},
        afterSnapshot: {},
      }),
    );

    return { success: true };
  }

  async previewPermissions(query: QueryPermissionPreviewDto) {
    const user = await this.userRepository.findOne({ where: { id: query.userId } });
    if (!user) {
      return {
        userId: query.userId,
        exists: false,
        dashboardRules: [],
        dataRules: [],
        fieldRules: [],
      };
    }

    const roleRelations = await this.userRoleRelRepository.find({ where: { userId: query.userId } });
    const ownerRelations = await this.userOwnerRelRepository.find({ where: { userId: query.userId } });

    const subjectIds = {
      user: [query.userId],
      dept: user.deptId ? [user.deptId] : [],
      role: roleRelations.map((item) => item.roleId),
      owner_rel: ownerRelations.map((item) => item.ownerObjectCode),
    };

    const dashboardRules = query.dashboardId
      ? await this.dashboardAccessRuleRepository.find({
          where: { dashboardId: query.dashboardId },
          order: { createdAt: 'DESC' },
        })
      : await this.dashboardAccessRuleRepository.find({
          order: { createdAt: 'DESC' },
        });

    const matchedDashboardRules = dashboardRules.filter((rule) => {
      const values = subjectIds[rule.subjectType as keyof typeof subjectIds] ?? [];
      return values.includes(rule.subjectId);
    });

    const dataRules = await this.dataRuleRepository.find({
      where: query.datasetId ? { datasetId: query.datasetId } : {},
      order: { createdAt: 'DESC' },
    });

    const matchedDataRules = dataRules.filter((rule) => {
      const values = subjectIds[rule.subjectType as keyof typeof subjectIds] ?? [];
      return values.includes(rule.subjectId);
    });

    const fieldRules = await this.fieldRuleRepository.find({
      where: query.datasetId ? { datasetId: query.datasetId } : {},
      order: { createdAt: 'DESC' },
    });

    const matchedFieldRules = fieldRules.filter((rule) => {
      const values = subjectIds[rule.subjectType as keyof typeof subjectIds] ?? [];
      return values.includes(rule.subjectId);
    });

    return {
      userId: query.userId,
      exists: true,
      subjects: subjectIds,
      dashboardRules: matchedDashboardRules,
      dataRules: matchedDataRules,
      fieldRules: matchedFieldRules,
    };
  }
}