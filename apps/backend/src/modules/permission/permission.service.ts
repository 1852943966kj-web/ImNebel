import { BadRequestException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, In, Repository } from 'typeorm';
import {
  DashboardAccessRuleEntity,
  CommonStatus,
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
import { CreateDashboardAccessRuleDto } from './dto/create-dashboard-access-rule.dto';
import { CreateDataRuleDto } from './dto/create-data-rule.dto';
import { CreateFieldRuleDto } from './dto/create-field-rule.dto';
import { QueryPermissionPreviewDto } from './dto/query-permission-preview.dto';
import { SaveRolePermissionsDto } from './dto/save-role-permissions.dto';
import {
  PermissionResolverService,
  type PermissionPreviewState,
  type ResolveRowPermissionResult,
} from './permission-resolver.service';
import { DashboardRevisionService } from '../dashboard-revision/dashboard-revision.service';
import type { RevisionCommitScope } from '../dashboard-revision/dashboard-revision.types';
import { AuditWriterService } from '../audit/audit-writer.service';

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

export type SubjectRef = {
  type: string;
  id: string;
  displayName: string;
  secondaryLabel: string;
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
    private readonly dashboardRevisionService?: DashboardRevisionService,
    @Optional()
    @InjectRepository(RoleEntity)
    private readonly roleRepository?: Repository<RoleEntity>,
    @Optional()
    @InjectRepository(DepartmentEntity)
    private readonly departmentRepository?: Repository<DepartmentEntity>,
    @Optional()
    private readonly auditWriterService?: AuditWriterService,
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
      await this.dataSource.transaction(async (manager) => {
        await savePermissions({
          permissionRepository: manager.getRepository(PermissionEntity),
          rolePermissionRelRepository: manager.getRepository(RolePermissionRelEntity),
          permissionChangeLogRepository: manager.getRepository(PermissionChangeLogEntity),
        });
        await this.commitDashboardPermissionRevision({}, manager);
      });
    } else {
      await savePermissions(this.defaultSaveRolePermissionRepositories());
      await this.commitDashboardPermissionRevision({});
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

    await this.writePermissionChangeAudit(
      repositories.permissionChangeLogRepository,
      {
        operatorUserId,
        changeType: 'role_permission_update',
        actionName: '更新角色权限',
        targetType: 'role',
        targetId: roleId,
        targetName: roleId,
        beforeSnapshot: { permissionCodes: beforePermissionCodes },
        afterSnapshot: { permissionCodes },
      },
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
    const rules = await this.dashboardAccessRuleRepository.find({
      where: dashboardId ? { dashboardId } : {},
      order: { createdAt: 'DESC' },
    });

    return Promise.all(rules.map(async (rule) => {
      const subject = await this.resolveSubjectRef(rule.subjectType, rule.subjectId, {
        fallbackName: rule.subjectName,
      });
      return { ...rule, subjectName: subject.displayName, subject };
    }));
  }

  async createDashboardAccessRule(
    dashboardId: string,
    payload: CreateDashboardAccessRuleDto,
    operatorUserId: string = 'system',
  ) {
    const subject = await this.resolveSubjectRef(payload.subjectType, payload.subjectId, {
      required: true,
    });
    const entity = this.dashboardAccessRuleRepository.create({
      dashboardId,
      subjectType: subject.type,
      subjectId: subject.id,
      subjectName: subject.displayName,
    });

    const saved = await this.dashboardAccessRuleRepository.save(entity);

    await this.writePermissionChangeAudit(this.permissionChangeLogRepository, {
      operatorUserId,
      changeType: 'dashboard_access_rule_create',
      actionName: '新增看板访问规则',
      targetType: 'dashboard',
      targetId: dashboardId,
      targetName: subject.displayName,
      beforeSnapshot: {},
      afterSnapshot: { ruleId: saved.id, subject },
    });
    await this.commitDashboardPermissionRevision({ dashboardIds: [dashboardId] });

    return { ...saved, subjectName: subject.displayName, subject };
  }

  async deleteDashboardAccessRule(id: string, operatorUserId: string = 'system') {
    const existing = await this.dashboardAccessRuleRepository.findOne({ where: { id } });
    const subject = existing
      ? await this.resolveSubjectRef(existing.subjectType, existing.subjectId, {
          fallbackName: existing.subjectName,
        })
      : null;
    await this.dashboardAccessRuleRepository.delete({ id });

    await this.writePermissionChangeAudit(this.permissionChangeLogRepository, {
      operatorUserId,
      changeType: 'dashboard_access_rule_delete',
      actionName: '删除看板访问规则',
      targetType: 'dashboard_access_rule',
      targetId: id,
      targetName: subject?.displayName ?? id,
      beforeSnapshot: existing ? { ...existing, subject } : {},
      afterSnapshot: {},
    });
    await this.commitDashboardPermissionRevision(existing?.dashboardId
      ? { dashboardIds: [existing.dashboardId] }
      : {});

    return { success: true };
  }

  async getDataRules(datasetId?: string) {
    return this.getRowPermissionRules({ datasetId });
  }

  async createDataRule(datasetId: string, payload: CreateDataRuleDto, operatorUserId: string = 'system') {
    const subject = await this.resolveSubjectRef(payload.subjectType, payload.subjectId, {
      required: true,
    });
    const entity = this.dataRuleRepository.create({
      datasetId,
      subjectType: subject.type,
      subjectId: subject.id,
      subjectName: subject.displayName,
      subjectSecondaryLabel: subject.secondaryLabel,
      fieldCode: payload.fieldCode,
      operator: payload.operator,
      ruleValue: payload.ruleValue,
      priority: payload.priority ?? 0,
    });

    const saved = await this.dataRuleRepository.save(entity);

    await this.writePermissionChangeAudit(this.permissionChangeLogRepository, {
      operatorUserId,
      changeType: 'data_rule_create',
      actionName: '新增行级数据权限',
      targetType: 'dataset',
      targetId: datasetId,
      targetName: datasetId,
      beforeSnapshot: {},
      afterSnapshot: { ruleId: saved.id, subject },
    });
    await this.commitDashboardPermissionRevision({ datasetIds: [datasetId] });

    return this.toRowPermissionRule(saved, subject);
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

    return Promise.all(
      rules
        .filter((rule) => this.isRowRuleVisibleForQuery(rule, query))
        .map(async (rule) => this.toRowPermissionRule(
          rule,
          await this.resolveSubjectRef(rule.subjectType, rule.subjectId, {
            fallbackName: rule.subjectName,
            fallbackSecondaryLabel: rule.subjectSecondaryLabel,
          }),
        )),
    );
  }

  async createRowPermissionRule(payload: RowPermissionRulePayload, operatorUserId: string = 'system') {
    const subject = await this.resolveSubjectRef(payload.subject?.type, payload.subject?.id, {
      required: true,
    });
    const normalized = this.normalizeRowPermissionPayload(payload, subject);
    const entity = this.dataRuleRepository.create(normalized);
    const saved = await this.dataRuleRepository.save(entity);

    await this.writePermissionChangeAudit(this.permissionChangeLogRepository, {
      operatorUserId,
      changeType: 'row_permission_rule_create',
      actionName: '新增行权限规则',
      targetType: 'row_permission_rule',
      targetId: saved.id,
      targetName: this.toRowPermissionRule(saved).ruleName,
      beforeSnapshot: {},
      afterSnapshot: this.toRowPermissionRule(saved),
    });
    await this.commitDashboardPermissionRevision(this.rowRuleRevisionScope(saved));

    return this.toRowPermissionRule(saved, subject);
  }

  async updateRowPermissionRule(id: string, payload: RowPermissionRulePayload, operatorUserId: string = 'system') {
    const entity = await this.dataRuleRepository.findOne({ where: { id } });
    if (!entity) throw new NotFoundException('行权限规则不存在');

    const beforeSnapshot = this.toRowPermissionRule(entity);
    const subject = await this.resolveSubjectRef(payload.subject?.type, payload.subject?.id, {
      required: true,
    });
    const normalized = this.normalizeRowPermissionPayload(payload, subject);
    Object.assign(entity, normalized);
    const saved = await this.dataRuleRepository.save(entity);

    await this.writePermissionChangeAudit(this.permissionChangeLogRepository, {
      operatorUserId,
      changeType: 'row_permission_rule_update',
      actionName: '更新行权限规则',
      targetType: 'row_permission_rule',
      targetId: saved.id,
      targetName: this.toRowPermissionRule(saved).ruleName,
      beforeSnapshot,
      afterSnapshot: this.toRowPermissionRule(saved),
    });
    await this.commitDashboardPermissionRevision(this.rowRuleRevisionScope(saved));

    return this.toRowPermissionRule(saved, subject);
  }

  async deleteRowPermissionRule(id: string, operatorUserId: string = 'system') {
    const existing = await this.dataRuleRepository.findOne({ where: { id } });
    const subject = existing
      ? await this.resolveSubjectRef(existing.subjectType, existing.subjectId, {
          fallbackName: existing.subjectName,
          fallbackSecondaryLabel: existing.subjectSecondaryLabel,
        })
      : null;
    await this.dataRuleRepository.delete({ id });

    await this.writePermissionChangeAudit(this.permissionChangeLogRepository, {
      operatorUserId,
      changeType: 'row_permission_rule_delete',
      actionName: '删除行权限规则',
      targetType: 'row_permission_rule',
      targetId: id,
      targetName: existing ? this.toRowPermissionRule(existing, subject ?? undefined).ruleName : id,
      beforeSnapshot: existing ? this.toRowPermissionRule(existing, subject ?? undefined) : {},
      afterSnapshot: {},
    });
    await this.commitDashboardPermissionRevision(existing ? this.rowRuleRevisionScope(existing) : {});

    return { success: true };
  }

  async previewRowPermission(payload: RowPermissionPreviewPayload) {
    if (!this.permissionResolverService) {
      throw new BadRequestException('权限解析服务未初始化');
    }
    if (!payload.userId) {
      throw new BadRequestException('权限预览必须选择用户');
    }

    try {
      const result = await this.permissionResolverService.resolveRowPermission({
        userId: payload.userId,
        datasetId: payload.datasetId,
        analysisTableId: payload.analysisTableId,
        dashboardId: payload.dashboardId,
        chartId: payload.chartId,
        tableAlias: payload.tableAlias || 't0',
        availableFields: payload.availableFields || [],
        fieldMap: payload.fieldMap,
      });
      return this.toPermissionPreviewState(result);
    } catch {
      return {
        kind: 'error',
        message: '权限预览失败，请稍后重试',
        whereSql: '1 = 0',
        params: [],
        matchedRules: [],
        denied: true,
      } satisfies PermissionPreviewState;
    }
  }

  async getFieldRules(datasetId?: string) {
    const rules = await this.fieldRuleRepository.find({
      where: datasetId ? { datasetId } : {},
      order: { createdAt: 'DESC' },
    });
    return Promise.all(rules.map(async (rule) => ({
      ...rule,
      subject: await this.resolveSubjectRef(rule.subjectType, rule.subjectId, {
        fallbackName: rule.subjectName,
        fallbackSecondaryLabel: rule.subjectSecondaryLabel,
      }),
    })));
  }

  async resolveFieldPermissions(payload: ResolveFieldPermissionPayload) {
    const user = await this.userRepository.findOne({ where: { id: payload.userId } });
    if (!user || user.status !== CommonStatus.ACTIVE) {
      return { hiddenFields: [], maskRules: [], matchedRules: [] };
    }

    const [roleRelations, rules, department] = await Promise.all([
      this.userRoleRelRepository.find({ where: { userId: payload.userId } }),
      this.fieldRuleRepository.find({
        where: { datasetId: payload.datasetId, status: CommonStatus.ACTIVE },
        order: { createdAt: 'DESC' },
      }),
      user.deptId && this.departmentRepository
        ? this.departmentRepository.findOne({ where: { id: user.deptId } })
        : Promise.resolve(null),
    ]);

    const activeRoleIds = await this.resolveActiveRoleIds(roleRelations);
    const activeDepartmentId = department?.status === CommonStatus.ACTIVE ? department.id : null;
    const activeRoleIdSet = new Set(activeRoleIds);
    const matchedRules = rules.filter((rule) => this.doesFieldRuleSubjectMatch(rule, {
      userId: payload.userId,
      departmentId: activeDepartmentId,
      roleIds: activeRoleIdSet,
    }));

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
    const subject = await this.resolveSubjectRef(payload.subjectType, payload.subjectId, {
      required: true,
    });
    const entity = this.fieldRuleRepository.create({
      datasetId,
      fieldCode: payload.fieldCode,
      subjectType: subject.type,
      subjectId: subject.id,
      subjectName: subject.displayName,
      subjectSecondaryLabel: subject.secondaryLabel,
      accessType: payload.accessType,
      maskPattern: payload.maskPattern ?? null,
    });

    const saved = await this.fieldRuleRepository.save(entity);

    await this.writePermissionChangeAudit(this.permissionChangeLogRepository, {
      operatorUserId,
      changeType: 'field_rule_create',
      actionName: '新增字段权限',
      targetType: 'dataset',
      targetId: datasetId,
      targetName: datasetId,
      beforeSnapshot: {},
      afterSnapshot: {
        ruleId: saved.id,
        fieldCode: payload.fieldCode,
        accessType: payload.accessType,
        subject,
      },
    });
    await this.commitDashboardPermissionRevision({ datasetIds: [datasetId] });

    return { ...saved, subject };
  }

  async deleteFieldRule(id: string, operatorUserId: string = 'system') {
    const existing = await this.fieldRuleRepository.findOne({ where: { id } });
    const subject = existing
      ? await this.resolveSubjectRef(existing.subjectType, existing.subjectId, {
          fallbackName: existing.subjectName,
          fallbackSecondaryLabel: existing.subjectSecondaryLabel,
        })
      : null;
    await this.fieldRuleRepository.delete({ id });

    await this.writePermissionChangeAudit(this.permissionChangeLogRepository, {
      operatorUserId,
      changeType: 'field_rule_delete',
      actionName: '删除字段权限',
      targetType: 'field_rule',
      targetId: id,
      targetName: existing?.fieldCode ?? id,
      beforeSnapshot: existing ? { ...existing, subject } : {},
      afterSnapshot: {},
    });
    await this.commitDashboardPermissionRevision(existing?.datasetId ? { datasetIds: [existing.datasetId] } : {});

    return { success: true };
  }

  private async commitDashboardPermissionRevision(scope: RevisionCommitScope, manager?: EntityManager) {
    if (!this.dashboardRevisionService) return;
    if (manager) await this.dashboardRevisionService.commitPermissionRevision(scope, manager);
    else await this.dashboardRevisionService.commitPermissionRevision(scope);
  }

  private rowRuleRevisionScope(rule: any): RevisionCommitScope {
    const scope = rule?.ruleValue?.scope && typeof rule.ruleValue.scope === 'object' ? rule.ruleValue.scope : {};
    const datasetId = String(rule?.datasetId || scope.datasetId || '').trim();
    const dashboardId = String(scope.dashboardId || '').trim();
    return {
      ...(datasetId ? { datasetIds: [datasetId] } : {}),
      ...(dashboardId ? { dashboardIds: [dashboardId] } : {}),
    };
  }

  async previewPermissions(query: QueryPermissionPreviewDto) {
    const user = await this.userRepository.findOne({ where: { id: query.userId } });
    if (!user || user.status !== CommonStatus.ACTIVE) {
      return {
        userId: query.userId,
        exists: false,
        dashboardRules: [],
        dataRules: [],
        fieldRules: [],
      };
    }

    const [roleRelations, ownerRelations, department] = await Promise.all([
      this.userRoleRelRepository.find({ where: { userId: query.userId } }),
      this.userOwnerRelRepository.find({ where: { userId: query.userId } }),
      user.deptId && this.departmentRepository
        ? this.departmentRepository.findOne({ where: { id: user.deptId } })
        : Promise.resolve(null),
    ]);
    const activeRoleIds = await this.resolveActiveRoleIds(roleRelations);
    const activeDepartmentId = department?.status === CommonStatus.ACTIVE ? department.id : null;

    const subjectIds = {
      user: [query.userId],
      dept: activeDepartmentId ? [activeDepartmentId] : [],
      role: activeRoleIds,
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
      if (rule.status !== CommonStatus.ACTIVE) return false;
      const values = subjectIds[rule.subjectType as keyof typeof subjectIds] ?? [];
      return values.includes(rule.subjectId);
    });

    const dataRules = await this.dataRuleRepository.find({
      where: query.datasetId ? { datasetId: query.datasetId } : {},
      order: { createdAt: 'DESC' },
    });

    const matchedDataRules = dataRules.filter((rule) => {
      if (rule.status !== CommonStatus.ACTIVE) return false;
      const values = subjectIds[rule.subjectType as keyof typeof subjectIds] ?? [];
      return values.includes(rule.subjectId);
    });

    const fieldRules = await this.fieldRuleRepository.find({
      where: query.datasetId ? { datasetId: query.datasetId } : {},
      order: { createdAt: 'DESC' },
    });

    const matchedFieldRules = fieldRules.filter((rule) => {
      if (rule.status !== CommonStatus.ACTIVE) return false;
      return this.doesFieldRuleSubjectMatch(rule, {
        userId: query.userId,
        departmentId: activeDepartmentId,
        roleIds: new Set(activeRoleIds),
      });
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

  private async resolveActiveRoleIds(roleRelations: UserRoleRelEntity[]) {
    const relatedRoleIds = [...new Set(roleRelations.map((item) => item.roleId).filter(Boolean))];
    if (!relatedRoleIds.length || !this.roleRepository) return [];
    const roles = await this.roleRepository.find({
      where: { id: In(relatedRoleIds), status: CommonStatus.ACTIVE },
    } as any);
    return roles.map((role) => role.id);
  }

  private doesFieldRuleSubjectMatch(
    rule: FieldRuleEntity,
    context: { userId: string; departmentId: string | null; roleIds: Set<string> },
  ) {
    const subjectType = String(rule.subjectType || '').trim().toLowerCase();
    const subjectId = String(rule.subjectId || '').trim();
    if (subjectType === 'all' || subjectType === '*') return true;
    if (subjectType === 'user') return subjectId === context.userId;
    if (subjectType === 'dept' || subjectType === 'department') {
      return Boolean(context.departmentId) && subjectId === context.departmentId;
    }
    if (subjectType === 'role') return context.roleIds.has(subjectId);
    return false;
  }

  private toPermissionPreviewState(result: ResolveRowPermissionResult | Record<string, any>): PermissionPreviewState {
    if (result.kind) return result as PermissionPreviewState;
    if (result.denied) {
      return {
        ...result,
        kind: 'denied',
        message: '当前用户未命中可用规则，访问已拒绝',
      } as PermissionPreviewState;
    }
    if (result.matchedRules?.length) {
      return {
        ...result,
        kind: 'restricted',
        message: `当前用户命中 ${result.matchedRules.length} 条行权限规则`,
      } as PermissionPreviewState;
    }
    return {
      ...result,
      kind: 'unrestricted',
      message: '当前用户无行级限制',
    } as PermissionPreviewState;
  }

  private async resolveSubjectRef(
    rawType: unknown,
    rawId: unknown,
    options: {
      required?: boolean;
      fallbackName?: string | null;
      fallbackSecondaryLabel?: string | null;
    } = {},
  ): Promise<SubjectRef> {
    const sourceType = String(rawType || '').trim().toLowerCase();
    const type = sourceType === 'department' ? 'dept' : sourceType;
    const id = String(rawId || '').trim();
    if (!type || (!id && type !== 'all' && type !== '*')) {
      throw new BadRequestException('权限规则必须选择适用对象');
    }

    if (type === 'all' || type === '*') {
      return { type: 'all', id: '*', displayName: '所有用户', secondaryLabel: '全部' };
    }

    if (type === 'adminlevel') {
      const labels: Record<string, string> = {
        super_admin: '超级管理员',
        admin: '管理员',
        builder: '构建者',
        user: '普通用户',
      };
      const displayName = labels[id];
      if (!displayName) throw new BadRequestException('管理级别不存在');
      return { type: 'adminLevel', id, displayName, secondaryLabel: '管理级别' };
    }

    if (type.startsWith('owner:')) {
      return {
        type,
        id,
        displayName: options.fallbackName || `业务归属 ${id}`,
        secondaryLabel: options.fallbackSecondaryLabel || '业务归属',
      };
    }

    let current: SubjectRef | null = null;
    if (type === 'role' && this.roleRepository) {
      const role = await this.roleRepository.findOne({ where: { id } });
      if (role) {
        current = {
          type,
          id,
          displayName: role.roleName,
          secondaryLabel: role.roleCode || '角色',
        };
      }
    } else if (type === 'dept' && this.departmentRepository) {
      const department = await this.departmentRepository.findOne({ where: { id } });
      if (department) {
        current = {
          type,
          id,
          displayName: department.deptName,
          secondaryLabel: department.deptCode || '部门',
        };
      }
    } else if (type === 'user') {
      const user = await this.userRepository.findOne({ where: { id } });
      if (user) {
        current = {
          type,
          id,
          displayName: user.username,
          secondaryLabel: user.userCode || '用户',
        };
      }
    } else {
      throw new BadRequestException('权限对象类型不受支持');
    }

    if (current) return current;
    if (options.required) throw new BadRequestException('权限对象不存在');
    return {
      type,
      id,
      displayName: options.fallbackName || '对象已删除',
      secondaryLabel: options.fallbackSecondaryLabel || this.subjectTypeLabel(type),
    };
  }

  private subjectTypeLabel(type: string) {
    const labels: Record<string, string> = {
      all: '全部',
      user: '用户',
      dept: '部门',
      department: '部门',
      role: '角色',
      adminLevel: '管理级别',
      adminlevel: '管理级别',
    };
    return labels[type] || '权限对象';
  }

  private normalizeRowPermissionPayload(payload: RowPermissionRulePayload, subjectRef?: SubjectRef) {
    const scope = payload.scope || {};
    const subject = payload.subject || {};
    const filter = payload.filter || {};
    const datasetId = String(scope.datasetId || '').trim();
    const subjectType = subjectRef?.type ?? String(subject.type || '').trim();
    const subjectId = subjectRef?.id ?? String(subject.id || '').trim();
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
      subjectName: subjectRef?.displayName ?? null,
      subjectSecondaryLabel: subjectRef?.secondaryLabel ?? null,
      fieldCode: fieldCode || '__allow_all__',
      operator: filter.operator || 'eq',
      ruleValue,
      priority: payload.priority ?? 0,
      status: payload.enabled === false ? CommonStatus.INACTIVE : CommonStatus.ACTIVE,
    };
  }

  private toRowPermissionRule(rule: DataRuleEntity, subjectRef?: SubjectRef) {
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
        displayName: subjectRef?.displayName ?? rule.subjectName ?? '对象已删除',
        secondaryLabel: subjectRef?.secondaryLabel ?? rule.subjectSecondaryLabel ?? this.subjectTypeLabel(rule.subjectType),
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

  private async writePermissionChangeAudit(
    repository: Repository<PermissionChangeLogEntity>,
    payload: {
      operatorUserId?: string;
      changeType: string;
      actionName: string;
      targetType: string;
      targetId: string;
      targetName?: string | null;
      beforeSnapshot: Record<string, unknown>;
      afterSnapshot: Record<string, unknown>;
    },
  ) {
    const operatorUserId = this.normalizeOperatorUserId(payload.operatorUserId);
    if (this.auditWriterService) {
      await this.auditWriterService.writePermissionChange({
        operator: { id: operatorUserId, name: operatorUserId },
        action: { code: payload.changeType, name: payload.actionName },
        target: { type: payload.targetType, id: payload.targetId, name: payload.targetName ?? payload.targetId },
        before: payload.beforeSnapshot,
        after: payload.afterSnapshot,
        result: 'success',
      });
      return;
    }
    await repository.save(
      repository.create({
        operatorUserId,
        operatorUserName: operatorUserId,
        changeType: payload.changeType,
        actionName: payload.actionName,
        targetType: payload.targetType,
        targetId: payload.targetId,
        targetName: payload.targetName ?? payload.targetId,
        beforeSnapshot: payload.beforeSnapshot,
        afterSnapshot: payload.afterSnapshot,
        resultStatus: 'success',
      }),
    );
  }

  private normalizeOperatorUserId(operatorUserId?: string) {
    return String(operatorUserId || '').trim() || 'system';
  }
}
