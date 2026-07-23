export {
  normalizeDashboardCanvasStyleForLayout,
  resolveDashboardLayoutMode,
  resolveDashboardLayoutThemeId,
} from '../../packages/schemas/src/dashboard-theme';
export type { DashboardLayoutMode } from '../../packages/schemas/src/dashboard-sync';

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
  const canvasWidth = Number.isFinite(input.canvasWidth) && input.canvasWidth > 0 ? input.canvasWidth : 1920;
  const viewportWidth = Number.isFinite(input.viewportWidth) && input.viewportWidth > 0 ? input.viewportWidth : canvasWidth;
  const horizontalPadding = Math.max(0, Number(input.horizontalPadding || 0));
  const widthScale = (viewportWidth - horizontalPadding) / canvasWidth;
  const hasHeight = Number.isFinite(input.canvasHeight) && Number(input.canvasHeight) > 0
    && Number.isFinite(input.viewportHeight) && Number(input.viewportHeight) > 0;
  const heightScale = hasHeight
    ? (Number(input.viewportHeight) - Math.max(0, Number(input.verticalPadding || 0))) / Number(input.canvasHeight)
    : 1;
  return Math.min(1, Math.max(0.1, Math.min(widthScale, heightScale)));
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
