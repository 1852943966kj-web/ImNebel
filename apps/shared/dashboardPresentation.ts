export type PortalPresentationCanvas = {
  width?: number;
  height?: number;
  grid?: number;
};

export type PortalPresentationViewport = {
  width: number;
  height: number;
};

export type PortalPresentationChrome = {
  headerHeight?: number;
  pageSwitcherHeight?: number;
};

export type PortalPresentationLayoutInput = {
  canvas: PortalPresentationCanvas;
  viewport: PortalPresentationViewport;
  chrome?: PortalPresentationChrome;
};

export type PortalPresentationLayout = {
  mode: 'presentation';
  canvasWidth: number;
  canvasHeight: number;
  stageWidth: number;
  stageHeight: number;
  scale: number;
  usesCanvasFrame: false;
  stageClass: string;
  canvasClass: string;
  workbenchStyle: Record<string, string>;
  canvasStyle: Record<string, string>;
};

export type AdaptiveDashboardComponentInput = {
  id?: string;
  componentId?: string;
  componentCode?: string;
  innerType?: string;
  componentType?: string;
  x?: number;
  y?: number;
  sizeX?: number;
  sizeY?: number;
  viewConfig?: { chartType?: string };
};

export type AdaptiveDashboardLayoutInput = {
  components: AdaptiveDashboardComponentInput[];
  viewport: PortalPresentationViewport;
};

export type AdaptiveDashboardLayoutItem = {
  id: string;
  order: number;
  row: number;
  columnSpan: number;
  widthTier: 'quarter' | 'third' | 'half' | 'twoThirds' | 'full';
  heightTier: 'compact' | 'standard' | 'tall';
  minHeight: number;
  source: { x: number; y: number; sizeX: number; sizeY: number };
  fallbackReason?: string;
};

export type AdaptiveDashboardLayout = {
  mode: 'adaptive-reading';
  columns: 4 | 8 | 12;
  gap: 16;
  pagePadding: 24;
  items: AdaptiveDashboardLayoutItem[];
};

export type PortalWidgetInput = {
  component: {
    id?: string;
    innerType?: string;
    label?: string;
    title?: string;
    x?: number;
    y?: number;
    sizeX?: number;
    sizeY?: number;
    style?: {
      opacity?: number;
      borderStyle?: string;
      color?: string;
    };
  };
  canvas: { grid?: number };
  tokens: {
    component: {
      background: string;
      border: string;
      borderWidth: number;
      radius: number;
      shadow: string;
    };
    text: {
      primary: string;
      secondary?: string;
    };
    surface?: {
      plot?: string;
    };
  };
};

export type PortalWidgetChrome = {
  className: string;
  style: Record<string, string | number>;
};

export type PortalFilterChipInput = {
  filters?: Array<{
    id: string;
    label: string;
    value: unknown;
  }>;
  interactions?: Array<{
    id: string;
    label: string;
  }>;
};

export type PortalFilterChip = {
  id: string;
  kind: 'filter' | 'interaction';
  label: string;
  displayValue: string;
  clearable: true;
};

const DEFAULT_CANVAS_WIDTH = 1920;
const DEFAULT_CANVAS_HEIGHT = 1080;
const DEFAULT_GRID = 10;
const MIN_PRESENTATION_SCALE = 0.5;
const MAX_PRESENTATION_SCALE = 1.45;
const STAGE_PADDING = 0;
const ADAPTIVE_ROW_TOLERANCE = 2;

type NormalizedAdaptiveComponent = {
  id: string;
  sourceIndex: number;
  kind: string;
  metric: boolean;
  source: { x: number; y: number; sizeX: number; sizeY: number };
  fallbackReason?: string;
};

function finitePositive(value: unknown, fallback: number) {
  const next = Number(value);
  return Number.isFinite(next) && next > 0 ? next : fallback;
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function finiteCoordinate(value: unknown, fallback: number) {
  const next = Number(value);
  return Number.isFinite(next) && next >= 0 ? next : fallback;
}

function adaptiveColumns(width: unknown): 4 | 8 | 12 {
  const viewportWidth = finitePositive(width, 1440);
  if (viewportWidth >= 1280) return 12;
  if (viewportWidth >= 768) return 8;
  return 4;
}

function normalizeAdaptiveComponents(
  components: AdaptiveDashboardComponentInput[],
): NormalizedAdaptiveComponent[] {
  const supportedKinds = new Set(['canvas', 'chart', 'filter', 'group', 'metriccard', 'picture', 'text']);
  return components.map((component, sourceIndex) => {
    const rawId = String(component.id || component.componentCode || component.componentId || '').trim();
    const kind = String(component.innerType || component.componentType || '').trim().toLowerCase();
    const x = finiteCoordinate(component.x, 0);
    const y = finiteCoordinate(component.y, sourceIndex * 3);
    const sizeX = finitePositive(component.sizeX, 18);
    const sizeY = finitePositive(component.sizeY, 12);
    const fallbackReasons = [
      rawId ? '' : 'missing-id',
      Number.isFinite(Number(component.x)) && Number(component.x) >= 0 ? '' : 'invalid-x',
      Number.isFinite(Number(component.y)) && Number(component.y) >= 0 ? '' : 'invalid-y',
      Number.isFinite(Number(component.sizeX)) && Number(component.sizeX) > 0 ? '' : 'invalid-width',
      Number.isFinite(Number(component.sizeY)) && Number(component.sizeY) > 0 ? '' : 'invalid-height',
      supportedKinds.has(kind) ? '' : 'unknown-component',
    ].filter(Boolean);
    const chartType = String(component.viewConfig?.chartType || '').trim().toLowerCase();
    return {
      id: rawId || `component-${sourceIndex + 1}`,
      sourceIndex,
      kind,
      metric: kind === 'metriccard' || chartType === 'metriccard',
      source: { x, y, sizeX, sizeY },
      fallbackReason: fallbackReasons.length ? fallbackReasons.join(',') : undefined,
    };
  }).sort((left, right) => (
    left.source.y - right.source.y ||
    left.source.x - right.source.x ||
    left.sourceIndex - right.sourceIndex ||
    left.id.localeCompare(right.id)
  ));
}

function groupAdaptiveRows(items: NormalizedAdaptiveComponent[]) {
  const groups: Array<{ anchorY: number; items: NormalizedAdaptiveComponent[] }> = [];
  items.forEach((item) => {
    const current = groups[groups.length - 1];
    if (!current || Math.abs(item.source.y - current.anchorY) > ADAPTIVE_ROW_TOLERANCE) {
      groups.push({ anchorY: item.source.y, items: [item] });
      return;
    }
    current.items.push(item);
  });
  groups.forEach((group) => group.items.sort((left, right) => (
    left.source.x - right.source.x ||
    left.sourceIndex - right.sourceIndex ||
    left.id.localeCompare(right.id)
  )));
  return groups;
}

function desktopSpans(items: NormalizedAdaptiveComponent[]): number[] {
  if (items.length <= 1) return [12];
  if (items.length === 2) {
    const [first, second] = items.map((item) => item.source.sizeX);
    if (first >= second * 1.5) return [8, 4];
    if (second >= first * 1.5) return [4, 8];
    return [6, 6];
  }
  if (items.length === 3) {
    const widths = items.map((item) => item.source.sizeX);
    const dominantIndex = widths.findIndex((width, index) => {
      const others = widths.filter((_, otherIndex) => otherIndex !== index);
      return width >= ((others[0] + others[1]) / 2) * 1.75;
    });
    return dominantIndex >= 0
      ? widths.map((_, index) => index === dominantIndex ? 6 : 3)
      : [4, 4, 4];
  }
  return items.map(() => 3);
}

function widthTier(columnSpan: number, columns: 4 | 8 | 12): AdaptiveDashboardLayoutItem['widthTier'] {
  const ratio = columnSpan / columns;
  if (ratio <= 0.25) return 'quarter';
  if (ratio <= 1 / 3) return 'third';
  if (ratio <= 0.5) return 'half';
  if (ratio <= 2 / 3) return 'twoThirds';
  return 'full';
}

function heightPresentation(sizeY: number): Pick<AdaptiveDashboardLayoutItem, 'heightTier' | 'minHeight'> {
  if (sizeY <= 10) return { heightTier: 'compact', minHeight: 160 };
  if (sizeY <= 18) return { heightTier: 'standard', minHeight: 300 };
  return { heightTier: 'tall', minHeight: 420 };
}

function layoutItem(
  item: NormalizedAdaptiveComponent,
  order: number,
  row: number,
  columnSpan: number,
  columns: 4 | 8 | 12,
): AdaptiveDashboardLayoutItem {
  return {
    id: item.id,
    order,
    row,
    columnSpan,
    widthTier: widthTier(columnSpan, columns),
    ...heightPresentation(item.source.sizeY),
    source: item.source,
    ...(item.fallbackReason ? { fallbackReason: item.fallbackReason } : {}),
  };
}

function desktopAdaptiveItems(
  groups: Array<{ anchorY: number; items: NormalizedAdaptiveComponent[] }>,
): AdaptiveDashboardLayoutItem[] {
  const result: AdaptiveDashboardLayoutItem[] = [];
  let row = 0;
  const appendChunk = (chunk: NormalizedAdaptiveComponent[]) => {
    if (!chunk.length) return;
    const spans = desktopSpans(chunk);
    chunk.forEach((item, index) => result.push(layoutItem(item, result.length, row, spans[index], 12)));
    row += 1;
  };
  groups.forEach((group) => {
    let chunk: NormalizedAdaptiveComponent[] = [];
    group.items.forEach((item) => {
      if (item.fallbackReason) {
        appendChunk(chunk);
        chunk = [];
        appendChunk([item]);
        return;
      }
      chunk.push(item);
      if (chunk.length === 4) {
        appendChunk(chunk);
        chunk = [];
      }
    });
    appendChunk(chunk);
  });
  return result;
}

function responsiveAdaptiveItems(
  items: NormalizedAdaptiveComponent[],
  columns: 4 | 8,
): AdaptiveDashboardLayoutItem[] {
  const result: AdaptiveDashboardLayoutItem[] = [];
  let row = 0;
  let usedColumns = 0;
  items.forEach((item) => {
    const span = columns === 4
      ? 4
      : item.metric && !item.fallbackReason
        ? 4
        : 8;
    if (usedColumns > 0 && usedColumns + span > columns) {
      row += 1;
      usedColumns = 0;
    }
    result.push(layoutItem(item, result.length, row, span, columns));
    usedColumns += span;
    if (usedColumns >= columns) {
      row += 1;
      usedColumns = 0;
    }
  });
  return result;
}

export function resolveAdaptiveDashboardItemWidth(
  layout: Pick<AdaptiveDashboardLayout, 'columns' | 'gap' | 'pagePadding'>,
  item: Pick<AdaptiveDashboardLayoutItem, 'columnSpan'>,
  viewportWidth: number,
): number {
  const columns = Math.max(1, Number(layout.columns) || 1);
  const gap = Math.max(0, Number(layout.gap) || 0);
  const padding = Math.max(0, Number(layout.pagePadding) || 0);
  const span = Math.min(columns, Math.max(1, Number(item.columnSpan) || 1));
  const contentWidth = Math.max(1, finitePositive(viewportWidth, 1) - padding * 2);
  const columnWidth = Math.max(0, (contentWidth - gap * (columns - 1)) / columns);
  return Math.max(1, columnWidth * span + gap * (span - 1));
}

export function resolveAdaptiveDashboardLayout(
  input: AdaptiveDashboardLayoutInput,
): AdaptiveDashboardLayout {
  const columns = adaptiveColumns(input.viewport.width);
  const groups = groupAdaptiveRows(
    normalizeAdaptiveComponents(Array.isArray(input.components) ? input.components : []),
  );
  const items = groups.flatMap((group) => group.items);
  return {
    mode: 'adaptive-reading',
    columns,
    gap: 16,
    pagePadding: 24,
    items: columns === 12 ? desktopAdaptiveItems(groups) : responsiveAdaptiveItems(items, columns),
  };
}

export function resolvePortalPresentationLayout(
  input: PortalPresentationLayoutInput,
): PortalPresentationLayout {
  const canvasWidth = finitePositive(input.canvas.width, DEFAULT_CANVAS_WIDTH);
  const canvasHeight = finitePositive(input.canvas.height, DEFAULT_CANVAS_HEIGHT);
  const headerHeight = finitePositive(input.chrome?.headerHeight, 0);
  const pageSwitcherHeight = finitePositive(input.chrome?.pageSwitcherHeight, 0);
  const stageWidth = Math.max(320, Math.floor(input.viewport.width));
  const stageHeight = Math.max(260, Math.floor(input.viewport.height - headerHeight - pageSwitcherHeight));
  const availableWidth = Math.max(320, stageWidth - STAGE_PADDING * 2);
  const scale = clamp(
    availableWidth / canvasWidth,
    MIN_PRESENTATION_SCALE,
    MAX_PRESENTATION_SCALE,
  );

  return {
    mode: 'presentation',
    canvasWidth,
    canvasHeight,
    stageWidth,
    stageHeight,
    scale,
    usesCanvasFrame: false,
    stageClass: 'portal-presentation-stage',
    canvasClass: 'portal-presentation-canvas',
    workbenchStyle: {
      width: `${Math.round(canvasWidth * scale)}px`,
      height: `${Math.round(canvasHeight * scale)}px`,
    },
    canvasStyle: {
      width: `${canvasWidth}px`,
      height: `${canvasHeight}px`,
      transform: `scale(${scale})`,
      transformOrigin: 'top left',
    },
  };
}

export function resolvePortalWidgetChrome(input: PortalWidgetInput): PortalWidgetChrome {
  const grid = finitePositive(input.canvas.grid, DEFAULT_GRID);
  const px = grid * 2;
  const component = input.component;
  const tokens = input.tokens;
  const kindClass = component.innerType ? `portal-widget-card--${component.innerType}` : 'portal-widget-card--unknown';

  return {
    className: `portal-widget-card ${kindClass}`,
    style: {
      left: `${finitePositive(component.x, 0) * px}px`,
      top: `${finitePositive(component.y, 0) * px}px`,
      width: `${finitePositive(component.sizeX, 18) * px}px`,
      height: `${finitePositive(component.sizeY, 12) * px}px`,
      opacity: component.style?.opacity ?? 1,
      borderRadius: `${tokens.component.radius}px`,
      border: `${tokens.component.borderWidth}px ${component.style?.borderStyle ?? 'solid'} ${tokens.component.border}`,
      backgroundColor: tokens.component.background,
      color: component.style?.color || tokens.text.primary,
      boxShadow: tokens.component.shadow,
      '--portal-widget-title-color': tokens.text.primary,
      '--portal-widget-subtitle-color': tokens.text.secondary || tokens.text.primary,
      '--portal-widget-plot-surface': tokens.surface?.plot || 'transparent',
    },
  };
}

function isEmptyValue(value: unknown): boolean {
  return value === undefined
    || value === null
    || value === ''
    || (Array.isArray(value) && value.every(isEmptyValue));
}

function displayFilterValue(value: unknown): string {
  if (Array.isArray(value)) {
    return value.map((item) => String(item ?? '').trim()).filter(Boolean).join(' ~ ');
  }
  return String(value ?? '').trim();
}

export function resolvePortalFilterChips(input: PortalFilterChipInput): PortalFilterChip[] {
  const filterChips = (input.filters || [])
    .filter((filter) => !isEmptyValue(filter.value))
    .map((filter): PortalFilterChip => ({
      id: filter.id,
      kind: 'filter',
      label: filter.label,
      displayValue: displayFilterValue(filter.value),
      clearable: true,
    }));

  const interactionChips = (input.interactions || [])
    .filter((interaction) => interaction.label.trim())
    .map((interaction): PortalFilterChip => ({
      id: interaction.id,
      kind: 'interaction',
      label: '联动',
      displayValue: interaction.label.trim(),
      clearable: true,
    }));

  return [...filterChips, ...interactionChips];
}
