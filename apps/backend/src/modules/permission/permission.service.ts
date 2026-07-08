import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, Repository } from 'typeorm';
import {
  DashboardAccessRuleEntity,
  CommonStatus,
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
import { PermissionResolverService } from './permission-resolver.service';

type RowPermissionRulePayload = {
  ruleName?: string;
  enabled?: boolean;
  scope?: {
    type?: string;
    datasetId?: string;
    analysisTableId?: string;
    dashboardId?: string;
    chartId?: string;
  };
  subject?: {
    type?: string;
    id?: string;
  };
  filter?: {
    fieldCode?: string;
    operator?: string;
    valueSource?: string;
    value?: unknown;
    values?: unknown[];
    ownerType?: string;
    attribute?: string;
    allowAll?: boolean;
  };
  priority?: number;
};

type RowPermissionPreviewPayload = {
  userId: string;
  datasetId?: string;
  analysisTableId?: string;
  dashboardId?: string;
  chartId?: string;
  tableAlias?: string;
  availableFields?: string[];
  fieldMap?: Record<string, string>;
};

type ResolveFieldPermissionPayload = {
  datasetId: string;
  userId: string;
};

type SaveRolePermissionRepositories = {
  permissionRepository: Repository<PermissionEntity>;
  rolePermissionRelRepository: Repository<RolePermissionRelEntity>;
  permissionChangeLogRepository: Repository<PermissionChangeLogEntity>;
};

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
    private readonly permissionResolverService?: PermissionResolverService,
    private readonly dataSource?: DataSource,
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

  async saveRolePermissions(
    roleId: string,
    payload: SaveRolePermissionsDto,
    operatorUserId: string = 'system',
  ) {
    const permissionCodes = [...new Set((payload.permissionCodes ?? []).filter(Boolean))];
    const permissions = permissionCodes.length
      ? await this.permissionRepository.find({
          where: { permissionCode: In(permissionCodes) },
        })
      : [];
    const permissionByCode = new Map(permissions.map((permission) => [permission.permissionCode, permission]));
    const missingCodes = permissionCodes.filter((code) => !permissionByCode.has(code));
    if (missingCodes.length) {
      throw new BadRequestException(`权限码不存在: ${missingCodes.join(', ')}`);
    }
    const orderedPermissions = permissionCodes.map((code) => permissionByCode.get(code)!);

    const savePermissions = (repositories: SaveRolePermissionRepositories) =>
      this.persistRolePermissions(
        roleId,
        permissionCodes,
        orderedPermissions,
        operatorUserId,
        repositories,
      );

    if (this.dataSource) {
      await this.dataSource.transaction(async (manager) =>
        savePermissions({
          permissionRepository: manager.getRepository(PermissionEntity),
          rolePermissionRelRepository: manager.getRepository(RolePermissionRelEntity),
          permissionChangeLogRepository: manager.getRepository(PermissionChangeLogEntity),
        }),
      );
    } else {
      await savePermissions(this.defaultSaveRolePermissionRepositories());
    }

    return { roleId, permissionCodes };
  }

  private async persistRolePermissions(
    roleId: string,
    permissionCodes: string[],
    permissions: PermissionEntity[],
    operatorUserId: string,
    repositories: SaveRolePermissionRepositories,
  ) {
    const beforeRelations = await repositories.rolePermissionRelRepository.find({ where: { roleId } });
    const beforePermissions = beforeRelations.length
      ? await repositories.permissionRepository.find({
          where: { id: In(beforeRelations.map((relation) => relation.permissionId)) },
        })
      : [];
    const beforePermissionById = new Map(
      beforePermissions.map((permission) => [permission.id, permission.permissionCode]),
    );
    const beforePermissionCodes = beforeRelations
      .map((relation) => beforePermissionById.get(relation.permissionId))
      .filter((code): code is string => Boolean(code));

    await repositories.rolePermissionRelRepository.delete({ roleId });

    if (permissions.length) {
      const entities = permissions.map((permission) =>
        repositories.rolePermissionRelRepository.create({
          roleId,
          permissionId: permission.id,
        }),
      );

      await repositories.rolePermissionRelRepository.save(entities);
    }

    await repositories.permissionChangeLogRepository.save(
      repositories.permissionChangeLogRepository.create({
        operatorUserId: this.normalizeOperatorUserId(operatorUserId),
        changeType: 'role_permission_update',
        targetType: 'role',
        targetId: roleId,
        beforeSnapshot: { permissionCodes: beforePermissionCodes },
        afterSnapshot: { permissionCodes },
      }),
    );
  }

  private defaultSaveRolePermissionRepositories(): SaveRolePermissionRepositories {
    return {
      permissionRepository: this.permissionRepository,
      rolePermissionRelRepository: this.rolePermissionRelRepository,
      permissionChangeLogRepository: this.permissionChangeLogRepository,
    };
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
    operatorUserId: string = 'system',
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
        operatorUserId: this.normalizeOperatorUserId(operatorUserId),
        changeType: 'dashboard_access_rule_create',
        targetType: 'dashboard',
        targetId: dashboardId,
        beforeSnapshot: {},
        afterSnapshot: { ruleId: saved.id, subjectType: payload.subjectType, subjectId: payload.subjectId },
      }),
    );

    return saved;
  }

  async deleteDashboardAccessRule(id: string, operatorUserId: string = 'system') {
    await this.dashboardAccessRuleRepository.delete({ id });

    await this.permissionChangeLogRepository.save(
      this.permissionChangeLogRepository.create({
        operatorUserId: this.normalizeOperatorUserId(operatorUserId),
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
    return this.getRowPermissionRules({ datasetId });
  }

  async createDataRule(datasetId: string, payload: CreateDataRuleDto, operatorUserId: string = 'system') {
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
        operatorUserId: this.normalizeOperatorUserId(operatorUserId),
        changeType: 'data_rule_create',
        targetType: 'dataset',
        targetId: datasetId,
        beforeSnapshot: {},
        afterSnapshot: { ruleId: saved.id, subjectType: payload.subjectType, subjectId: payload.subjectId },
      }),
    );

    return this.toRowPermissionRule(saved);
  }

  async getRowPermissionRules(query?: {
    datasetId?: string;
    analysisTableId?: string;
    dashboardId?: string;
    chartId?: string;
  }) {
    const where = query?.datasetId ? { datasetId: query.datasetId } : {};
    const rules = await this.dataRuleRepository.find({
      where,
      order: { createdAt: 'DESC' },
    });

    return rules
      .filter((rule) => this.isRowRuleVisibleForQuery(rule, query))
      .map((rule) => this.toRowPermissionRule(rule));
  }

  async createRowPermissionRule(payload: RowPermissionRulePayload, operatorUserId: string = 'system') {
    const normalized = this.normalizeRowPermissionPayload(payload);
    const entity = this.dataRuleRepository.create(normalized);
    const saved = await this.dataRuleRepository.save(entity);

    await this.permissionChangeLogRepository.save(
      this.permissionChangeLogRepository.create({
        operatorUserId: this.normalizeOperatorUserId(operatorUserId),
        changeType: 'row_permission_rule_create',
        targetType: 'row_permission_rule',
        targetId: saved.id,
        beforeSnapshot: {},
        afterSnapshot: this.toRowPermissionRule(saved),
      }),
    );

    return this.toRowPermissionRule(saved);
  }

  async updateRowPermissionRule(id: string, payload: RowPermissionRulePayload, operatorUserId: string = 'system') {
    const entity = await this.dataRuleRepository.findOne({ where: { id } });
    if (!entity) throw new NotFoundException('行权限规则不存在');

    const beforeSnapshot = this.toRowPermissionRule(entity);
    const normalized = this.normalizeRowPermissionPayload(payload);
    Object.assign(entity, normalized);
    const saved = await this.dataRuleRepository.save(entity);

    await this.permissionChangeLogRepository.save(
      this.permissionChangeLogRepository.create({
        operatorUserId: this.normalizeOperatorUserId(operatorUserId),
        changeType: 'row_permission_rule_update',
        targetType: 'row_permission_rule',
        targetId: saved.id,
        beforeSnapshot,
        afterSnapshot: this.toRowPermissionRule(saved),
      }),
    );

    return this.toRowPermissionRule(saved);
  }

  async deleteRowPermissionRule(id: string, operatorUserId: string = 'system') {
    await this.dataRuleRepository.delete({ id });

    await this.permissionChangeLogRepository.save(
      this.permissionChangeLogRepository.create({
        operatorUserId: this.normalizeOperatorUserId(operatorUserId),
        changeType: 'row_permission_rule_delete',
        targetType: 'row_permission_rule',
        targetId: id,
        beforeSnapshot: {},
        afterSnapshot: {},
      }),
    );

    return { success: true };
  }

  async previewRowPermission(payload: RowPermissionPreviewPayload) {
    if (!this.permissionResolverService) {
      throw new BadRequestException('权限解析服务未初始化');
    }
    if (!payload.userId) {
      throw new BadRequestException('权限预览必须选择用户');
    }

    return this.permissionResolverService.resolveRowPermission({
      userId: payload.userId,
      datasetId: payload.datasetId,
      analysisTableId: payload.analysisTableId,
      dashboardId: payload.dashboardId,
      chartId: payload.chartId,
      tableAlias: payload.tableAlias || 't0',
      availableFields: payload.availableFields || [],
      fieldMap: payload.fieldMap,
    });
  }

  async getFieldRules(datasetId?: string) {
    return this.fieldRuleRepository.find({
      where: datasetId ? { datasetId } : {},
      order: { createdAt: 'DESC' },
    });
  }

  async resolveFieldPermissions(payload: ResolveFieldPermissionPayload) {
    const user = await this.userRepository.findOne({ where: { id: payload.userId } });
    if (!user) {
      return { hiddenFields: [], maskRules: [], matchedRules: [] };
    }

    const [roleRelations, rules] = await Promise.all([
      this.userRoleRelRepository.find({ where: { userId: payload.userId } }),
      this.fieldRuleRepository.find({
        where: { datasetId: payload.datasetId, status: CommonStatus.ACTIVE },
        order: { createdAt: 'DESC' },
      }),
    ]);

    const subjectIds = new Set<string>([payload.userId, '*']);
    if (user.deptId) subjectIds.add(user.deptId);
    roleRelations.forEach((item) => subjectIds.add(item.roleId));

    const matchedRules = rules.filter((rule) => {
      if (rule.subjectType === 'all' || rule.subjectType === '*') return true;
      return subjectIds.has(rule.subjectId);
    });

    const hiddenFields = [
      ...new Set(
        matchedRules
          .filter((rule) => rule.accessType === 'hidden')
          .map((rule) => rule.fieldCode),
      ),
    ];
    const maskRules = matchedRules
      .filter((rule) => rule.accessType === 'mask')
      .map((rule) => ({
        fieldCode: rule.fieldCode,
        maskPattern: rule.maskPattern,
      }));

    return { hiddenFields, maskRules, matchedRules };
  }

  async createFieldRule(datasetId: string, payload: CreateFieldRuleDto, operatorUserId: string = 'system') {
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
        operatorUserId: this.normalizeOperatorUserId(operatorUserId),
        changeType: 'field_rule_create',
        targetType: 'dataset',
        targetId: datasetId,
        beforeSnapshot: {},
        afterSnapshot: { ruleId: saved.id, fieldCode: payload.fieldCode, accessType: payload.accessType },
      }),
    );

    return saved;
  }

  async deleteFieldRule(id: string, operatorUserId: string = 'system') {
    await this.fieldRuleRepository.delete({ id });

    await this.permissionChangeLogRepository.save(
      this.permissionChangeLogRepository.create({
        operatorUserId: this.normalizeOperatorUserId(operatorUserId),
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

    const rowPermission =
      this.permissionResolverService && query.datasetId
        ? await this.permissionResolverService.resolveRowPermission({
            userId: query.userId,
            datasetId: query.datasetId,
            dashboardId: query.dashboardId,
            tableAlias: 't0',
            availableFields: [...new Set(dataRules.map((rule) => rule.fieldCode).filter(Boolean))],
          })
        : null;

    return {
      userId: query.userId,
      exists: true,
      subjects: subjectIds,
      dashboardRules: matchedDashboardRules,
      dataRules: matchedDataRules,
      fieldRules: matchedFieldRules,
      rowPermission,
    };
  }

  private normalizeRowPermissionPayload(payload: RowPermissionRulePayload) {
    const scope = payload.scope || {};
    const subject = payload.subject || {};
    const filter = payload.filter || {};
    const datasetId = String(scope.datasetId || '').trim();
    const subjectType = String(subject.type || '').trim();
    const subjectId = String(subject.id || '').trim();
    const fieldCode = String(filter.fieldCode || '').trim();

    if (!datasetId) throw new BadRequestException('行权限规则必须选择数据集');
    if (!subjectType) throw new BadRequestException('行权限规则必须选择用户条件类型');
    if (!subjectId && subjectType !== 'all' && subjectType !== '*') {
      throw new BadRequestException('行权限规则必须选择用户条件值');
    }
    if (!filter.allowAll && !fieldCode) {
      throw new BadRequestException('行权限规则必须选择筛选字段');
    }

    const ruleValue: Record<string, unknown> = {
      name: payload.ruleName || '行权限规则',
      scope: {
        type: scope.type || 'dataset',
        datasetId,
        analysisTableId: scope.analysisTableId,
        dashboardId: scope.dashboardId,
        chartId: scope.chartId,
      },
      valueSource: filter.valueSource || 'fixed',
      value: filter.value,
      values: filter.values,
      ownerType: filter.ownerType,
      attribute: filter.attribute,
      allowAll: filter.allowAll,
    };

    Object.keys(ruleValue).forEach((key) => {
      if (ruleValue[key] === undefined) delete ruleValue[key];
    });

    return {
      datasetId,
      subjectType,
      subjectId: subjectId || '*',
      fieldCode: fieldCode || '__allow_all__',
      operator: filter.operator || 'eq',
      ruleValue,
      priority: payload.priority ?? 0,
      status: payload.enabled === false ? CommonStatus.INACTIVE : CommonStatus.ACTIVE,
    };
  }

  private toRowPermissionRule(rule: DataRuleEntity) {
    const ruleValue = this.asRecord(rule.ruleValue);
    const scope = this.asRecord(ruleValue.scope) || { type: 'dataset', datasetId: rule.datasetId };
    const valueSource = String(ruleValue.valueSource || 'fixed');
    const filter: Record<string, unknown> = {
      fieldCode: rule.fieldCode,
      operator: rule.operator,
      valueSource,
    };

    if (ruleValue.value !== undefined) filter.value = ruleValue.value;
    if (ruleValue.values !== undefined) filter.values = ruleValue.values;
    if (ruleValue.ownerType !== undefined) filter.ownerType = ruleValue.ownerType;
    if (ruleValue.attribute !== undefined) filter.attribute = ruleValue.attribute;
    if (ruleValue.allowAll !== undefined) filter.allowAll = ruleValue.allowAll;

    return {
      id: rule.id,
      ruleName: String(ruleValue.name || ruleValue.ruleName || rule.id),
      enabled: rule.status === CommonStatus.ACTIVE,
      scope,
      subject: {
        type: rule.subjectType,
        id: rule.subjectId,
      },
      filter,
      priority: rule.priority,
      rawRule: rule,
    };
  }

  private isRowRuleVisibleForQuery(rule: DataRuleEntity, query?: {
    datasetId?: string;
    analysisTableId?: string;
    dashboardId?: string;
    chartId?: string;
  }) {
    if (!query) return true;
    const ruleValue = this.asRecord(rule.ruleValue);
    const scope = this.asRecord(ruleValue.scope);
    if (!scope) return true;
    if (query.analysisTableId && scope.analysisTableId && String(scope.analysisTableId) !== query.analysisTableId) {
      return false;
    }
    if (query.dashboardId && scope.dashboardId && String(scope.dashboardId) !== query.dashboardId) {
      return false;
    }
    if (query.chartId && scope.chartId && String(scope.chartId) !== query.chartId) {
      return false;
    }
    return true;
  }

  private asRecord(value: unknown): Record<string, any> {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
    return value as Record<string, any>;
  }

  private normalizeOperatorUserId(operatorUserId?: string) {
    return String(operatorUserId || '').trim() || 'system';
  }
}
