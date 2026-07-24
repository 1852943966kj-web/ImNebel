import {
  BUSINESS_DASHBOARD_THEME_ID,
  BUSINESS_MIST_DASHBOARD_THEME_ID,
  COMMAND_SCREEN_DASHBOARD_THEME_ID,
  DASHBOARD_THEME_REGISTRY,
  dashboardThemeRuntimeFingerprint,
  isDashboardThemeRuntimeSnapshot,
  normalizeDashboardVisualOverrides,
  resolveDashboardThemeSnapshot,
  type DashboardThemeDefinition,
  type DashboardThemeRuntimeSnapshot,
  type DashboardTokenLayer,
  type DashboardVisualOverrides,
} from '../../packages/schemas/src/dashboard-theme';
import type { DashboardLayoutMode } from '../../packages/schemas/src/dashboard-sync';

export type DashboardThemeRuntime = DashboardThemeRuntimeSnapshot;

export type DashboardComponentSurface = {
  backgroundColor: string;
  border: string;
  boxShadow: string;
};

const DEFAULT_THEME_BY_LAYOUT: Record<DashboardLayoutMode, string> = {
  business: BUSINESS_DASHBOARD_THEME_ID,
  commandScreen: COMMAND_SCREEN_DASHBOARD_THEME_ID,
};

const FORMAL_THEME_IDS_BY_LAYOUT: Record<DashboardLayoutMode, readonly string[]> = {
  business: [BUSINESS_DASHBOARD_THEME_ID, BUSINESS_MIST_DASHBOARD_THEME_ID],
  commandScreen: [COMMAND_SCREEN_DASHBOARD_THEME_ID],
};
const FORMAL_THEME_IDS = new Set(Object.values(FORMAL_THEME_IDS_BY_LAYOUT).flat());
const TRANSPARENT_BUSINESS_COMPONENT_KINDS = new Set(['chart', 'metricCard', 'filter']);

function themeById(themeId: string): DashboardThemeDefinition | undefined {
  return DASHBOARD_THEME_REGISTRY.find((theme) => theme.id === themeId);
}

function defaultTheme(layoutMode: DashboardLayoutMode): DashboardThemeDefinition {
  const theme = themeById(DEFAULT_THEME_BY_LAYOUT[layoutMode]);
  if (!theme) throw new Error(`Dashboard default theme is not registered: ${layoutMode}`);
  return theme;
}

function snapshotThemeId(snapshot: unknown): string {
  if (!snapshot || typeof snapshot !== 'object') return '';
  const source = snapshot as Record<string, unknown>;
  const candidate = source.tokens && typeof source.tokens === 'object'
    ? source.tokens as Record<string, unknown>
    : source;
  return String(candidate.id || '').trim();
}

function selectedTheme(
  layoutMode: DashboardLayoutMode,
  themeId?: string | null,
  themeSnapshot?: unknown,
): DashboardThemeDefinition {
  const requested = themeId ? themeById(String(themeId).trim()) : undefined;
  const published = themeById(snapshotThemeId(themeSnapshot));
  if (
    isDashboardThemeRuntimeSnapshot(themeSnapshot)
    && published?.compatibleLayoutModes.includes(layoutMode)
  ) return published;
  if (
    published?.compatibleLayoutModes.includes(layoutMode)
    && (!requested || !FORMAL_THEME_IDS.has(requested.id))
  ) {
    return published;
  }
  if (requested?.compatibleLayoutModes.includes(layoutMode)) return requested;
  return defaultTheme(layoutMode);
}

function snapshotValue(snapshot: unknown): unknown {
  if (!snapshot || typeof snapshot !== 'object') return undefined;
  const source = snapshot as Record<string, unknown>;
  return source.tokens && typeof source.tokens === 'object' ? source.tokens : source;
}

function publishedRuntimeSnapshot(
  snapshot: unknown,
  layoutMode: DashboardLayoutMode,
  themeId: string,
): DashboardThemeRuntimeSnapshot | undefined {
  if (!isDashboardThemeRuntimeSnapshot(snapshot)) return undefined;
  if (snapshot.layoutMode !== layoutMode || snapshotThemeId(snapshot) !== themeId) return undefined;
  return snapshot;
}

export function themesForDashboardLayout(layoutMode: DashboardLayoutMode): DashboardThemeDefinition[] {
  return FORMAL_THEME_IDS_BY_LAYOUT[layoutMode]
    .map((themeId) => themeById(themeId))
    .filter((theme): theme is DashboardThemeDefinition => Boolean(theme))
    .map((theme) => structuredClone(theme));
}

export function resolveDashboardThemeRuntime(input: {
  layoutMode: DashboardLayoutMode;
  themeId?: string | null;
  themeSnapshot?: unknown;
  analysisDefaults?: DashboardTokenLayer;
  dashboardOverrides?: DashboardVisualOverrides | null;
}): DashboardThemeRuntime {
  const theme = selectedTheme(input.layoutMode, input.themeId, input.themeSnapshot);
  const tokens = resolveDashboardThemeSnapshot({
    themeId: theme.id,
    themeSnapshot: snapshotValue(input.themeSnapshot),
    analysisDefaults: input.analysisDefaults,
    dashboardOverrides: input.dashboardOverrides,
  });
  const publishedRuntime = publishedRuntimeSnapshot(input.themeSnapshot, input.layoutMode, theme.id);
  const canvas = structuredClone(publishedRuntime?.canvas ?? theme.canvas);
  const overrides = normalizeDashboardVisualOverrides(input.dashboardOverrides).component;
  const component = {
    background: tokens.surface.component,
    border: tokens.panel.innerBorder,
    borderWidth: typeof overrides?.borderWidth === 'number'
      ? overrides.borderWidth
      : publishedRuntime?.component.borderWidth ?? 1,
    radius: tokens.panel.radius,
    shadow: tokens.panel.shadow,
  };
  const runtime = {
    id: tokens.id,
    version: tokens.version,
    mode: tokens.mode,
    layoutMode: input.layoutMode,
    canvas,
    tokens,
    component,
  };
  return {
    ...runtime,
    fingerprint: dashboardThemeRuntimeFingerprint(runtime),
  };
}

export function deriveDashboardComponentThemeRuntime(
  baseRuntime: DashboardThemeRuntime,
  dashboardOverrides?: DashboardVisualOverrides | null,
): DashboardThemeRuntime {
  const overrides = normalizeDashboardVisualOverrides(dashboardOverrides);
  const componentOverrides = overrides.component;
  const hasRuntimeOverrides = Boolean(
    typeof overrides.barRadius === 'number'
    || (componentOverrides && Object.values(componentOverrides).some((value) => value !== null && value !== undefined)),
  );
  if (!hasRuntimeOverrides) return baseRuntime;

  const tokens = resolveDashboardThemeSnapshot({
    themeId: baseRuntime.id,
    themeSnapshot: baseRuntime.tokens,
    dashboardOverrides: overrides,
  });
  const component = {
    background: tokens.surface.component,
    border: tokens.panel.innerBorder,
    borderWidth: typeof componentOverrides?.borderWidth === 'number'
      ? componentOverrides.borderWidth
      : baseRuntime.component.borderWidth,
    radius: tokens.panel.radius,
    shadow: tokens.panel.shadow,
  };
  const runtime = {
    id: baseRuntime.id,
    version: baseRuntime.version,
    mode: baseRuntime.mode,
    layoutMode: baseRuntime.layoutMode,
    canvas: structuredClone(baseRuntime.canvas),
    tokens,
    component,
  };
  return {
    ...runtime,
    fingerprint: dashboardThemeRuntimeFingerprint(runtime),
  };
}

export function resolveDashboardComponentSurface(input: {
  componentKind: string;
  chartType?: string | null;
  themeRuntime: DashboardThemeRuntime;
  dashboardVisualOverrides?: DashboardVisualOverrides | null;
  borderStyle?: string;
}): DashboardComponentSurface {
  const componentKind = input.componentKind === 'chart'
    && String(input.chartType || '').trim().toLowerCase() === 'table'
    ? 'table'
    : input.componentKind;
  if (
    input.themeRuntime.layoutMode === 'business'
    && TRANSPARENT_BUSINESS_COMPONENT_KINDS.has(componentKind)
  ) {
    return {
      backgroundColor: 'transparent',
      border: '0px solid transparent',
      boxShadow: 'none',
    };
  }
  return {
    backgroundColor: input.themeRuntime.component.background,
    border: `${input.themeRuntime.component.borderWidth}px ${input.borderStyle || 'solid'} ${input.themeRuntime.component.border}`,
    boxShadow: input.themeRuntime.component.shadow,
  };
}
