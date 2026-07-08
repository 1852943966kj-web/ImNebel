import { CommonStatus, DashboardStatus } from '../../database';

export type PublishLike = {
  dashboardId: string;
  publishStatus?: DashboardStatus | string;
  allowExport?: boolean;
  inheritDataRule?: boolean;
  allowCrossDept?: boolean;
};

export type SubjectRuleLike = {
  dashboardId: string;
  subjectType?: string;
  subjectId?: string;
  status?: CommonStatus | string;
};

export type PublishAccessUser = {
  userId: string;
  deptId?: string | null;
  roleIds?: string[];
};

export type PublishAccessDecision = {
  visible: boolean;
  exportAllowed: boolean;
  inheritDataRule: boolean;
  dataRuleMode: 'inherit' | 'skip';
  reason?: 'not_published' | 'no_rule' | 'subject_mismatch' | 'cross_dept_blocked' | 'export_disabled';
};

export function evaluateDashboardPublishAccess(options: {
  publish?: PublishLike | null;
  scopeRules?: SubjectRuleLike[];
  accessRules?: SubjectRuleLike[];
  user: PublishAccessUser;
  requireExport?: boolean;
}): PublishAccessDecision {
  const publish = options.publish;
  const inheritDataRule = publish?.inheritDataRule !== false;
  const baseDecision = {
    inheritDataRule,
    dataRuleMode: inheritDataRule ? 'inherit' as const : 'skip' as const,
    exportAllowed: Boolean(publish?.allowExport),
  };

  if (!publish || publish.publishStatus !== DashboardStatus.PUBLISHED) {
    return { ...baseDecision, visible: false, reason: 'not_published' };
  }
  if (options.requireExport && !publish.allowExport) {
    return { ...baseDecision, visible: false, reason: 'export_disabled' };
  }

  const rules = [...(options.scopeRules ?? []), ...(options.accessRules ?? [])].filter(isActiveRule);
  if (!rules.length) {
    return { ...baseDecision, visible: false, reason: 'no_rule' };
  }

  const subjectIds = userSubjectIds(options.user);
  const matched = rules.some((rule) => subjectIds.has(subjectKey(rule.subjectType, rule.subjectId)));
  if (!matched) {
    return { ...baseDecision, visible: false, reason: 'subject_mismatch' };
  }

  if (publish.allowCrossDept !== true) {
    const allowedDeptIds = new Set(
      rules
        .filter((rule) => normalizeSubjectType(rule.subjectType) === 'dept')
        .map((rule) => String(rule.subjectId || '').trim())
        .filter(Boolean),
    );
    if (allowedDeptIds.size > 0 && (!options.user.deptId || !allowedDeptIds.has(String(options.user.deptId)))) {
      return { ...baseDecision, visible: false, reason: 'cross_dept_blocked' };
    }
  }

  return { ...baseDecision, visible: true, exportAllowed: Boolean(publish.allowExport) };
}

function isActiveRule(rule: SubjectRuleLike) {
  return rule.status === CommonStatus.ACTIVE || rule.status === 'active';
}

function userSubjectIds(user: PublishAccessUser) {
  const ids = new Set<string>([subjectKey('user', user.userId)]);
  if (user.deptId) ids.add(subjectKey('dept', user.deptId));
  (user.roleIds ?? []).forEach((roleId) => ids.add(subjectKey('role', roleId)));
  return ids;
}

function subjectKey(type?: string, id?: string | null) {
  return `${normalizeSubjectType(type)}:${String(id || '').trim()}`;
}

function normalizeSubjectType(type?: string) {
  const value = String(type || '').trim();
  if (value === 'department') return 'dept';
  return value;
}
