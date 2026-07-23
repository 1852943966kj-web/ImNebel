import { applyDashboardTheme, getDashboardTheme } from './dashboardThemes';

export type DashboardBeautifyPresetId =
  | 'clear-operations'
  | 'vibrant-commerce'
  | 'business-management';

export type DashboardBeautifyPreset = {
  id: DashboardBeautifyPresetId;
  label: string;
  themeId: string;
  description: string;
  scenario: string;
  protectsDataBinding: true;
  protectsLinkage: true;
  protectsLayout: true;
  unifiesChartStyle: true;
};

type DashboardBeautifyConfig = {
  canvasStyle?: Record<string, unknown>;
  components?: Array<Record<string, unknown>>;
  filters?: unknown;
  interactions?: unknown;
  drilldowns?: unknown;
  [key: string]: unknown;
};

export const DASHBOARD_BEAUTIFY_PRESETS: readonly DashboardBeautifyPreset[] = Object.freeze([
  {
    id: 'clear-operations',
    label: '清透运营',
    themeId: 'platform-operations-light',
    description: '浅色通透、卡片清晰，适合日常运营监控和经营分析。',
    scenario: '运营监控、日常汇报、数据分析',
    protectsDataBinding: true,
    protectsLinkage: true,
    protectsLayout: true,
    unifiesChartStyle: true,
  },
  {
    id: 'vibrant-commerce',
    label: '活力电商',
    themeId: 'commerce-command-dark',
    description: '暖黑和莓紫底色，叠加青绿、琥珀和玫红强调，适合电商经营复盘。',
    scenario: '销售额、目标完成度、费率、品类和负责人经营看板',
    protectsDataBinding: true,
    protectsLinkage: true,
    protectsLayout: true,
    unifiesChartStyle: true,
  },
  {
    id: 'business-management',
    label: '商务管理',
    themeId: 'business-management-light',
    description: '稳重的企业蓝与浅灰背景，适合管理层经营汇报。',
    scenario: '公司管理、部门经营、费用与目标汇报',
    protectsDataBinding: true,
    protectsLinkage: true,
    protectsLayout: true,
    unifiesChartStyle: true,
  },
]);

export function getDashboardBeautifyPreset(presetId: DashboardBeautifyPresetId | string | null | undefined) {
  return DASHBOARD_BEAUTIFY_PRESETS.find((preset) => preset.id === presetId);
}

export function applyDashboardBeautifyPreset<T extends DashboardBeautifyConfig>(
  input: T,
  presetId: DashboardBeautifyPresetId | string,
): T {
  const preset = getDashboardBeautifyPreset(presetId);
  if (!preset) throw new Error(`Unknown dashboard beautify preset: ${presetId}`);
  const themed = applyDashboardTheme(input, preset.themeId);
  const theme = getDashboardTheme(preset.themeId);
  return {
    ...themed,
    canvasStyle: {
      ...(themed.canvasStyle || {}),
      themeId: theme.id,
      themeVersion: theme.version,
    },
  };
}
