import type { DashboardLayoutMode } from './dashboard-sync.js';

export type DashboardThemeCanvas = {
  backgroundColor: string;
  backgroundImage: string | null;
  backgroundFit: 'cover' | 'contain' | 'fill';
  backgroundPosition: string;
  backgroundOverlay: string | null;
};

export type DashboardRenderTokens = {
  id: string;
  mode: 'light' | 'dark';
  version: number;
  font: {
    family: string;
    numericFamily: string;
    lineHeight: { compact: number; normal: number };
    weight: { regular: number; medium: number; metric: number };
  };
  canvas: { background: string; groupSurface: string };
  panel: {
    material: 'solid' | 'glass' | 'soft';
    radius: number;
    shadow: string;
    innerBorder: string;
    titleColor: string;
  };
  surface: { component: string; plot: 'transparent'; tint: string };
  text: { primary: string; secondary: string; muted: string };
  border: { subtle: string; divider: string };
  spacing: { compact: number; normal: number; roomy: number };
  metric: { itemGap: number; divider: string; unitRatio: number; valueColor: string; labelColor: string };
  chart: {
    axis: string;
    grid: string;
    palette: string[];
    barRadius: number;
    bar: {
      radius: number;
      maxWidth: number;
      fillMode: 'solid' | 'gradient' | 'glass';
      gradientStops: string[];
      glow: string;
    };
    line: {
      width: number;
      glow: string;
      areaOpacity: number;
      symbolSize: number;
    };
    label: {
      color: string;
      fontSize: number;
    };
    legend: {
      color: string;
      inactiveColor: string;
      itemWidth: number;
      itemHeight: number;
    };
  };
  table: {
    headerBackground: string;
    rowBackground: string;
    zebraBackground: string;
    border: string;
  };
  gauge: { track: string; progress: string[]; pointer: string };
  tooltip: { background: string; text: string; border: string };
  focus: { ring: string; width: number; offset: number };
  state: {
    accent: string;
    positive: string;
    warning: string;
    negative: string;
    selectedSurface: string;
    refreshingSurface: string;
    staleSurface: string;
    invalidSurface: string;
    skeleton: string;
    skeletonHighlight: string;
  };
};

type NullablePartial<T> = { [Key in keyof T]?: T[Key] | null };

export type DashboardTokenLayer = {
  font?: Partial<DashboardRenderTokens['font']>;
  canvas?: Partial<DashboardRenderTokens['canvas']>;
  panel?: Partial<DashboardRenderTokens['panel']>;
  surface?: Partial<DashboardRenderTokens['surface']>;
  text?: Partial<DashboardRenderTokens['text']>;
  border?: Partial<DashboardRenderTokens['border']>;
  spacing?: Partial<DashboardRenderTokens['spacing']>;
  metric?: Partial<DashboardRenderTokens['metric']>;
  chart?: Partial<DashboardRenderTokens['chart']>;
  table?: Partial<DashboardRenderTokens['table']>;
  gauge?: Partial<DashboardRenderTokens['gauge']>;
  state?: Partial<DashboardRenderTokens['state']>;
  tooltip?: Partial<DashboardRenderTokens['tooltip']>;
  focus?: Partial<DashboardRenderTokens['focus']>;
};

export type DashboardVisualOverrides = {
  component?: NullablePartial<{
    background: string;
    border: string;
    borderWidth: number;
    radius: number;
    shadow: string;
  }>;
  seriesColorOverrides?: Record<string, string | null>;
  showGridLines?: boolean | null;
  roundedBars?: boolean | null;
  barRadius?: number | null;
  titleOverride?: string | null;
  /** @deprecated Legacy stored override compatibility only. Runtime roles are inferred internally. */
  themeRole?: 'hero' | 'panel' | 'compact' | 'table' | 'metric';
  layoutVariant?: DashboardLayoutMode;
  layoutSlot?: string | null;
  layoutGeometryCustomized?: boolean;
  layoutGeometries?: Partial<Record<DashboardLayoutMode, {
    x: number;
    y: number;
    sizeX: number;
    sizeY: number;
  }>>;
};

export type DashboardThemeRuntimeSnapshot = {
  id: string;
  version: number;
  mode: 'light' | 'dark';
  layoutMode: DashboardLayoutMode;
  canvas: DashboardThemeCanvas;
  tokens: DashboardRenderTokens;
  component: {
    background: string;
    border: string;
    borderWidth: number;
    radius: number;
    shadow: string;
  };
  fingerprint: string;
};

export type DashboardThemeDefinition = {
  id: string;
  name: string;
  mode: 'light' | 'dark';
  version: number;
  compatibleLayoutModes: DashboardLayoutMode[];
  canvas: DashboardThemeCanvas;
  tokens: DashboardRenderTokens;
};

export const DEFAULT_NEW_DASHBOARD_THEME_ID = 'platform-operations-light' as const;
export const COMMAND_SCREEN_DASHBOARD_THEME_ID = 'commerce-command-dark' as const;
export const BUSINESS_DASHBOARD_THEME_ID = 'business-management-light' as const;
export const BUSINESS_MIST_DASHBOARD_THEME_ID = 'business-mist-light' as const;

const LEGACY_LAYOUT_THEME_IDS = new Set<string>(['', 'clean-light', 'platform-operations-light']);
const RESERVED_LAYOUT_THEME_IDS = new Set<string>([
  COMMAND_SCREEN_DASHBOARD_THEME_ID,
  BUSINESS_DASHBOARD_THEME_ID,
  BUSINESS_MIST_DASHBOARD_THEME_ID,
]);
const LAYOUT_THEME_CANVAS = {
  commandScreen: {
    themeId: COMMAND_SCREEN_DASHBOARD_THEME_ID,
    themeVersion: 1,
    backgroundColor: '#031B31',
    backgroundImage: '/dashboard-templates/backgrounds/tmall-command-screen.webp',
    backgroundFit: 'cover',
    backgroundPosition: 'center',
    backgroundOverlay: null,
  },
  business: {
    themeId: BUSINESS_DASHBOARD_THEME_ID,
    themeVersion: 1,
    backgroundColor: '#FFFFFF',
    backgroundImage: null,
    backgroundFit: 'cover',
    backgroundPosition: 'center',
    backgroundOverlay: null,
  },
} as const;

export function resolveDashboardLayoutMode(input: { layoutMode?: unknown } | null | undefined): DashboardLayoutMode {
  return input?.layoutMode === 'business' ? 'business' : 'commandScreen';
}

export function resolveDashboardLayoutThemeId(
  input: { layoutMode?: unknown; themeId?: unknown } | null | undefined,
): string {
  const currentThemeId = String(input?.themeId || '').trim();
  const layoutMode = resolveDashboardLayoutMode(input);
  const layoutThemeId = LAYOUT_THEME_CANVAS[layoutMode].themeId;
  if (!currentThemeId || LEGACY_LAYOUT_THEME_IDS.has(currentThemeId)) return layoutThemeId;
  const registeredTheme = DASHBOARD_THEME_REGISTRY.find((theme) => theme.id === currentThemeId);
  if (registeredTheme) {
    return registeredTheme.compatibleLayoutModes.includes(layoutMode) ? currentThemeId : layoutThemeId;
  }
  if (RESERVED_LAYOUT_THEME_IDS.has(currentThemeId)) return layoutThemeId;
  return layoutThemeId;
}

export function normalizeDashboardCanvasStyleForLayout<T extends object>(
  rawCanvasStyle: T | null | undefined,
): T & {
  layoutMode: DashboardLayoutMode;
  themeId: string;
  themeVersion: number;
  backgroundColor: string;
  backgroundImage: string | null;
} {
  const source = { ...(rawCanvasStyle || {}) } as T & Record<string, unknown>;
  const layoutMode = resolveDashboardLayoutMode(source);
  const themeId = resolveDashboardLayoutThemeId(source);
  const layoutCanvas = Object.values(LAYOUT_THEME_CANVAS).find((item) => item.themeId === themeId);
  const sourceThemeId = String(source.themeId || '').trim();
  const sourceTheme = DASHBOARD_THEME_REGISTRY.find((theme) => theme.id === sourceThemeId);
  const resolvedTheme = DASHBOARD_THEME_REGISTRY.find((theme) => theme.id === themeId);
  const resolvedCanvas = layoutCanvas || resolvedTheme?.canvas || LAYOUT_THEME_CANVAS[layoutMode];
  const sourceForLayout = { ...source } as Record<string, unknown>;
  const sourceThemeBelongsToDifferentLayout = Boolean(
    sourceTheme && !sourceTheme.compatibleLayoutModes.includes(layoutMode),
  );
  if (sourceThemeBelongsToDifferentLayout) {
    for (const key of [
      'backgroundColor',
      'backgroundImage',
      'backgroundFit',
      'backgroundPosition',
      'backgroundImageHeight',
      'backgroundOverlay',
    ]) delete sourceForLayout[key];
  }
  const normalized = {
    ...resolvedCanvas,
    ...sourceForLayout,
    layoutMode,
    themeId,
    themeVersion: sourceThemeId === themeId && Number(source.themeVersion) > 0
      ? Number(source.themeVersion)
      : Number(layoutCanvas?.themeVersion || 1),
  } as unknown as T & Record<string, unknown> & {
    layoutMode: DashboardLayoutMode;
    themeId: string;
    themeVersion: number;
    backgroundColor: string;
    backgroundImage: string | null;
  };
  normalized.backgroundColor = String(normalized.backgroundColor || '').trim()
    || resolvedCanvas.backgroundColor
    || LAYOUT_THEME_CANVAS[layoutMode].backgroundColor;
  if (normalized.backgroundImage !== null && typeof normalized.backgroundImage !== 'string') {
    normalized.backgroundImage = resolvedCanvas.backgroundImage ?? null;
  }
  return normalized;
}

const FONT_FAMILY = 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';

const SAFE_TOKENS: DashboardRenderTokens = {
  id: 'clean-light',
  mode: 'light',
  version: 1,
  font: {
    family: FONT_FAMILY,
    numericFamily: FONT_FAMILY,
    lineHeight: { compact: 1.2, normal: 1.4 },
    weight: { regular: 400, medium: 500, metric: 700 },
  },
  canvas: { background: '#F4F7FB', groupSurface: '#EEF3F8' },
  panel: {
    material: 'solid',
    radius: 8,
    shadow: '0 8px 24px rgba(30, 52, 85, 0.06)',
    innerBorder: '#E7EBF2',
    titleColor: '#162033',
  },
  surface: { component: '#FFFFFF', plot: 'transparent', tint: '#F7F9FC' },
  text: { primary: '#162033', secondary: '#526078', muted: '#7A8799' },
  border: { subtle: '#E7EBF2', divider: '#EDF0F5' },
  spacing: { compact: 12, normal: 20, roomy: 24 },
  metric: { itemGap: 12, divider: '#EDF0F5', unitRatio: 0.44, valueColor: '#162033', labelColor: '#526078' },
  chart: {
    axis: '#D7DDE8',
    grid: '#E9EDF3',
    palette: ['#2F6BFF', '#16A085', '#F5A524', '#8B5CF6', '#EF5B78', '#32A9C7'],
    barRadius: 4,
    bar: {
      radius: 4,
      maxWidth: 44,
      fillMode: 'gradient',
      gradientStops: ['#2F6BFF', '#8FB0FF'],
      glow: 'rgba(47, 107, 255, 0.18)',
    },
    line: { width: 2, glow: 'rgba(47, 107, 255, 0.18)', areaOpacity: 0.12, symbolSize: 5 },
    label: { color: '#526078', fontSize: 11 },
    legend: { color: '#526078', inactiveColor: '#A0AABD', itemWidth: 12, itemHeight: 8 },
  },
  table: {
    headerBackground: '#F7F9FC',
    rowBackground: '#FFFFFF',
    zebraBackground: '#F8FAFD',
    border: '#EDF0F5',
  },
  gauge: { track: '#E9EDF3', progress: ['#2F6BFF', '#F5A524', '#EF5B78'], pointer: '#2F6BFF' },
  tooltip: { background: '#172033', text: '#FFFFFF', border: '#172033' },
  focus: { ring: '#2F6BFF', width: 2, offset: 2 },
  state: {
    accent: '#2F6BFF',
    positive: '#16845B',
    warning: '#A85A10',
    negative: '#B43F46',
    selectedSurface: '#EAF0FF',
    refreshingSurface: '#EEF4FF',
    staleSurface: '#FFF5E8',
    invalidSurface: '#FDECEE',
    skeleton: '#E7ECF3',
    skeletonHighlight: '#F6F8FB',
  },
};

const SOFT_SIGNAL_TOKENS: DashboardRenderTokens = {
  id: 'soft-signal',
  mode: 'light',
  version: 1,
  font: {
    family: FONT_FAMILY,
    numericFamily: FONT_FAMILY,
    lineHeight: { compact: 1.2, normal: 1.4 },
    weight: { regular: 400, medium: 500, metric: 700 },
  },
  canvas: { background: '#F2F7F5', groupSurface: '#EAF3EF' },
  panel: {
    material: 'soft',
    radius: 8,
    shadow: '0 10px 28px rgba(34, 112, 84, 0.06)',
    innerBorder: '#DDE9E4',
    titleColor: '#18352E',
  },
  surface: { component: '#FBFDFC', plot: 'transparent', tint: '#F0F7F3' },
  text: { primary: '#18352E', secondary: '#596E67', muted: '#5D726B' },
  border: { subtle: '#DDE9E4', divider: '#E6EFEB' },
  spacing: { compact: 12, normal: 20, roomy: 24 },
  metric: { itemGap: 12, divider: '#E6EFEB', unitRatio: 0.44, valueColor: '#18352E', labelColor: '#596E67' },
  chart: {
    axis: '#BFD0CA',
    grid: '#E5EFEB',
    palette: ['#4D87C7', '#4FA27A', '#D9A441', '#D06F62', '#8D78B8', '#49A7AE'],
    barRadius: 6,
    bar: {
      radius: 6,
      maxWidth: 42,
      fillMode: 'gradient',
      gradientStops: ['#4D87C7', '#87B6DA'],
      glow: 'rgba(77, 135, 199, 0.16)',
    },
    line: { width: 2, glow: 'rgba(79, 162, 122, 0.2)', areaOpacity: 0.12, symbolSize: 5 },
    label: { color: '#596E67', fontSize: 11 },
    legend: { color: '#596E67', inactiveColor: '#9BAEA7', itemWidth: 12, itemHeight: 8 },
  },
  table: {
    headerBackground: '#F0F7F3',
    rowBackground: '#FBFDFC',
    zebraBackground: '#F5FAF8',
    border: '#E6EFEB',
  },
  gauge: { track: '#E5EFEB', progress: ['#4FA27A', '#D9A441', '#D06F62'], pointer: '#4D87C7' },
  tooltip: { background: '#F8FCFA', text: '#18352E', border: '#DDE9E4' },
  focus: { ring: '#1D7652', width: 2, offset: 2 },
  state: {
    accent: '#1D7652',
    positive: '#1D7652',
    warning: '#A85A10',
    negative: '#B43F46',
    selectedSurface: '#E4F2EC',
    refreshingSurface: '#EDF7F3',
    staleSurface: '#FFF5E8',
    invalidSurface: '#FDECEE',
    skeleton: '#E7F0EC',
    skeletonHighlight: '#F5FAF8',
  },
};

const PLATFORM_OPERATIONS_TOKENS: DashboardRenderTokens = {
  id: 'platform-operations-light',
  mode: 'light',
  version: 1,
  font: {
    family: FONT_FAMILY,
    numericFamily: FONT_FAMILY,
    lineHeight: { compact: 1.2, normal: 1.4 },
    weight: { regular: 400, medium: 500, metric: 700 },
  },
  canvas: { background: '#F2F6FD', groupSurface: '#EAF1FB' },
  panel: {
    material: 'soft',
    radius: 6,
    shadow: 'none',
    innerBorder: '#E2E9F5',
    titleColor: '#102647',
  },
  surface: { component: '#FFFFFF', plot: 'transparent', tint: '#F7FAFF' },
  text: { primary: '#102647', secondary: '#61718B', muted: '#8C99AD' },
  border: { subtle: '#E2E9F5', divider: '#DCE6F5' },
  spacing: { compact: 12, normal: 20, roomy: 24 },
  metric: { itemGap: 12, divider: '#E2E9F5', unitRatio: 0.44, valueColor: '#102647', labelColor: '#61718B' },
  chart: {
    axis: '#C4CFDE',
    grid: '#E8EDF5',
    palette: ['#7799EA', '#516CB6', '#55B9B3', '#8FD0D5', '#F2AB45', '#E85A62'],
    barRadius: 6,
    bar: {
      radius: 6,
      maxWidth: 40,
      fillMode: 'gradient',
      gradientStops: ['#7799EA', '#B8C9F7'],
      glow: 'rgba(81, 108, 182, 0.16)',
    },
    line: { width: 2, glow: 'rgba(85, 185, 179, 0.18)', areaOpacity: 0.1, symbolSize: 5 },
    label: { color: '#61718B', fontSize: 11 },
    legend: { color: '#61718B', inactiveColor: '#A1AEC1', itemWidth: 12, itemHeight: 8 },
  },
  table: {
    headerBackground: '#F7FAFF',
    rowBackground: '#FFFFFF',
    zebraBackground: '#F8FAFD',
    border: '#DCE6F5',
  },
  gauge: { track: '#E8EDF5', progress: ['#516CB6', '#F2AB45', '#E85A62'], pointer: '#516CB6' },
  tooltip: { background: '#FFFFFF', text: '#102647', border: '#E2E9F5' },
  focus: { ring: '#516CB6', width: 2, offset: 2 },
  state: {
    accent: '#516CB6',
    positive: '#26B77A',
    warning: '#F2B800',
    negative: '#E85A62',
    selectedSurface: '#E8EEFD',
    refreshingSurface: '#EEF4FE',
    staleSurface: '#FFF7DF',
    invalidSurface: '#FDEBED',
    skeleton: '#E6ECF5',
    skeletonHighlight: '#F8FAFD',
  },
};

const BUSINESS_MIST_TOKENS: DashboardRenderTokens = {
  id: 'business-mist-light',
  mode: 'light',
  version: 1,
  font: {
    family: FONT_FAMILY,
    numericFamily: FONT_FAMILY,
    lineHeight: { compact: 1.2, normal: 1.4 },
    weight: { regular: 400, medium: 500, metric: 700 },
  },
  canvas: { background: '#EFF8FB', groupSurface: '#E8F8F8' },
  panel: {
    material: 'soft',
    radius: 8,
    shadow: '0 14px 34px rgba(43, 93, 121, 0.10)',
    innerBorder: 'rgba(80, 160, 188, 0.22)',
    titleColor: '#14314A',
  },
  surface: { component: 'rgba(255, 255, 255, 0.82)', plot: 'transparent', tint: 'rgba(236, 249, 252, 0.86)' },
  text: { primary: '#14314A', secondary: '#385064', muted: '#385064' },
  border: { subtle: 'rgba(80, 160, 188, 0.22)', divider: 'rgba(121, 169, 190, 0.16)' },
  spacing: { compact: 12, normal: 20, roomy: 24 },
  metric: { itemGap: 12, divider: 'rgba(121, 169, 190, 0.14)', unitRatio: 0.44, valueColor: '#14314A', labelColor: '#385064' },
  chart: {
    axis: 'rgba(121, 169, 190, 0.44)',
    grid: 'rgba(121, 169, 190, 0.16)',
    palette: ['#5EA8F8', '#24B7A6', '#F0B357', '#E87383', '#8BCFF7', '#7BDBCE'],
    barRadius: 5,
    bar: {
      radius: 5,
      maxWidth: 34,
      fillMode: 'solid',
      gradientStops: ['#8BCFF7', '#5EA8F8'],
      glow: 'transparent',
    },
    line: { width: 2, glow: 'transparent', areaOpacity: 0.05, symbolSize: 5 },
    label: { color: '#14314A', fontSize: 11 },
    legend: { color: '#14314A', inactiveColor: '#385064', itemWidth: 12, itemHeight: 8 },
  },
  table: {
    headerBackground: 'rgba(236, 249, 252, 0.9)',
    rowBackground: 'rgba(255, 255, 255, 0.78)',
    zebraBackground: 'rgba(245, 253, 252, 0.82)',
    border: 'rgba(121, 169, 190, 0.16)',
  },
  gauge: { track: 'rgba(121, 169, 190, 0.16)', progress: ['#2D7FF9', '#18B8A6', '#F5A342'], pointer: '#2D7FF9' },
  tooltip: { background: '#14314A', text: '#FFFFFF', border: '#14314A' },
  focus: { ring: '#10BDB5', width: 2, offset: 2 },
  state: {
    accent: '#10BDB5',
    positive: '#075E46',
    warning: '#6F4300',
    negative: '#8A2838',
    selectedSurface: 'rgba(221, 255, 252, 0.78)',
    refreshingSurface: 'rgba(217, 255, 251, 0.64)',
    staleSurface: 'rgba(255, 246, 229, 0.78)',
    invalidSurface: '#FDECEE',
    skeleton: 'rgba(121, 169, 190, 0.16)',
    skeletonHighlight: 'rgba(255, 255, 255, 0.74)',
  },
};

const BUSINESS_MANAGEMENT_TOKENS: DashboardRenderTokens = {
  ...structuredClone(BUSINESS_MIST_TOKENS),
  id: 'business-management-light',
  canvas: { background: '#FFFFFF', groupSurface: '#F5F7FA' },
  panel: {
    material: 'solid',
    radius: 8,
    shadow: '0 8px 24px rgba(23, 50, 74, 0.06)',
    innerBorder: '#DDE5EC',
    titleColor: '#17324A',
  },
  surface: { component: '#FFFFFF', plot: 'transparent', tint: '#F7F9FB' },
  text: { primary: '#17324A', secondary: '#5D7082', muted: '#8B99A6' },
  border: { subtle: '#DDE5EC', divider: '#E8EDF2' },
  metric: { itemGap: 12, divider: '#E8EDF2', unitRatio: 0.44, valueColor: '#17324A', labelColor: '#5D7082' },
  chart: {
    ...structuredClone(BUSINESS_MIST_TOKENS.chart),
    axis: '#C5D0DA',
    grid: '#E8EDF2',
    palette: ['#4F8FBD', '#3C9A86', '#D1A04A', '#7587C4', '#C66B74', '#63A7BA'],
    bar: {
      ...structuredClone(BUSINESS_MIST_TOKENS.chart.bar),
      fillMode: 'solid',
      gradientStops: ['#8FB9D5', '#4F8FBD'],
      glow: 'transparent',
    },
    line: { width: 2, glow: 'transparent', areaOpacity: 0.05, symbolSize: 5 },
    label: { color: '#17324A', fontSize: 11 },
    legend: { color: '#5D7082', inactiveColor: '#A4AFB9', itemWidth: 12, itemHeight: 8 },
  },
  table: {
    headerBackground: '#F5F7FA',
    rowBackground: '#FFFFFF',
    zebraBackground: '#F8FAFC',
    border: '#E8EDF2',
  },
  gauge: { track: '#E8EDF2', progress: ['#2F6B9A', '#238675', '#C38A2E'], pointer: '#2F6B9A' },
  tooltip: { background: '#17324A', text: '#FFFFFF', border: '#17324A' },
  focus: { ring: '#2F6B9A', width: 2, offset: 2 },
  state: {
    accent: '#2F6B9A',
    positive: '#238675',
    warning: '#A96616',
    negative: '#B94A58',
    selectedSurface: '#EAF2F8',
    refreshingSurface: '#EEF5F8',
    staleSurface: '#FFF5E8',
    invalidSurface: '#FDECEE',
    skeleton: '#E7EDF2',
    skeletonHighlight: '#F6F8FA',
  },
};

const COMMERCE_COMMAND_TOKENS: DashboardRenderTokens = {
  id: 'commerce-command-dark',
  mode: 'dark',
  version: 1,
  font: {
    family: FONT_FAMILY,
    numericFamily: FONT_FAMILY,
    lineHeight: { compact: 1.2, normal: 1.4 },
    weight: { regular: 400, medium: 500, metric: 700 },
  },
  canvas: { background: '#043056', groupSurface: '#063F67' },
  panel: {
    material: 'glass',
    radius: 8,
    shadow: '0 0 34px rgba(89, 190, 255, 0.28) inset, 0 0 22px rgba(78, 193, 255, 0.20)',
    innerBorder: 'rgba(125, 237, 247, 0.40)',
    titleColor: '#F2FBFF',
  },
  surface: { component: 'rgba(3, 70, 103, 0.68)', plot: 'transparent', tint: 'rgba(3, 63, 96, 0.86)' },
  text: { primary: '#F2FBFF', secondary: 'rgba(210, 236, 255, 0.82)', muted: 'rgba(210, 236, 255, 0.58)' },
  border: { subtle: 'rgba(125, 237, 247, 0.40)', divider: 'rgba(148, 238, 255, 0.18)' },
  spacing: { compact: 10, normal: 16, roomy: 22 },
  metric: { itemGap: 10, divider: 'rgba(148, 238, 255, 0.18)', unitRatio: 0.44, valueColor: '#F2FBFF', labelColor: 'rgba(210, 236, 255, 0.82)' },
  chart: {
    axis: 'rgba(148, 238, 255, 0.42)',
    grid: 'rgba(148, 238, 255, 0.18)',
    palette: ['#4DB5FF', '#32E0C4', '#FFD075', '#FF6A7A', '#7CF4FF', '#8F6DFF'],
    barRadius: 4,
    bar: {
      radius: 8,
      maxWidth: 26,
      fillMode: 'gradient',
      gradientStops: ['#7CF4FF', '#1687DE'],
      glow: 'rgba(124, 244, 255, 0.34)',
    },
    line: { width: 3, glow: 'rgba(50, 224, 196, 0.34)', areaOpacity: 0.18, symbolSize: 7 },
    label: { color: 'rgba(210, 236, 255, 0.82)', fontSize: 12 },
    legend: { color: 'rgba(210, 236, 255, 0.82)', inactiveColor: 'rgba(210, 236, 255, 0.42)', itemWidth: 14, itemHeight: 8 },
  },
  table: {
    headerBackground: 'rgba(124, 244, 255, 0.12)',
    rowBackground: 'rgba(3, 70, 103, 0.52)',
    zebraBackground: 'rgba(3, 63, 96, 0.58)',
    border: 'rgba(148, 238, 255, 0.18)',
  },
  gauge: { track: 'rgba(148, 238, 255, 0.16)', progress: ['#4DB5FF', '#32E0C4', '#FFD075'], pointer: '#F2FBFF' },
  tooltip: { background: '#031D38', text: '#F2FBFF', border: 'rgba(125, 237, 247, 0.40)' },
  focus: { ring: '#7CF4FF', width: 2, offset: 2 },
  state: {
    accent: '#7CF4FF',
    positive: '#32E0C4',
    warning: '#FFD075',
    negative: '#FF6A7A',
    selectedSurface: 'rgba(124, 244, 255, 0.18)',
    refreshingSurface: 'rgba(124, 244, 255, 0.12)',
    staleSurface: 'rgba(255, 208, 117, 0.14)',
    invalidSurface: 'rgba(255, 106, 122, 0.16)',
    skeleton: 'rgba(210, 236, 255, 0.14)',
    skeletonHighlight: 'rgba(210, 236, 255, 0.26)',
  },
};

type LegacyThemeSeed = {
  id: string;
  name: string;
  mode: 'light' | 'dark';
  palette: string[];
  canvas: string;
  component: string;
  border: string;
  text: DashboardRenderTokens['text'];
  axis?: string;
  grid?: string;
  radius?: number;
  shadow?: string;
  tooltip?: string;
};

const LEGACY_SEEDS: LegacyThemeSeed[] = [
  { id: 'clean-light', name: '默认亮白', mode: 'light', palette: ['#2F6BFF', '#16A085', '#F5A524', '#8B5CF6', '#EF5B78', '#32A9C7'], canvas: '#F4F7FB', component: '#FFFFFF', border: '#E7EBF2', text: { primary: '#162033', secondary: '#526078', muted: '#8A96A8' }, radius: 12, shadow: '0 8px 24px rgba(30, 52, 85, 0.06)' },
  { id: 'fresh-multicolor', name: '清新多彩', mode: 'light', palette: ['#30A46C', '#4C8BF5', '#FFB020', '#EF6461', '#8E6BD8', '#2AB7CA'], canvas: '#F2F8F6', component: '#FFFFFF', border: '#DCEEE7', text: { primary: '#18352E', secondary: '#557169', muted: '#8AA198' }, grid: '#E2EFE9', radius: 16, shadow: '0 10px 28px rgba(34, 112, 84, 0.08)' },
  { id: 'calm-bluegray', name: '冷静蓝灰', mode: 'light', palette: ['#4C6FFF', '#6F91B8', '#55A6A6', '#9A7EC7', '#D28A6F', '#8291A8'], canvas: '#EDF1F6', component: '#F9FBFD', border: '#D6DEEA', text: { primary: '#25344A', secondary: '#607087', muted: '#91A0B3' }, axis: '#C8D2DF', grid: '#E0E6EE', radius: 10, shadow: '0 6px 20px rgba(47, 65, 91, 0.07)' },
  { id: 'bright-simple', name: '简洁明快', mode: 'light', palette: ['#1677FF', '#00B96B', '#FA8C16', '#F04455', '#13A8A8', '#7C5CFF'], canvas: '#FFFFFF', component: '#FFFFFF', border: '#EDF0F4', text: { primary: '#111827', secondary: '#4B5563', muted: '#9CA3AF' }, grid: '#EEF1F5', radius: 8, shadow: 'none' },
  { id: 'classic-elegant', name: '古典高雅', mode: 'light', palette: ['#8A5D3B', '#2F6F68', '#B78B45', '#765D8F', '#A65454', '#667A55'], canvas: '#F3EFE7', component: '#FCFAF5', border: '#DED5C7', text: { primary: '#3B3027', secondary: '#6D6157', muted: '#9B8E81' }, axis: '#C9BDAD', grid: '#E5DDD1', radius: 6, shadow: '0 8px 22px rgba(74, 56, 38, 0.08)' },
  { id: 'default-dark', name: '默认暗黑', mode: 'dark', palette: ['#5B8FF9', '#5AD8A6', '#F6BD16', '#E8684A', '#9270CA', '#6DC8EC'], canvas: '#0E1420', component: '#161F2F', border: '#263247', text: { primary: '#F1F5FB', secondary: '#B1BDD0', muted: '#718099' }, radius: 12, shadow: '0 12px 32px rgba(0, 0, 0, 0.28)' },
  { id: 'smart-data', name: '智慧数据', mode: 'dark', palette: ['#00D4FF', '#4F7CFF', '#00E59B', '#FFD166', '#FF6B8A', '#A981FF'], canvas: '#071421', component: '#0D2132', border: '#17435B', text: { primary: '#E8F9FF', secondary: '#9BC7D8', muted: '#5E8798' }, axis: '#31566B', grid: '#17364A', tooltip: '#06111D', radius: 10, shadow: '0 0 24px rgba(0, 183, 230, 0.12)' },
  { id: 'modern-business', name: '现代商务', mode: 'light', palette: ['#2457D6', '#2E8B78', '#D69C2F', '#6E63B6', '#C45761', '#4C88A8'], canvas: '#EEF2F7', component: '#FFFFFF', border: '#DCE3ED', text: { primary: '#18253A', secondary: '#52627A', muted: '#8996A8' }, axis: '#CBD4E1', grid: '#E5EAF1', radius: 10, shadow: '0 8px 24px rgba(27, 44, 74, 0.08)' },
  { id: 'soft-calm', name: '轻柔沉静', mode: 'light', palette: ['#7895B2', '#A0B9A5', '#C49A9A', '#B3A2C7', '#D1AC78', '#7FA9AD'], canvas: '#F3F2F0', component: '#FBFAF8', border: '#E5E1DC', text: { primary: '#3E4853', secondary: '#707983', muted: '#A0A7AD' }, axis: '#D4D5D4', grid: '#E8E7E4', radius: 18, shadow: '0 8px 26px rgba(69, 74, 80, 0.05)' },
  { id: 'amber-finance', name: '琥珀金融', mode: 'dark', palette: ['#F4B942', '#D98032', '#6CC4A1', '#67A6DF', '#D56A7A', '#A984D6'], canvas: '#17140F', component: '#242019', border: '#403624', text: { primary: '#FFF4DA', secondary: '#D5C39E', muted: '#8F8064' }, axis: '#5D5038', grid: '#3A3122', tooltip: '#120F0A', radius: 8, shadow: '0 12px 30px rgba(0, 0, 0, 0.3)' },
];

const UNSAFE_TOKEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function tokensFromSeed(seed: LegacyThemeSeed): DashboardRenderTokens {
  return {
    ...structuredClone(SAFE_TOKENS),
    id: seed.id,
    mode: seed.mode,
    canvas: { background: seed.canvas, groupSurface: seed.canvas },
    panel: {
      ...structuredClone(SAFE_TOKENS.panel),
      material: seed.mode === 'dark' ? 'glass' : 'solid',
      radius: seed.radius ?? SAFE_TOKENS.panel.radius,
      shadow: seed.shadow ?? SAFE_TOKENS.panel.shadow,
      innerBorder: seed.border,
      titleColor: seed.text.primary,
    },
    surface: { component: seed.component, plot: 'transparent', tint: seed.component },
    text: structuredClone(seed.text),
    border: { subtle: seed.border, divider: seed.grid ?? seed.border },
    metric: {
      ...SAFE_TOKENS.metric,
      divider: seed.grid ?? seed.border,
      valueColor: seed.text.primary,
      labelColor: seed.text.secondary,
    },
    chart: {
      ...structuredClone(SAFE_TOKENS.chart),
      axis: seed.axis ?? (seed.mode === 'dark' ? '#526079' : '#D7DDE8'),
      grid: seed.grid ?? (seed.mode === 'dark' ? '#263248' : '#E9EDF3'),
      palette: [...seed.palette],
      barRadius: 4,
      bar: {
        ...structuredClone(SAFE_TOKENS.chart.bar),
        radius: 4,
        gradientStops: seed.palette.slice(0, 2).length > 1 ? seed.palette.slice(0, 2) : [seed.palette[0], seed.palette[0]],
      },
      line: { ...structuredClone(SAFE_TOKENS.chart.line), glow: seed.mode === 'dark' ? 'rgba(91, 143, 249, 0.22)' : SAFE_TOKENS.chart.line.glow },
      label: { ...structuredClone(SAFE_TOKENS.chart.label), color: seed.text.secondary },
      legend: { ...structuredClone(SAFE_TOKENS.chart.legend), color: seed.text.secondary },
    },
    table: {
      headerBackground: seed.mode === 'dark' ? seed.border : seed.component,
      rowBackground: seed.component,
      zebraBackground: seed.mode === 'dark' ? seed.canvas : seed.canvas,
      border: seed.grid ?? seed.border,
    },
    gauge: {
      track: seed.grid ?? seed.border,
      progress: seed.palette.slice(0, 3).length >= 2 ? seed.palette.slice(0, 3) : [seed.palette[0], seed.palette[0]],
      pointer: seed.palette[0],
    },
    tooltip: { background: seed.tooltip ?? (seed.mode === 'dark' ? '#101827' : '#172033'), text: '#FFFFFF', border: seed.border },
  };
}

function themeCanvas(
  tokens: DashboardRenderTokens,
  overrides: Partial<DashboardThemeCanvas> = {},
): DashboardThemeCanvas {
  return {
    backgroundColor: tokens.canvas.background,
    backgroundImage: null,
    backgroundFit: 'cover',
    backgroundPosition: 'center',
    backgroundOverlay: null,
    ...overrides,
  };
}

function themeDefinition(input: Omit<DashboardThemeDefinition, 'canvas'> & {
  canvas?: Partial<DashboardThemeCanvas>;
}): DashboardThemeDefinition {
  return {
    ...input,
    compatibleLayoutModes: [...input.compatibleLayoutModes],
    canvas: themeCanvas(input.tokens, input.canvas),
  };
}

export const DASHBOARD_THEME_REGISTRY: readonly DashboardThemeDefinition[] = Object.freeze([
  ...LEGACY_SEEDS.map((seed) => themeDefinition({
    id: seed.id,
    name: seed.name,
    mode: seed.mode,
    version: 1,
    compatibleLayoutModes: ['business', 'commandScreen'],
    tokens: tokensFromSeed(seed),
  })),
  themeDefinition({ id: 'soft-signal', name: '柔雾运营', mode: 'light', version: 1, compatibleLayoutModes: ['business'], tokens: SOFT_SIGNAL_TOKENS }),
  themeDefinition({ id: 'platform-operations-light', name: '清透运营', mode: 'light', version: 1, compatibleLayoutModes: ['business'], tokens: PLATFORM_OPERATIONS_TOKENS }),
  themeDefinition({ id: 'business-management-light', name: '纯白业务', mode: 'light', version: 1, compatibleLayoutModes: ['business'], tokens: BUSINESS_MANAGEMENT_TOKENS }),
  themeDefinition({
    id: 'business-mist-light',
    name: '轻雾业务',
    mode: 'light',
    version: 1,
    compatibleLayoutModes: ['business'],
    canvas: {
      backgroundColor: '#F4FBFC',
      backgroundImage: '/dashboard-templates/backgrounds/business-mist-light.webp',
    },
    tokens: BUSINESS_MIST_TOKENS,
  }),
  themeDefinition({
    id: 'commerce-command-dark',
    name: '电商指挥',
    mode: 'dark',
    version: 1,
    compatibleLayoutModes: ['commandScreen'],
    canvas: {
      backgroundColor: '#031B31',
      backgroundImage: '/dashboard-templates/backgrounds/tmall-command-screen.webp',
    },
    tokens: COMMERCE_COMMAND_TOKENS,
  }),
]);

function normalizeHex(value: string): string {
  return /^#[0-9a-f]{6}$/i.test(value) ? value.toUpperCase() : value;
}

function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value as Record<string, unknown>)) deepFreeze(child);
  }
  return value;
}

function normalizeColorRecord<T extends Record<string, unknown>>(record: T): T {
  return Object.fromEntries(Object.entries(record).map(([key, value]) => [key, typeof value === 'string' ? normalizeHex(value) : value])) as T;
}

function cloneTokenValue<T>(value: T): T {
  if (Array.isArray(value)) return value.map((item) => cloneTokenValue(item)) as T;
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>)
      .filter(([key]) => !UNSAFE_TOKEN_KEYS.has(key))
      .map(([key, child]) => [key, cloneTokenValue(child)]),
  ) as T;
}

function isTokenObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

function getTheme(themeId?: string | null): DashboardThemeDefinition {
  return DASHBOARD_THEME_REGISTRY.find((theme) => theme.id === themeId) ?? DASHBOARD_THEME_REGISTRY[0];
}

function mergeTokenObject(target: Record<string, unknown>, layer: Record<string, unknown>): void {
  for (const [key, value] of Object.entries(layer)) {
    if (UNSAFE_TOKEN_KEYS.has(key)) continue;
    if (!Object.prototype.hasOwnProperty.call(target, key)) continue;
    if (value === undefined || value === null) continue;
    const current = target[key];
    if (
      isTokenObject(value) &&
      isTokenObject(current)
    ) {
      mergeTokenObject(current as Record<string, unknown>, value as Record<string, unknown>);
      continue;
    }
    target[key] = cloneTokenValue(value);
  }
}

function mergeTokenLayer(base: DashboardRenderTokens, layer?: DashboardTokenLayer): DashboardRenderTokens {
  if (!layer) return base;
  const next = cloneTokenValue(base);
  for (const key of ['font', 'canvas', 'panel', 'surface', 'text', 'border', 'spacing', 'metric', 'chart', 'table', 'gauge', 'state', 'tooltip', 'focus'] as const) {
    if (isTokenObject(layer[key])) mergeTokenObject(next[key] as Record<string, unknown>, layer[key] as Record<string, unknown>);
  }
  return next;
}

export function normalizeDashboardVisualOverrides(input: unknown): DashboardVisualOverrides {
  if (!input || typeof input !== 'object') return {};
  const source = input as Record<string, unknown>;
  const output: DashboardVisualOverrides = {};
  if (source.component && typeof source.component === 'object') {
    const componentSource = source.component as Record<string, unknown>;
    const component: NonNullable<DashboardVisualOverrides['component']> = {};
    for (const key of ['background', 'border', 'shadow'] as const) {
      const value = componentSource[key];
      if (value === null || typeof value === 'string') component[key] = value;
    }
    if (component.background) component.background = normalizeHex(component.background);
    if (component.border) component.border = normalizeHex(component.border);
    if (componentSource.borderWidth === null || typeof componentSource.borderWidth === 'number') component.borderWidth = componentSource.borderWidth === null ? null : Math.min(8, Math.max(0, componentSource.borderWidth));
    if (componentSource.radius === null || typeof componentSource.radius === 'number') component.radius = componentSource.radius === null ? null : Math.min(24, Math.max(0, componentSource.radius));
    if (Object.keys(component).length) output.component = component;
  }
  if (source.barRadius === null || typeof source.barRadius === 'number') output.barRadius = source.barRadius === null ? null : Math.min(6, Math.max(0, source.barRadius));
  for (const key of ['showGridLines', 'roundedBars'] as const) {
    if (source[key] === null || typeof source[key] === 'boolean') output[key] = source[key] as boolean | null;
  }
  if (source.titleOverride === null || typeof source.titleOverride === 'string') output.titleOverride = source.titleOverride as string | null;
  // Preserve legacy stored values without making them a runtime or new-write input.
  if (['hero', 'panel', 'compact', 'table', 'metric'].includes(String(source.themeRole || ''))) {
    output.themeRole = source.themeRole as DashboardVisualOverrides['themeRole'];
  }
  if (source.layoutVariant === 'business' || source.layoutVariant === 'commandScreen') {
    output.layoutVariant = source.layoutVariant;
  }
  if (source.layoutSlot === null || typeof source.layoutSlot === 'string') output.layoutSlot = source.layoutSlot as string | null;
  if (typeof source.layoutGeometryCustomized === 'boolean') {
    output.layoutGeometryCustomized = source.layoutGeometryCustomized;
  }
  if (source.layoutGeometries && typeof source.layoutGeometries === 'object') {
    const layoutGeometries: NonNullable<DashboardVisualOverrides['layoutGeometries']> = {};
    for (const mode of ['business', 'commandScreen'] as const) {
      const geometry = (source.layoutGeometries as Record<string, unknown>)[mode];
      if (!geometry || typeof geometry !== 'object' || Array.isArray(geometry)) continue;
      const rect = geometry as Record<string, unknown>;
      const { x, y, sizeX, sizeY } = rect;
      if (
        typeof x === 'number'
        && typeof y === 'number'
        && typeof sizeX === 'number'
        && typeof sizeY === 'number'
        && [x, y, sizeX, sizeY].every(Number.isFinite)
        && x >= 0
        && y >= 0
        && sizeX > 0
        && sizeY > 0
      ) {
        layoutGeometries[mode] = {
          x,
          y,
          sizeX,
          sizeY,
        };
      }
    }
    if (Object.keys(layoutGeometries).length > 0) output.layoutGeometries = layoutGeometries;
  }
  if (source.seriesColorOverrides && typeof source.seriesColorOverrides === 'object') {
    output.seriesColorOverrides = Object.fromEntries(Object.entries(source.seriesColorOverrides as Record<string, unknown>).flatMap(([key, value]) => value === null || typeof value === 'string' ? [[key, value === null ? null : normalizeHex(value)]] : []));
  }
  return output;
}

export function normalizeDashboardThemeSnapshot(input: unknown): DashboardRenderTokens {
  const source = input && typeof input === 'object' ? input as Partial<DashboardRenderTokens> : {};
  const merged = mergeTokenLayer(cloneTokenValue(SAFE_TOKENS), source as DashboardTokenLayer);
  if (!Array.isArray(merged.chart.palette)) merged.chart.palette = cloneTokenValue(SAFE_TOKENS.chart.palette);
  if (!isTokenObject(merged.chart.bar)) merged.chart.bar = cloneTokenValue(SAFE_TOKENS.chart.bar);
  if (!isTokenObject(merged.chart.line)) merged.chart.line = cloneTokenValue(SAFE_TOKENS.chart.line);
  if (!isTokenObject(merged.chart.label)) merged.chart.label = cloneTokenValue(SAFE_TOKENS.chart.label);
  if (!isTokenObject(merged.chart.legend)) merged.chart.legend = cloneTokenValue(SAFE_TOKENS.chart.legend);
  if (!Array.isArray(merged.gauge.progress)) merged.gauge.progress = cloneTokenValue(SAFE_TOKENS.gauge.progress);
  merged.id = typeof source.id === 'string' ? source.id : SAFE_TOKENS.id;
  merged.mode = source.mode === 'dark' ? 'dark' : 'light';
  merged.version = typeof source.version === 'number' ? source.version : 1;
  merged.surface.plot = 'transparent';
  merged.font.family = typeof merged.font.family === 'string' ? merged.font.family : FONT_FAMILY;
  merged.font.numericFamily = typeof merged.font.numericFamily === 'string' ? merged.font.numericFamily : FONT_FAMILY;
  const sourceChart = source.chart && typeof source.chart === 'object'
    ? source.chart as Partial<DashboardRenderTokens['chart']>
    : {};
  if (typeof sourceChart.barRadius === 'number' && !sourceChart.bar?.radius) {
    merged.chart.bar.radius = merged.chart.barRadius;
  }
  if (!Array.isArray(merged.chart.bar.gradientStops) || merged.chart.bar.gradientStops.length < 2) {
    const first = merged.chart.palette[0] ?? SAFE_TOKENS.chart.palette[0];
    const second = merged.chart.palette[1] ?? first;
    merged.chart.bar.gradientStops = [first, second];
  }
  if (!Array.isArray(merged.gauge.progress) || merged.gauge.progress.length < 2) {
    merged.gauge.progress = [
      merged.state.positive,
      merged.state.warning,
      merged.state.negative,
    ];
  }
  merged.canvas = normalizeColorRecord(merged.canvas);
  merged.panel = normalizeColorRecord(merged.panel);
  merged.surface = normalizeColorRecord(merged.surface);
  merged.text = normalizeColorRecord(merged.text);
  merged.border = normalizeColorRecord(merged.border);
  merged.metric = normalizeColorRecord(merged.metric);
  merged.chart = { ...normalizeColorRecord(merged.chart), palette: merged.chart.palette.map(normalizeHex) };
  merged.table = normalizeColorRecord(merged.table);
  merged.gauge = normalizeColorRecord(merged.gauge);
  merged.tooltip = normalizeColorRecord(merged.tooltip);
  merged.focus = normalizeColorRecord(merged.focus);
  merged.state = normalizeColorRecord(merged.state);
  return deepFreeze(merged);
}

export function resolveDashboardThemeSnapshot(input: {
  themeId?: string | null;
  themeSnapshot?: unknown;
  analysisDefaults?: DashboardTokenLayer;
  dashboardOverrides?: DashboardVisualOverrides | null;
}): DashboardRenderTokens {
  const analysisBase = mergeTokenLayer(cloneTokenValue(SAFE_TOKENS), input.analysisDefaults);
  const theme = getTheme(input.themeId);
  const snapshot = input.themeSnapshot ? normalizeDashboardThemeSnapshot(input.themeSnapshot) : null;
  const sourceTokens = snapshot?.id === theme.id ? snapshot : theme.tokens;
  const themed = mergeTokenLayer(analysisBase, sourceTokens);
  themed.id = sourceTokens.id;
  themed.mode = sourceTokens.mode;
  themed.version = sourceTokens.version;
  const overrides = normalizeDashboardVisualOverrides(input.dashboardOverrides);
  if (overrides.component?.background) themed.surface.component = overrides.component.background;
  if (overrides.component?.border) themed.panel.innerBorder = overrides.component.border;
  if (typeof overrides.component?.radius === 'number') themed.panel.radius = overrides.component.radius;
  if (typeof overrides.component?.shadow === 'string') themed.panel.shadow = overrides.component.shadow;
  if (typeof overrides.barRadius === 'number') {
    themed.chart.barRadius = overrides.barRadius;
    themed.chart.bar.radius = overrides.barRadius;
  }
  return normalizeDashboardThemeSnapshot(themed);
}

function stableProjection(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stableProjection);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.keys(value as Record<string, unknown>).sort().map((key) => [key, stableProjection((value as Record<string, unknown>)[key])]));
}

function sha256Hex(value: string): string {
  const bytes = new TextEncoder().encode(value);
  const bitLength = bytes.length * 8;
  const paddedLength = Math.ceil((bytes.length + 9) / 64) * 64;
  const message = new Uint8Array(paddedLength);
  message.set(bytes);
  message[bytes.length] = 0x80;
  const view = new DataView(message.buffer);
  view.setUint32(paddedLength - 4, bitLength >>> 0, false);
  view.setUint32(paddedLength - 8, Math.floor(bitLength / 0x1_0000_0000), false);

  const constants = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ]);
  const hash = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
  const words = new Uint32Array(64);
  const rotateRight = (word: number, bits: number) => (word >>> bits) | (word << (32 - bits));

  for (let offset = 0; offset < message.length; offset += 64) {
    for (let index = 0; index < 16; index += 1) words[index] = view.getUint32(offset + index * 4, false);
    for (let index = 16; index < 64; index += 1) {
      const first = words[index - 15];
      const second = words[index - 2];
      const sigma0 = rotateRight(first, 7) ^ rotateRight(first, 18) ^ (first >>> 3);
      const sigma1 = rotateRight(second, 17) ^ rotateRight(second, 19) ^ (second >>> 10);
      words[index] = (words[index - 16] + sigma0 + words[index - 7] + sigma1) >>> 0;
    }
    let [a, b, c, d, e, f, g, h] = hash;
    for (let index = 0; index < 64; index += 1) {
      const sum1 = rotateRight(e, 6) ^ rotateRight(e, 11) ^ rotateRight(e, 25);
      const choice = (e & f) ^ (~e & g);
      const temp1 = (h + sum1 + choice + constants[index] + words[index]) >>> 0;
      const sum0 = rotateRight(a, 2) ^ rotateRight(a, 13) ^ rotateRight(a, 22);
      const majority = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (sum0 + majority) >>> 0;
      h = g; g = f; f = e; e = (d + temp1) >>> 0; d = c; c = b; b = a; a = (temp1 + temp2) >>> 0;
    }
    hash[0] = (hash[0] + a) >>> 0;
    hash[1] = (hash[1] + b) >>> 0;
    hash[2] = (hash[2] + c) >>> 0;
    hash[3] = (hash[3] + d) >>> 0;
    hash[4] = (hash[4] + e) >>> 0;
    hash[5] = (hash[5] + f) >>> 0;
    hash[6] = (hash[6] + g) >>> 0;
    hash[7] = (hash[7] + h) >>> 0;
  }
  return Array.from(hash, (word) => word.toString(16).padStart(8, '0')).join('');
}

export function dashboardThemeFingerprint(snapshot: DashboardRenderTokens): string {
  return sha256Hex(JSON.stringify(stableProjection(normalizeDashboardThemeSnapshot(snapshot))));
}

export function dashboardThemeRuntimeFingerprint(
  runtime: Omit<DashboardThemeRuntimeSnapshot, 'fingerprint'> | DashboardThemeRuntimeSnapshot,
): string {
  const source = JSON.stringify({
    layoutMode: runtime.layoutMode,
    canvas: runtime.canvas,
    component: runtime.component,
    tokenFingerprint: dashboardThemeFingerprint(runtime.tokens),
  });
  let hash = 2166136261;
  for (let index = 0; index < source.length; index += 1) {
    hash ^= source.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return `dashboard-theme-runtime:${(hash >>> 0).toString(16).padStart(8, '0')}`;
}

export function isDashboardThemeRuntimeSnapshot(input: unknown): input is DashboardThemeRuntimeSnapshot {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return false;
  const source = input as Partial<DashboardThemeRuntimeSnapshot>;
  if (
    typeof source.id !== 'string'
    || typeof source.version !== 'number'
    || (source.mode !== 'light' && source.mode !== 'dark')
    || (source.layoutMode !== 'business' && source.layoutMode !== 'commandScreen')
    || !source.canvas
    || !source.tokens
    || !source.component
    || typeof source.fingerprint !== 'string'
  ) return false;
  return source.fingerprint === dashboardThemeRuntimeFingerprint(source as DashboardThemeRuntimeSnapshot);
}

export function getDashboardThemeChrome(themeId?: string | null): { radius: number; shadow: string } {
  const tokens = getTheme(themeId).tokens;
  return {
    radius: tokens.panel.radius,
    shadow: tokens.panel.shadow,
  };
}
