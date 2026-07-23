import {
  DASHBOARD_THEME_REGISTRY,
  normalizeDashboardVisualOverrides,
} from '../../packages/schemas/src/dashboard-theme';
import type {
  DashboardRenderTokens,
  DashboardThemeDefinition as CanonicalDashboardThemeDefinition,
  DashboardTokenLayer,
  DashboardVisualOverrides,
} from '../../packages/schemas/src/dashboard-theme';
import type { DashboardLayoutMode } from '../../packages/schemas/src/dashboard-sync';
import { resolveDashboardThemeRuntime } from './dashboardThemeRuntime';

export {
  DASHBOARD_THEME_REGISTRY,
  dashboardThemeFingerprint,
  dashboardThemeRuntimeFingerprint,
  isDashboardThemeRuntimeSnapshot,
  normalizeDashboardThemeSnapshot,
  normalizeDashboardVisualOverrides,
  resolveDashboardThemeSnapshot,
} from '../../packages/schemas/src/dashboard-theme';
export {
  deriveDashboardComponentThemeRuntime,
  resolveDashboardComponentSurface,
  resolveDashboardThemeRuntime,
  themesForDashboardLayout,
  type DashboardComponentSurface,
  type DashboardThemeRuntime,
} from './dashboardThemeRuntime';
export type {
  DashboardRenderTokens,
  DashboardTokenLayer,
  DashboardVisualOverrides,
} from '../../packages/schemas/src/dashboard-theme';

export type DashboardThemeDefinition = CanonicalDashboardThemeDefinition & {
  palette: string[];
  canvas: CanonicalDashboardThemeDefinition['canvas'];
  panel: DashboardRenderTokens['panel'];
  component: { backgroundColor: string; borderColor: string; borderRadius: number; boxShadow: string };
  text: DashboardRenderTokens['text'];
  chart: {
    axisColor: string;
    splitLineColor: string;
    showGridLines: boolean;
    roundedBars: boolean;
    barRadius: number;
    bar: DashboardRenderTokens['chart']['bar'];
    line: DashboardRenderTokens['chart']['line'];
    label: DashboardRenderTokens['chart']['label'];
    legend: DashboardRenderTokens['chart']['legend'];
    tooltipBackground: string;
    tooltipText: string;
  };
  table: DashboardRenderTokens['table'];
  gauge: DashboardRenderTokens['gauge'];
  metric: DashboardRenderTokens['metric'];
};

type DashboardThemeConfig = {
  canvasStyle?: Record<string, unknown>;
  components?: Array<Record<string, unknown>>;
  [key: string]: unknown;
};

function legacyAdapter(theme: CanonicalDashboardThemeDefinition): DashboardThemeDefinition {
  const preserveLegacyHex = (value: string) => theme.id === 'soft-signal' ? value : value.toLowerCase();
  return {
    ...theme,
    palette: theme.tokens.chart.palette.map(preserveLegacyHex),
    canvas: {
      backgroundColor: preserveLegacyHex(theme.canvas.backgroundColor),
      backgroundImage: theme.canvas.backgroundImage,
      backgroundFit: theme.canvas.backgroundFit,
      backgroundPosition: theme.canvas.backgroundPosition,
      backgroundOverlay: theme.canvas.backgroundOverlay,
    },
    panel: {
      material: theme.tokens.panel.material,
      radius: theme.tokens.panel.radius,
      shadow: theme.tokens.panel.shadow,
      innerBorder: preserveLegacyHex(theme.tokens.panel.innerBorder),
      titleColor: preserveLegacyHex(theme.tokens.panel.titleColor),
    },
    component: {
      backgroundColor: preserveLegacyHex(theme.tokens.surface.component),
      borderColor: preserveLegacyHex(theme.tokens.panel.innerBorder || theme.tokens.border.subtle),
      borderRadius: theme.tokens.panel.radius,
      boxShadow: theme.tokens.panel.shadow,
    },
    text: {
      primary: preserveLegacyHex(theme.tokens.text.primary),
      secondary: preserveLegacyHex(theme.tokens.text.secondary),
      muted: preserveLegacyHex(theme.tokens.text.muted),
    },
    chart: {
      axisColor: preserveLegacyHex(theme.tokens.chart.axis),
      splitLineColor: preserveLegacyHex(theme.tokens.chart.grid),
      showGridLines: theme.id !== 'bright-simple',
      roundedBars: theme.tokens.chart.barRadius > 0,
      barRadius: theme.tokens.chart.barRadius,
      bar: theme.tokens.chart.bar,
      line: theme.tokens.chart.line,
      label: theme.tokens.chart.label,
      legend: theme.tokens.chart.legend,
      tooltipBackground: preserveLegacyHex(theme.tokens.tooltip.background),
      tooltipText: preserveLegacyHex(theme.tokens.tooltip.text),
    },
    table: {
      headerBackground: preserveLegacyHex(theme.tokens.table.headerBackground),
      rowBackground: preserveLegacyHex(theme.tokens.table.rowBackground),
      zebraBackground: preserveLegacyHex(theme.tokens.table.zebraBackground),
      border: preserveLegacyHex(theme.tokens.table.border),
    },
    gauge: {
      track: preserveLegacyHex(theme.tokens.gauge.track),
      progress: theme.tokens.gauge.progress.map(preserveLegacyHex),
      pointer: preserveLegacyHex(theme.tokens.gauge.pointer),
    },
    metric: {
      itemGap: theme.tokens.metric.itemGap,
      divider: preserveLegacyHex(theme.tokens.metric.divider),
      unitRatio: theme.tokens.metric.unitRatio,
      valueColor: preserveLegacyHex(theme.tokens.metric.valueColor),
      labelColor: preserveLegacyHex(theme.tokens.metric.labelColor),
    },
  };
}

export const DASHBOARD_THEMES: readonly DashboardThemeDefinition[] = DASHBOARD_THEME_REGISTRY.map(legacyAdapter);

export function getDashboardTheme(themeId?: string | null): DashboardThemeDefinition {
  return DASHBOARD_THEMES.find((theme) => theme.id === themeId) ?? DASHBOARD_THEMES[0];
}

function renderTokenLayoutMode(input: {
  layoutMode?: DashboardLayoutMode;
  themeId?: string | null;
  themeSnapshot?: unknown;
}): DashboardLayoutMode {
  if (input.layoutMode) return input.layoutMode;
  const snapshotId = input.themeSnapshot && typeof input.themeSnapshot === 'object'
    ? String(
        (input.themeSnapshot as { id?: unknown }).id
        || (
          (input.themeSnapshot as { tokens?: { id?: unknown } }).tokens
          && (input.themeSnapshot as { tokens?: { id?: unknown } }).tokens?.id
        )
        || '',
      )
    : '';
  const requestedThemeId = String(input.themeId || snapshotId).trim();
  return requestedThemeId === 'commerce-command-dark' ? 'commandScreen' : 'business';
}

export function resolveDashboardRenderTokens(input: {
  layoutMode?: DashboardLayoutMode;
  themeId?: string | null;
  themeSnapshot?: unknown;
  analysisDefaults?: DashboardTokenLayer;
  dashboardOverrides?: DashboardVisualOverrides | null;
  semanticState?: {
    text?: Partial<DashboardRenderTokens['text']>;
    state?: Partial<DashboardRenderTokens['state']>;
    surface?: Partial<Pick<DashboardRenderTokens['surface'], 'tint'>>;
  };
}): DashboardRenderTokens & {
  component: { background: string; border: string; borderWidth: number; radius: number; shadow: string };
} {
  const runtime = resolveDashboardThemeRuntime({
    layoutMode: renderTokenLayoutMode(input),
    themeId: input.themeId,
    themeSnapshot: input.themeSnapshot,
    analysisDefaults: input.analysisDefaults,
    dashboardOverrides: input.dashboardOverrides,
  });
  const base = structuredClone(runtime.tokens);
  if (input.semanticState?.text) Object.assign(base.text, input.semanticState.text);
  if (input.semanticState?.state) Object.assign(base.state, input.semanticState.state);
  if (input.semanticState?.surface) Object.assign(base.surface, input.semanticState.surface);
  return {
    ...base,
    component: {
      background: runtime.component.background,
      border: runtime.component.border,
      borderWidth: runtime.component.borderWidth,
      radius: runtime.component.radius,
      shadow: runtime.component.shadow,
    },
  };
}

export function applyDashboardTheme<T extends DashboardThemeConfig>(input: T, themeId?: string | null): T {
  const selectedTheme = getDashboardTheme(themeId);
  const result = structuredClone(input) as T;
  const {
    backgroundFit: _backgroundFit,
    backgroundPosition: _backgroundPosition,
    backgroundImageHeight: _backgroundImageHeight,
    backgroundOverlay: _backgroundOverlay,
    ...canvasStyle
  } = (result.canvasStyle || {}) as Record<string, unknown>;
  result.canvasStyle = {
    ...canvasStyle,
    backgroundColor: selectedTheme.canvas.backgroundColor,
    backgroundImage: selectedTheme.canvas.backgroundImage ?? null,
    backgroundFit: selectedTheme.canvas.backgroundFit,
    backgroundPosition: selectedTheme.canvas.backgroundPosition,
    backgroundOverlay: selectedTheme.canvas.backgroundOverlay,
    themeId: selectedTheme.id,
    themeVersion: selectedTheme.version,
  };
  return result;
}

export function migrateLegacyDashboardVisuals<T>(input: T): T {
  return structuredClone(input);
}
