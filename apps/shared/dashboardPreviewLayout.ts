export {
  normalizeDashboardCanvasStyleForLayout,
  resolveDashboardLayoutMode,
  resolveDashboardLayoutThemeId,
} from '../../packages/schemas/src/dashboard-theme';
export type { DashboardLayoutMode } from '../../packages/schemas/src/dashboard-sync';
import { resolveDashboardCanvasFitScale } from './dashboardCanvasPresentation';

export type DashboardPreviewThemeMode = 'light' | 'dark';

type DashboardPreviewScaleInput = {
  canvasWidth: number;
  canvasHeight?: number;
  viewportWidth: number;
  viewportHeight?: number;
  horizontalPadding?: number;
  verticalPadding?: number;
};

const PREVIEW_CHROME = {
  light: {
    pageBackground: '#eef2f7',
    toolbarBackground: '#ffffff',
    toolbarText: '#1f2937',
    secondaryText: '#64748b',
    border: '#cbd5e1',
    chipBackground: 'rgba(255, 255, 255, 0.94)',
    chipText: '#0f766e',
    shadow: 'rgba(15, 23, 42, 0.14)',
  },
  dark: {
    pageBackground: '#182230',
    toolbarBackground: '#162033',
    toolbarText: '#f8fafc',
    secondaryText: '#cbd5e1',
    border: 'rgba(148, 163, 184, 0.28)',
    chipBackground: 'rgba(15, 23, 42, 0.86)',
    chipText: '#99f6e4',
    shadow: 'rgba(2, 6, 23, 0.3)',
  },
} as const;

export function resolveDashboardPreviewScale(input: DashboardPreviewScaleInput): number {
  return resolveDashboardCanvasFitScale({
    canvasWidth: input.canvasWidth,
    canvasHeight: input.canvasHeight,
    viewportWidth: input.viewportWidth,
    viewportHeight: input.viewportHeight,
    horizontalPadding: input.horizontalPadding,
    verticalPadding: input.verticalPadding,
    minScale: 0.1,
    maxScale: 1,
  });
}

export function resolveDashboardPreviewChrome(mode: DashboardPreviewThemeMode) {
  return PREVIEW_CHROME[mode];
}

export function resolveDashboardPreviewBackground(
  canvasBackground: string | null | undefined,
  mode: DashboardPreviewThemeMode,
): string {
  const background = String(canvasBackground || '').trim();
  return background || PREVIEW_CHROME[mode].pageBackground;
}
