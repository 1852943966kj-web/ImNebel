import type { DashboardTemplateDefinition, DashboardTemplateMapping } from '@sanqingqi/schemas';
import type {
  DashboardConfig,
  DashboardConfigSaveResult,
  DashboardCreateResult,
  DashboardForm,
  DashboardRevisionRawResponse,
  DashboardVersion,
  DashboardVersionCheckpoint,
} from '@/types/dashboard-center';
import {
  assertNoTemplateDemoLeak as assertNoTemplateDemoLeakDefault,
  instantiateDashboardTemplate,
} from '@shared/dashboard-templates';

type AssertNoTemplateDemoLeak = (value: unknown) => true;

type ConfigSaveDependencies = {
  getDashboardRevisions: (dashboardId: string, sinceJournalRevision: string) => Promise<DashboardRevisionRawResponse>;
  saveDashboardConfig: (
    dashboardId: string,
    config: DashboardConfig,
    configRevision: string,
  ) => Promise<DashboardConfigSaveResult>;
  assertNoTemplateDemoLeak?: AssertNoTemplateDemoLeak;
};

export type NewDashboardRetryState = {
  dashboardId: string;
};

export type ApplyTemplateToNewDashboardInput = {
  template: DashboardTemplateDefinition;
  mapping: DashboardTemplateMapping;
  dashboard: DashboardForm;
  retryState?: NewDashboardRetryState;
};

export type ReplaceDashboardTemplateInput = {
  dashboardId: string;
  template: DashboardTemplateDefinition;
  mapping: DashboardTemplateMapping;
};

export type UndoTemplateApplicationInput = {
  dashboardId: string;
  snapshotVersionId: string;
};

function errorMessage(error: unknown) {
  if (error instanceof Error && error.message) return error.message;
  return typeof error === 'string' && error ? error : '模板应用失败';
}

function isRevisionConflict(error: unknown) {
  const status = Number((error as any)?.response?.status ?? (error as any)?.status);
  const code = String((error as any)?.response?.data?.code ?? (error as any)?.code ?? '').toUpperCase();
  return status === 409 || code.includes('CONFLICT') || code.includes('REVISION');
}

function formalConfig(
  template: DashboardTemplateDefinition,
  mapping: DashboardTemplateMapping,
  applyMode: 'create' | 'replace',
) {
  const instantiated = instantiateDashboardTemplate(template, mapping, { applyMode });
  if (!instantiated.valid) {
    return {
      valid: false as const,
      diagnostics: instantiated.diagnostics,
    };
  }
  return {
    valid: true as const,
    diagnostics: [],
    config: instantiated.config as unknown as DashboardConfig,
  };
}

function configRevisionFrom(response: DashboardRevisionRawResponse) {
  return String(response.data?.dashboardConfigRevision || '').trim();
}

function assertFormalSave(config: DashboardConfig, dependencies: { assertNoTemplateDemoLeak?: AssertNoTemplateDemoLeak }) {
  return (dependencies.assertNoTemplateDemoLeak || assertNoTemplateDemoLeakDefault)(config);
}

export async function applyTemplateToNewDashboard(
  input: ApplyTemplateToNewDashboardInput,
  dependencies: ConfigSaveDependencies & {
    createDashboard: (form: DashboardForm) => Promise<DashboardCreateResult>;
  },
) {
  const instantiated = formalConfig(input.template, input.mapping, 'create');
  if (!instantiated.valid) {
    return { status: 'invalid-config' as const, code: 'INVALID_MAPPING', diagnostics: instantiated.diagnostics };
  }

  let dashboardId = input.retryState?.dashboardId || '';
  try {
    if (!dashboardId) {
      const created = await dependencies.createDashboard(input.dashboard);
      dashboardId = String(created.dashboardId || '').trim();
      if (!dashboardId) {
        return { status: 'error' as const, code: 'CREATE_RESULT_INVALID', message: '创建看板未返回 dashboardId' };
      }
    }

    const revisionResponse = await dependencies.getDashboardRevisions(dashboardId, '0');
    const configRevision = configRevisionFrom(revisionResponse);
    if (!configRevision) {
      return {
        status: 'error' as const,
        code: 'MISSING_CONFIG_REVISION',
        message: '看板配置修订号缺失，未保存模板配置',
        dashboardId,
        retryState: { dashboardId },
      };
    }

    assertFormalSave(instantiated.config, dependencies);
    const saved = await dependencies.saveDashboardConfig(dashboardId, instantiated.config, configRevision);
    return {
      status: 'success' as const,
      dashboardId,
      configRevision: saved.configRevision,
      config: instantiated.config,
    };
  } catch (error) {
    return {
      status: isRevisionConflict(error) ? 'conflict' as const : 'error' as const,
      code: isRevisionConflict(error) ? 'REVISION_CONFLICT' : 'APPLICATION_FAILED',
      message: errorMessage(error),
      ...(dashboardId ? { dashboardId, retryState: { dashboardId } } : {}),
    };
  }
}

export async function replaceDashboardWithTemplate(
  input: ReplaceDashboardTemplateInput,
  dependencies: ConfigSaveDependencies & {
    getDashboardConfig: (dashboardId: string) => Promise<DashboardConfig>;
    saveDashboardVersion: (dashboardId: string, versionNote?: string) => Promise<DashboardVersionCheckpoint>;
  },
) {
  const instantiated = formalConfig(input.template, input.mapping, 'replace');
  if (!instantiated.valid) {
    return { status: 'invalid-config' as const, code: 'INVALID_MAPPING', diagnostics: instantiated.diagnostics };
  }

  let checkpoint: DashboardVersionCheckpoint | undefined;
  try {
    await dependencies.getDashboardConfig(input.dashboardId);
    const revisionResponse = await dependencies.getDashboardRevisions(input.dashboardId, '0');
    const configRevision = configRevisionFrom(revisionResponse);
    if (!configRevision) {
      return {
        status: 'error' as const,
        code: 'MISSING_CONFIG_REVISION',
        message: '看板配置修订号缺失，未创建快照或覆盖配置',
        dashboardId: input.dashboardId,
      };
    }

    checkpoint = await dependencies.saveDashboardVersion(input.dashboardId, `应用模板：${input.template.name}`);
    assertFormalSave(instantiated.config, dependencies);
    const saved = await dependencies.saveDashboardConfig(input.dashboardId, instantiated.config, configRevision);
    return {
      status: 'success' as const,
      dashboardId: input.dashboardId,
      configRevision: saved.configRevision,
      snapshotVersionId: checkpoint.snapshotVersionId,
      snapshotVersionNo: checkpoint.snapshotVersionNo,
      workingVersionId: checkpoint.versionId,
      workingVersionNo: checkpoint.versionNo,
      config: instantiated.config,
    };
  } catch (error) {
    if (isRevisionConflict(error)) {
      return {
        status: 'conflict' as const,
        code: 'REVISION_CONFLICT',
        message: '看板配置已被其他操作修改，请刷新后重新应用模板',
        dashboardId: input.dashboardId,
        ...(checkpoint ? {
          snapshotVersionId: checkpoint.snapshotVersionId,
          snapshotVersionNo: checkpoint.snapshotVersionNo,
        } : {}),
      };
    }
    return {
      status: 'error' as const,
      code: 'APPLICATION_FAILED',
      message: errorMessage(error),
      dashboardId: input.dashboardId,
    };
  }
}

export async function undoTemplateApplication(
  input: UndoTemplateApplicationInput,
  dependencies: ConfigSaveDependencies & {
    getDashboardVersions: (dashboardId: string) => Promise<DashboardVersion[]>;
  },
) {
  try {
    const versions = await dependencies.getDashboardVersions(input.dashboardId);
    const snapshot = versions.find((version) => version.id === input.snapshotVersionId);
    if (!snapshot) {
      return {
        status: 'error' as const,
        code: 'SNAPSHOT_NOT_FOUND',
        message: '找不到指定的模板应用快照',
        dashboardId: input.dashboardId,
      };
    }

    const revisionResponse = await dependencies.getDashboardRevisions(input.dashboardId, '0');
    const configRevision = configRevisionFrom(revisionResponse);
    if (!configRevision) {
      return {
        status: 'error' as const,
        code: 'MISSING_CONFIG_REVISION',
        message: '看板配置修订号缺失，未执行撤销',
        dashboardId: input.dashboardId,
      };
    }

    assertFormalSave(snapshot.configJson, dependencies);
    const saved = await dependencies.saveDashboardConfig(input.dashboardId, snapshot.configJson, configRevision);
    return {
      status: 'success' as const,
      dashboardId: input.dashboardId,
      restoredVersionId: snapshot.id,
      restoredVersionNo: snapshot.versionNo,
      configRevision: saved.configRevision,
    };
  } catch (error) {
    return {
      status: isRevisionConflict(error) ? 'conflict' as const : 'error' as const,
      code: isRevisionConflict(error) ? 'REVISION_CONFLICT' : 'UNDO_FAILED',
      message: errorMessage(error),
      dashboardId: input.dashboardId,
    };
  }
}
