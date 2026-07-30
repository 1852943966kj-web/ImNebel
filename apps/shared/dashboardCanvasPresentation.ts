import {
  resolveDashboardContentBounds,
  resolveDashboardReadingViewport,
  type DashboardRect,
} from './dashboardReadingViewport';

export type DashboardCanvasLayoutMode = 'canvas' | 'adaptive';
export type DashboardCanvasFraming = 'authored' | 'optimize';

export type DashboardCanvasStyleLike = {
  width?: number | null;
  height?: number | null;
  grid?: number | null;
  backgroundColor?: string | null;
  backgroundImage?: string | null;
  backgroundFit?: 'cover' | 'contain' | 'fill' | string | null;
  backgroundPosition?: string | null;
  backgroundImageHeight?: number | null;
  backgroundOverlay?: string | null;
  [key: string]: unknown;
};

export type DashboardComponentFrameLike = {
  x?: number | null;
  y?: number | null;
  sizeX?: number | null;
  sizeY?: number | null;
};

export type DashboardComponentLike = DashboardComponentFrameLike & {
  id?: string | number | null;
  componentCode?: string | number | null;
  innerType?: string | null;
  style?: {
    opacity?: number | null;
    color?: string | null;
    [key: string]: unknown;
  } | null;
  [key: string]: unknown;
};

export type DashboardCanvasViewport = {
  width?: number | null;
  height?: number | null;
};

export type DashboardCanvasFitScaleInput = {
  canvasWidth?: number | null;
  canvasHeight?: number | null;
  viewportWidth?: number | null;
  viewportHeight?: number | null;
  horizontalPadding?: number | null;
  verticalPadding?: number | null;
  minScale?: number | null;
  maxScale?: number | null;
};

export type DashboardCanvasPresentationInput<T extends DashboardComponentLike = DashboardComponentLike> = {
  canvasStyle: DashboardCanvasStyleLike;
  components: T[];
  viewport?: DashboardCanvasViewport | null;
  layoutMode?: DashboardCanvasLayoutMode;
  framing?: DashboardCanvasFraming;
  fitPadding?: number | null;
  horizontalPadding?: number | null;
  verticalPadding?: number | null;
  minScale?: number | null;
  maxScale?: number | null;
  scaleOverride?: number | null;
  textColor?: string | null;
};

export type DashboardCanvasPresentationWidget<T extends DashboardComponentLike = DashboardComponentLike> = {
  id: string;
  component: T;
  frame: {
    left: number;
    top: number;
    width: number;
    height: number;
  };
  style: Record<string, string | number>;
  runtimeContainer: {
    width: number;
    height: number;
    density: 'compact' | 'normal';
  };
  runtimePresentation: {
    enabled: true;
    renderScale: number;
    fontWeight: number;
  };
};

export type DashboardCanvasPresentation<T extends DashboardComponentLike = DashboardComponentLike> = {
  layoutMode: DashboardCanvasLayoutMode;
  framing: DashboardCanvasFraming;
  canvasWidth: number;
  canvasHeight: number;
  gridPx: number;
  scale: number;
  stageStyle: Record<string, string>;
  viewportStyle: Record<string, string>;
  canvasStyle: Record<string, string>;
  camera: {
    scale: number;
    scaleX: number;
    scaleY: number;
    offsetX: number;
    offsetY: number;
    logicalPadding: number;
    sourceBounds: DashboardRect;
  };
  widgets: Array<DashboardCanvasPresentationWidget<T>>;
};

const DEFAULT_CANVAS_WIDTH = 1920;
const DEFAULT_CANVAS_HEIGHT = 1080;
const DEFAULT_GRID = 10;
const DEFAULT_MIN_SCALE = 0.1;
const DEFAULT_MAX_SCALE = 1;
const DEFAULT_WIDGET_SIZE_X = 18;
const DEFAULT_WIDGET_SIZE_Y = 12;

function finitePositive(value: unknown, fallback: number): number {
  const next = Number(value);
  return Number.isFinite(next) && next > 0 ? next : fallback;
}

function finiteNonNegative(value: unknown, fallback: number): number {
  const next = Number(value);
  return Number.isFinite(next) && next >= 0 ? next : fallback;
}

function clamp(value: number, min: number, max: number): number {
  const lower = Math.min(min, max);
  const upper = Math.max(min, max);
  return Math.min(upper, Math.max(lower, value));
}

function normalizeScaleBounds(input: Pick<DashboardCanvasFitScaleInput, 'minScale' | 'maxScale'>) {
  const minScale = finitePositive(input.minScale, DEFAULT_MIN_SCALE);
  const maxScale = finitePositive(input.maxScale, DEFAULT_MAX_SCALE);
  return {
    minScale: Math.min(minScale, maxScale),
    maxScale: Math.max(minScale, maxScale),
  };
}

export function resolveDashboardCanvasFitScale(input: DashboardCanvasFitScaleInput): number {
  const canvasWidth = finitePositive(input.canvasWidth, DEFAULT_CANVAS_WIDTH);
  const canvasHeight = finitePositive(input.canvasHeight, DEFAULT_CANVAS_HEIGHT);
  const viewportWidth = finitePositive(input.viewportWidth, canvasWidth);
  const viewportHeight = finitePositive(input.viewportHeight, canvasHeight);
  const horizontalPadding = finiteNonNegative(input.horizontalPadding, 0);
  const verticalPadding = finiteNonNegative(input.verticalPadding, 0);
  const availableWidth = Math.max(1, viewportWidth - horizontalPadding);
  const availableHeight = Math.max(1, viewportHeight - verticalPadding);
  const { minScale, maxScale } = normalizeScaleBounds(input);
  return clamp(Math.min(availableWidth / canvasWidth, availableHeight / canvasHeight), minScale, maxScale);
}

function normalizeComponentId(component: DashboardComponentLike, index: number): string {
  const id = String(component.id ?? component.componentCode ?? '').trim();
  return id || `component-${index + 1}`;
}

export function resolveDashboardComponentFrame(
  component: DashboardComponentFrameLike,
  grid: unknown,
): { left: number; top: number; width: number; height: number } {
  const gridPx = finitePositive(grid, DEFAULT_GRID) * 2;
  return {
    left: finiteNonNegative(component.x, 0) * gridPx,
    top: finiteNonNegative(component.y, 0) * gridPx,
    width: finitePositive(component.sizeX, DEFAULT_WIDGET_SIZE_X) * gridPx,
    height: finitePositive(component.sizeY, DEFAULT_WIDGET_SIZE_Y) * gridPx,
  };
}

function resolveWidget<T extends DashboardComponentLike>(
  component: T,
  index: number,
  grid: number,
): DashboardCanvasPresentationWidget<T> {
  const frame = resolveDashboardComponentFrame(component, grid);
  const { left, top, width, height } = frame;
  const opacity = Number(component.style?.opacity);
  const color = String(component.style?.color || '').trim();
  return {
    id: normalizeComponentId(component, index),
    component,
    frame,
    style: {
      left: `${left}px`,
      top: `${top}px`,
      width: `${width}px`,
      height: `${height}px`,
      opacity: Number.isFinite(opacity) ? opacity : 1,
      ...(color ? { color } : {}),
    },
    runtimeContainer: {
      width,
      height,
      density: 'normal',
    },
    runtimePresentation: {
      enabled: true,
      renderScale: 1,
      fontWeight: 650,
    },
  };
}

export function resolveDashboardCanvasPresentation<T extends DashboardComponentLike>(
  input: DashboardCanvasPresentationInput<T>,
): DashboardCanvasPresentation<T> {
  const canvasWidth = finitePositive(input.canvasStyle?.width, DEFAULT_CANVAS_WIDTH);
  const canvasHeight = finitePositive(input.canvasStyle?.height, DEFAULT_CANVAS_HEIGHT);
  const grid = finitePositive(input.canvasStyle?.grid, DEFAULT_GRID);
  const gridPx = grid * 2;
  const fitPadding = finiteNonNegative(input.fitPadding, 0);
  const horizontalPadding = input.horizontalPadding ?? fitPadding;
  const verticalPadding = input.verticalPadding ?? fitPadding;
  const { minScale, maxScale } = normalizeScaleBounds(input);
  const widgets = (Array.isArray(input.components) ? input.components : [])
    .map((component, index) => resolveWidget(component, index, grid));
  const framing: DashboardCanvasFraming = input.framing === 'optimize' ? 'optimize' : 'authored';
  const override = Number(input.scaleOverride);
  const authoredScale = Number.isFinite(override) && override > 0
    ? clamp(override, minScale, maxScale)
    : resolveDashboardCanvasFitScale({
      canvasWidth,
      canvasHeight,
      viewportWidth: input.viewport?.width,
      viewportHeight: input.viewport?.height,
      horizontalPadding,
      verticalPadding,
      minScale,
      maxScale,
    });
  const readingCamera = framing === 'optimize'
    ? resolveDashboardReadingViewport({
        canvas: { width: canvasWidth, height: canvasHeight },
        contentBounds: resolveDashboardContentBounds(
          widgets.map((widget) => ({
            x: widget.frame.left,
            y: widget.frame.top,
            width: widget.frame.width,
            height: widget.frame.height,
          })),
          { width: canvasWidth, height: canvasHeight },
        ),
        viewport: {
          width: finitePositive(input.viewport?.width, canvasWidth),
          height: finitePositive(input.viewport?.height, canvasHeight),
        },
        logicalPadding: fitPadding,
      })
    : null;
  const scale = readingCamera?.scale ?? authoredScale;
  const offsetX = readingCamera?.offsetX ?? 0;
  const offsetY = readingCamera?.offsetY ?? 0;
  const sourceBounds = readingCamera?.sourceBounds
    ?? { x: 0, y: 0, width: canvasWidth, height: canvasHeight };
  const textColor = String(input.textColor || '').trim() || 'inherit';
  const stageStyle = {
    width: `${Math.round(canvasWidth * scale)}px`,
    height: `${Math.round(canvasHeight * scale)}px`,
  };
  const viewportStyle = framing === 'optimize'
    ? { width: '100%', height: '100%', overflow: 'hidden', color: textColor }
    : { ...stageStyle, overflow: 'hidden', color: textColor };
  return {
    layoutMode: input.layoutMode === 'adaptive' ? 'adaptive' : 'canvas',
    framing,
    canvasWidth,
    canvasHeight,
    gridPx,
    scale,
    stageStyle,
    viewportStyle,
    canvasStyle: {
      width: `${canvasWidth}px`,
      height: `${canvasHeight}px`,
      transform: `translate(${offsetX}px, ${offsetY}px) scale(${scale})`,
      transformOrigin: 'top left',
      color: textColor,
    },
    camera: {
      scale,
      scaleX: scale,
      scaleY: scale,
      offsetX,
      offsetY,
      logicalPadding: framing === 'optimize' ? fitPadding : 0,
      sourceBounds,
    },
    widgets,
  };
}
