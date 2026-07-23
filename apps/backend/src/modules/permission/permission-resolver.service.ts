import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import {
  CommonStatus,
  DataRuleEntity,
  DepartmentEntity,
  RoleEntity,
  UserEntity,
  UserOwnerRelEntity,
  UserRoleRelEntity,
} from '../../database';

export type RowPermissionRuleHit = {
  id: string;
  name: string;
  ruleId: string;
  ruleName: string;
  reason: string;
};

export type PermissionPreviewState =
  | {
      kind: 'unrestricted';
      message: '当前用户无行级限制';
      whereSql: string;
      params: unknown[];
      matchedRules: [];
      denied: false;
    }
  | {
      kind: 'restricted';
      message: string;
      whereSql: string;
      params: unknown[];
      matchedRules: RowPermissionRuleHit[];
      denied: false;
    }
  | {
      kind: 'denied';
      message: string;
      whereSql: string;
      params: unknown[];
      matchedRules: RowPermissionRuleHit[];
      denied: true;
    }
  | {
      kind: 'error';
      message: string;
      whereSql: string;
      params: unknown[];
      matchedRules: [];
      denied: true;
    };

export type ResolveRowPermissionInput = {
  userId: string;
  datasetId?: string;
  analysisTableId?: string;
  dashboardId?: string;
  chartId?: string;
  tableAlias: string;
  availableFields: string[];
  fieldMap?: Record<string, string>;
  startParamIndex?: number;
  accessContext?: 'adminDesign' | 'portal' | 'export' | 'aiHtml' | string;
};

export type ResolveRowPermissionResult = Exclude<PermissionPreviewState, { kind: 'error' }>;

type UserSubjectContext = {
  user: UserEntity;
  department: DepartmentEntity | null;
  roleIds: string[];
  owners: UserOwnerRelEntity[];
};

@Injectable()
export class PermissionResolverService {
  constructor(
    @InjectRepository(DataRuleEntity)
    private readonly dataRuleRepository: Repository<DataRuleEntity>,
    @InjectRepository(UserEntity)
    private readonly userRepository: Repository<UserEntity>,
    @InjectRepository(DepartmentEntity)
    private readonly departmentRepository: Repository<DepartmentEntity>,
    @InjectRepository(UserRoleRelEntity)
    private readonly userRoleRelRepository: Repository<UserRoleRelEntity>,
    @InjectRepository(RoleEntity)
    private readonly roleRepository: Repository<RoleEntity>,
    @InjectRepository(UserOwnerRelEntity)
    private readonly userOwnerRelRepository: Repository<UserOwnerRelEntity>,
  ) {}

  async resolveRowPermission(
    input: ResolveRowPermissionInput,
  ): Promise<ResolveRowPermissionResult> {
    const user = await this.userRepository.findOne({ where: { id: input.userId } });
    if (!user || user.status !== CommonStatus.ACTIVE) {
      return this.deny([], '用户不存在或已停用，访问已拒绝');
    }

    const [department, roleRels, ownerRels, allRules] = await Promise.all([
      user.deptId
        ? this.departmentRepository.findOne({ where: { id: user.deptId } })
        : Promise.resolve(null),
      this.userRoleRelRepository.find({ where: { userId: input.userId } }),
      this.userOwnerRelRepository.find({ where: { userId: input.userId } }),
      this.dataRuleRepository.find({ where: { status: CommonStatus.ACTIVE } }),
    ]);

    const roleIds = [...new Set(roleRels.map((item) => item.roleId).filter(Boolean))];
    const activeRoles = roleIds.length
      ? await this.roleRepository.find({
          where: { id: In(roleIds), status: CommonStatus.ACTIVE },
        } as any)
      : [];
    const activeDepartment = department?.status === CommonStatus.ACTIVE ? department : null;
    const context: UserSubjectContext = {
      user,
      department: activeDepartment,
      roleIds: activeRoles.map((role) => role.id),
      owners: ownerRels.filter((item) => this.isActiveOwner(item)),
    };

    const scopedRules = allRules.filter((rule) => this.isRuleInScope(rule, input));
    if (scopedRules.length === 0) {
      if (input.accessContext === 'aiHtml') return this.deny();
      return this.unrestricted();
    }

    if (this.canBypassInAdminDesign(input, context)) {
      return this.restricted('', [], [
          {
            id: '__admin_design__',
            name: '管理端制作预览',
            ruleId: '__admin_design__',
            ruleName: '管理端制作预览',
            reason: `adminLevel:${context.user.adminLevel}`,
          },
        ]);
    }

    const matchedRules = scopedRules.filter((rule) => this.doesSubjectMatch(rule, context));
    if (matchedRules.length === 0) return this.deny();

    const clauses: string[] = [];
    const params: unknown[] = [];
    const hits: RowPermissionRuleHit[] = [];
    const fieldSet = new Set(input.availableFields ?? []);

    for (const rule of matchedRules) {
      const ruleValue = this.asRuleValue(rule.ruleValue);
      if (ruleValue.allowAll === true) {
        hits.push(this.toRuleHit(rule, context));
        continue;
      }

      if (!fieldSet.has(rule.fieldCode)) {
        return this.deny([
          {
            id: rule.id,
            name: this.getRuleName(rule),
            ruleId: rule.id,
            ruleName: this.getRuleName(rule),
            reason: `field_missing:${rule.fieldCode}`,
          },
        ]);
      }

      const resolvedValue = this.resolveRuleValue(ruleValue, context);
      if (resolvedValue.denied) return this.deny([this.toRuleHit(rule, context)]);

      const condition = this.buildSqlCondition({
        alias: input.tableAlias,
        field: this.resolvePhysicalField(rule.fieldCode, input.fieldMap),
        operator: rule.operator,
        value: resolvedValue.value,
        paramStart: (input.startParamIndex ?? 1) + params.length,
      });

      if (!condition) return this.deny([this.toRuleHit(rule, context)]);
      clauses.push(condition.sql);
      params.push(...condition.params);
      hits.push(this.toRuleHit(rule, context));
    }

    if (clauses.length === 0) {
      return this.restricted('', [], hits);
    }

    return this.restricted(clauses.join(' AND '), params, hits);
  }

  private isRuleInScope(rule: DataRuleEntity, input: ResolveRowPermissionInput) {
    const ruleValue = this.asRuleValue(rule.ruleValue);
    const scope = this.asRecord(ruleValue.scope);

    if (!scope) {
      return !input.datasetId || String(rule.datasetId) === String(input.datasetId);
    }

    if (scope.datasetId && input.datasetId && String(scope.datasetId) !== String(input.datasetId)) {
      return false;
    }

    const type = String(scope.type || 'dataset');
    if (type === 'chart') {
      return (
        this.equalsIfPresent(scope.dashboardId, input.dashboardId) &&
        this.equalsIfPresent(scope.chartId, input.chartId) &&
        Boolean(input.dashboardId) &&
        Boolean(input.chartId)
      );
    }
    if (type === 'dashboard') {
      return this.equalsIfPresent(scope.dashboardId, input.dashboardId) && Boolean(input.dashboardId);
    }
    if (type === 'analysisTable') {
      return (
        this.equalsIfPresent(scope.analysisTableId, input.analysisTableId) &&
        Boolean(input.analysisTableId)
      );
    }

    return !input.datasetId || String(rule.datasetId) === String(input.datasetId);
  }

  private canBypassInAdminDesign(input: ResolveRowPermissionInput, context: UserSubjectContext) {
    if (input.accessContext !== 'adminDesign') return false;
    return ['super_admin', 'admin', 'builder'].includes(String(context.user.adminLevel || ''));
  }

  private doesSubjectMatch(rule: DataRuleEntity, context: UserSubjectContext) {
    const subjectType = String(rule.subjectType || '').trim();
    const subjectId = String(rule.subjectId || '').trim();

    if (subjectType === 'all' || subjectType === '*') return true;
    if (subjectType === 'user') return subjectId === String(context.user.id);
    if (subjectType === 'dept' || subjectType === 'department') {
      return Boolean(context.department?.id) && subjectId === String(context.department?.id);
    }
    if (subjectType === 'role') return context.roleIds.includes(subjectId);
    if (subjectType === 'adminLevel') return subjectId === String(context.user.adminLevel);
    if (subjectType === 'owner_rel') {
      return context.owners.some((owner) => owner.ownerObjectCode === subjectId);
    }
    if (subjectType.startsWith('owner:')) {
      const ownerType = subjectType.slice('owner:'.length);
      return context.owners.some(
        (owner) => owner.ownerType === ownerType && owner.ownerObjectCode === subjectId,
      );
    }

    return false;
  }

  private resolveRuleValue(ruleValue: Record<string, unknown>, context: UserSubjectContext) {
    const valueSource = String(ruleValue.valueSource || 'fixed');

    if (valueSource === 'currentUserDept') {
      const values = this.getCurrentUserDepartmentValues(context);
      return values.length
        ? { value: values, denied: false }
        : { value: null, denied: true };
    }

    if (valueSource === 'currentUserRole') {
      return context.roleIds.length
        ? { value: context.roleIds, denied: false }
        : { value: [], denied: true };
    }

    if (valueSource === 'currentUserAdminLevel') {
      return { value: context.user.adminLevel, denied: false };
    }

    if (valueSource === 'currentUserOwner' || valueSource === 'currentUserBusinessOwner') {
      const ownerType = ruleValue.ownerType ? String(ruleValue.ownerType) : '';
      const ownerCodes = context.owners
        .filter((owner) => !ownerType || owner.ownerType === ownerType)
        .map((owner) => owner.ownerObjectCode);
      return ownerCodes.length
        ? { value: ownerCodes, denied: false }
        : { value: [], denied: true };
    }

    if (valueSource === 'currentUserAttribute') {
      const attribute = String(ruleValue.attribute || '');
      const allowedAttributes = new Set(['id', 'userCode', 'username', 'deptId', 'adminLevel']);
      if (!allowedAttributes.has(attribute)) return { value: null, denied: true };
      const value = (context.user as any)[attribute];
      return value === undefined || value === null
        ? { value: null, denied: true }
        : { value, denied: false };
    }

    if (Array.isArray(ruleValue.values)) return { value: ruleValue.values, denied: false };
    return { value: ruleValue.value, denied: ruleValue.value === undefined || ruleValue.value === null };
  }

  private buildSqlCondition(options: {
    alias: string;
    field: string;
    operator: string;
    value: unknown;
    paramStart: number;
  }): { sql: string; params: unknown[] } | null {
    const col = `${this.quoteIdent(options.alias)}.${this.quoteIdent(options.field)}`;
    const arr = this.toArray(options.value);
    const op = arr.length > 1 && String(options.operator || 'eq') === 'eq' ? 'in' : String(options.operator || 'eq');

    if (op === 'in') {
      if (arr.length === 0) return null;
      const placeholders = arr.map((_, index) => `$${options.paramStart + index}`);
      return { sql: `${col} IN (${placeholders.join(', ')})`, params: arr };
    }

    if (op === 'between') {
      if (arr.length < 2) return null;
      return {
        sql: `${col} BETWEEN $${options.paramStart} AND $${options.paramStart + 1}`,
        params: [arr[0], arr[1]],
      };
    }

    if (op === 'contains' || op === 'like') {
      return {
        sql: `${col}::text ILIKE $${options.paramStart}`,
        params: [`%${String(options.value)}%`],
      };
    }

    const normalized = this.normalizeOperator(op);
    return {
      sql: `${col} ${normalized} $${options.paramStart}`,
      params: [options.value],
    };
  }

  private normalizeOperator(operator: string) {
    const map: Record<string, string> = {
      eq: '=',
      ne: '<>',
      gt: '>',
      gte: '>=',
      lt: '<',
      lte: '<=',
    };
    return map[operator] ?? '=';
  }

  private toRuleHit(rule: DataRuleEntity, context: UserSubjectContext): RowPermissionRuleHit {
    const name = this.getRuleName(rule);
    return {
      id: rule.id,
      name,
      ruleId: rule.id,
      ruleName: name,
      reason: this.getMatchReason(rule, context),
    };
  }

  private getRuleName(rule: DataRuleEntity) {
    const ruleValue = this.asRuleValue(rule.ruleValue);
    return String(ruleValue.name || ruleValue.ruleName || rule.id);
  }

  private getMatchReason(rule: DataRuleEntity, context: UserSubjectContext) {
    if (rule.subjectType === 'dept' || rule.subjectType === 'department') {
      return `dept:${context.department?.deptName || context.user.deptId}`;
    }
    if (rule.subjectType === 'user') return `user:${context.user.id}`;
    if (rule.subjectType === 'role') return `role:${rule.subjectId}`;
    if (rule.subjectType === 'adminLevel') return `adminLevel:${context.user.adminLevel}`;
    return `${rule.subjectType}:${rule.subjectId}`;
  }

  private isActiveOwner(owner: UserOwnerRelEntity) {
    if (owner.status !== CommonStatus.ACTIVE) return false;
    const now = Date.now();
    if (owner.effectiveFrom && owner.effectiveFrom.getTime() > now) return false;
    if (owner.effectiveTo && owner.effectiveTo.getTime() < now) return false;
    return true;
  }

  private equalsIfPresent(expected: unknown, actual: unknown) {
    if (expected === undefined || expected === null || expected === '') return true;
    return String(expected) === String(actual);
  }

  private asRuleValue(value: unknown): Record<string, unknown> {
    return this.asRecord(value) ?? {};
  }

  private asRecord(value: unknown): Record<string, unknown> | null {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    return value as Record<string, unknown>;
  }

  private toArray(value: unknown) {
    if (Array.isArray(value)) return value.filter((item) => item !== undefined && item !== null);
    if (typeof value === 'string' && value.includes(',')) {
      return value
        .split(',')
        .map((item) => item.trim())
        .filter((item) => item !== '');
    }
    return value === undefined || value === null ? [] : [value];
  }

  private getCurrentUserDepartmentValues(context: UserSubjectContext) {
    if (!context.department) return [];
    const values = [
      context.department.id,
      context.department?.deptCode,
      context.department?.deptName,
    ];
    return [...new Set(values.filter((item): item is string => Boolean(item)))];
  }

  private quoteIdent(value: string) {
    return `"${String(value).replace(/"/g, '""')}"`;
  }

  private resolvePhysicalField(fieldCode: string, fieldMap?: Record<string, string>) {
    return fieldMap?.[fieldCode] || fieldCode;
  }

  private unrestricted(): ResolveRowPermissionResult {
    return {
      kind: 'unrestricted',
      message: '当前用户无行级限制',
      whereSql: '',
      params: [],
      matchedRules: [],
      denied: false,
    };
  }

  private restricted(
    whereSql: string,
    params: unknown[],
    matchedRules: RowPermissionRuleHit[],
  ): ResolveRowPermissionResult {
    return {
      kind: 'restricted',
      message: `当前用户命中 ${matchedRules.length} 条行权限规则`,
      whereSql,
      params,
      matchedRules,
      denied: false,
    };
  }

  private deny(
    matchedRules: RowPermissionRuleHit[] = [],
    message = '当前用户未命中可用规则，访问已拒绝',
  ): ResolveRowPermissionResult {
    return {
      kind: 'denied',
      message,
      whereSql: '1 = 0',
      params: [],
      matchedRules,
      denied: true,
    };
  }
}
