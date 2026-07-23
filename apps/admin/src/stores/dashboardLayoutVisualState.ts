import type {
  CanvasStyle,
  DashboardLayoutMode,
  DashboardLayoutVisualState,
  DashboardLayoutVisualStates,
} from '@/types/dashboard-center';
import { deepCopy } from './utils';

export const DEFAULT_LAYOUT_THEME_IDS: Record<DashboardLayoutMode, string> = {
  commandScreen: 'commerce-command-dark',
  business: 'business-management-light',
};

export function captureDashboardLayoutVisualState(
  style: CanvasStyle,
  fallbackThemeId = DEFAULT_LAYOUT_THEME_IDS[style.layoutMode || 'commandScreen'],
): DashboardLayoutVisualState {
  return {
    themeId: String(style.themeId || fallbackThemeId),
    themeVersion: Number(style.themeVersion) || 1,
    backgroundColor: style.backgroundColor,
    backgroundImage: style.backgroundImage ?? null,
    backgroundFit: style.backgroundFit,
    backgroundPosition: style.backgroundPosition,
    backgroundImageHeight: style.backgroundImageHeight,
    backgroundOverlay: style.backgroundOverlay,
    dashboardVisualOverrides: deepCopy(style.dashboardVisualOverrides),
  };
}

export function rememberDashboardLayoutVisualState(
  style: CanvasStyle,
): DashboardLayoutVisualStates {
  const mode = style.layoutMode || 'commandScreen';
  return {
    ...(deepCopy(style.layoutVisualStates) || {}),
    [mode]: captureDashboardLayoutVisualState(style),
  };
}

export function applyDashboardLayoutVisualState(
  style: CanvasStyle,
  mode: DashboardLayoutMode,
  state: DashboardLayoutVisualState,
  allStates: DashboardLayoutVisualStates,
): CanvasStyle {
  return {
    ...style,
    ...deepCopy(state),
    layoutMode: mode,
    layoutVisualStates: deepCopy(allStates),
  };
}
