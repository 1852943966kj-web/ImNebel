export type ComponentRect = {
  x: number;
  y: number;
  sizeX: number;
  sizeY: number;
};

export type ResizeDirection = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';

type PixelSize = {
  width: number;
  height: number;
};

export type ScreenRect = {
  left: number;
  top: number;
  width: number;
  height: number;
};

type ViewportSize = {
  width: number;
  height: number;
};

type PreviewPlacement = 'top' | 'right' | 'bottom' | 'left';

function positiveNumber(value: number, fallback: number): number {
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(Math.max(value, minimum), maximum);
}

function finiteNumber(value: number, fallback = 0): number {
  return Number.isFinite(value) ? value : fallback;
}

function normalizedScreenRect(rect: ScreenRect): ScreenRect {
  return {
    left: finiteNumber(rect.left),
    top: finiteNumber(rect.top),
    width: Math.max(0, finiteNumber(rect.width)),
    height: Math.max(0, finiteNumber(rect.height)),
  };
}

export function resolveTransformOverlayLayout(input: {
  componentRect: ScreenRect;
  viewport: ViewportSize;
  minimumInteractiveSize?: number;
  handleSize?: number;
  margin?: number;
}): {
  frame: ScreenRect;
  selection: ScreenRect;
  handles: Record<ResizeDirection, ScreenRect>;
} {
  const selection = normalizedScreenRect(input.componentRect);
  const viewportWidth = positiveNumber(input.viewport.width, 1);
  const viewportHeight = positiveNumber(input.viewport.height, 1);
  const margin = Math.max(0, finiteNumber(input.margin ?? 4, 4));
  const handleSize = positiveNumber(input.handleSize ?? 9, 9);
  const minimumInteractiveSize = Math.max(
    positiveNumber(input.minimumInteractiveSize ?? 36, 36),
    handleSize * 3,
  );
  const availableWidth = Math.max(1, viewportWidth - margin * 2);
  const availableHeight = Math.max(1, viewportHeight - margin * 2);
  const frameWidth = Math.min(Math.max(selection.width, minimumInteractiveSize), availableWidth);
  const frameHeight = Math.min(Math.max(selection.height, minimumInteractiveSize), availableHeight);
  const frame = {
    left: clamp(
      selection.left + (selection.width - frameWidth) / 2,
      margin,
      Math.max(margin, viewportWidth - margin - frameWidth),
    ),
    top: clamp(
      selection.top + (selection.height - frameHeight) / 2,
      margin,
      Math.max(margin, viewportHeight - margin - frameHeight),
    ),
    width: frameWidth,
    height: frameHeight,
  };
  const horizontal = {
    left: frame.left,
    center: frame.left + (frame.width - handleSize) / 2,
    right: frame.left + frame.width - handleSize,
  };
  const vertical = {
    top: frame.top,
    center: frame.top + (frame.height - handleSize) / 2,
    bottom: frame.top + frame.height - handleSize,
  };
  const handle = (left: number, top: number): ScreenRect => ({
    left,
    top,
    width: handleSize,
    height: handleSize,
  });

  return {
    frame,
    selection,
    handles: {
      n: handle(horizontal.center, vertical.top),
      s: handle(horizontal.center, vertical.bottom),
      e: handle(horizontal.right, vertical.center),
      w: handle(horizontal.left, vertical.center),
      ne: handle(horizontal.right, vertical.top),
      nw: handle(horizontal.left, vertical.top),
      se: handle(horizontal.right, vertical.bottom),
      sw: handle(horizontal.left, vertical.bottom),
    },
  };
}

export function resolvePendingComponentScreenRect(input: {
  measuredScreenRect: ScreenRect;
  measuredComponentRect: ComponentRect;
  pendingComponentRect: ComponentRect;
  unitScreenPixels: number;
}): ScreenRect {
  const measured = normalizedScreenRect(input.measuredScreenRect);
  const unitScreenPixels = positiveNumber(input.unitScreenPixels, 1);
  return {
    left: measured.left + (input.pendingComponentRect.x - input.measuredComponentRect.x) * unitScreenPixels,
    top: measured.top + (input.pendingComponentRect.y - input.measuredComponentRect.y) * unitScreenPixels,
    width: Math.max(
      0,
      measured.width + (input.pendingComponentRect.sizeX - input.measuredComponentRect.sizeX) * unitScreenPixels,
    ),
    height: Math.max(
      0,
      measured.height + (input.pendingComponentRect.sizeY - input.measuredComponentRect.sizeY) * unitScreenPixels,
    ),
  };
}

export function resolveResizePreviewPlacement(input: {
  hostRect: ScreenRect;
  previewSize: PixelSize;
  viewport: ViewportSize;
  preferredDirection: ResizeDirection;
  gap?: number;
  margin?: number;
}): { placement: PreviewPlacement; rect: ScreenRect } {
  const host = normalizedScreenRect(input.hostRect);
  const viewportWidth = positiveNumber(input.viewport.width, 1);
  const viewportHeight = positiveNumber(input.viewport.height, 1);
  const margin = Math.max(0, finiteNumber(input.margin ?? 8, 8));
  const gap = Math.max(0, finiteNumber(input.gap ?? 8, 8));
  const width = Math.min(positiveNumber(input.previewSize.width, 90), Math.max(1, viewportWidth - margin * 2));
  const height = Math.min(positiveNumber(input.previewSize.height, 26), Math.max(1, viewportHeight - margin * 2));
  const preferred: PreviewPlacement = input.preferredDirection.includes('n')
    ? 'top'
    : input.preferredDirection.includes('s')
      ? 'bottom'
      : input.preferredDirection.includes('w')
        ? 'left'
        : 'right';
  const placements = ([preferred, 'top', 'bottom', 'right', 'left'] as PreviewPlacement[])
    .filter((placement, index, values) => values.indexOf(placement) === index);

  const candidateFor = (placement: PreviewPlacement): ScreenRect => {
    let left = host.left + (host.width - width) / 2;
    let top = host.top + (host.height - height) / 2;
    if (placement === 'top') top = host.top - gap - height;
    if (placement === 'bottom') top = host.top + host.height + gap;
    if (placement === 'left') left = host.left - gap - width;
    if (placement === 'right') left = host.left + host.width + gap;
    return {
      left: clamp(left, margin, Math.max(margin, viewportWidth - width - margin)),
      top: clamp(top, margin, Math.max(margin, viewportHeight - height - margin)),
      width,
      height,
    };
  };
  const intersects = (first: ScreenRect, second: ScreenRect) =>
    first.left < second.left + second.width
    && first.left + first.width > second.left
    && first.top < second.top + second.height
    && first.top + first.height > second.top;

  for (const placement of placements) {
    const rect = candidateFor(placement);
    if (!intersects(host, rect)) return { placement, rect };
  }

  return { placement: preferred, rect: candidateFor(preferred) };
}

export function resolveMinimumComponentUnits(input: {
  minimumPixels: number;
  gridSize: number;
}): number {
  const unitPixels = positiveNumber(input.gridSize, 10) * 2;
  return Math.max(1, Math.ceil(positiveNumber(input.minimumPixels, 100) / unitPixels));
}

function canvasUnitBounds(canvasPixels: PixelSize, gridSize: number): PixelSize {
  const unitPixels = positiveNumber(gridSize, 10) * 2;
  return {
    width: Math.max(1, Math.floor(positiveNumber(canvasPixels.width, unitPixels) / unitPixels)),
    height: Math.max(1, Math.floor(positiveNumber(canvasPixels.height, unitPixels) / unitPixels)),
  };
}

function resolveActiveSize(input: {
  startSize: number;
  desiredSize: number;
  minimumUnits: number;
  maximumSize: number;
}): number {
  const maximumSize = Math.max(1, input.maximumSize);
  const startSize = clamp(Math.round(input.startSize), 1, maximumSize);
  const minimumSize = Math.min(input.minimumUnits, maximumSize);
  if (startSize < minimumSize) {
    if (input.desiredSize <= startSize) return startSize;
    return clamp(Math.max(minimumSize, input.desiredSize), startSize, maximumSize);
  }
  return clamp(input.desiredSize, minimumSize, maximumSize);
}

export function resizeComponentRect(input: {
  start: ComponentRect;
  direction: ResizeDirection;
  deltaPixels: { x: number; y: number };
  gridSize: number;
  canvasPixels: PixelSize;
  minimumPixels: number;
  scale?: number;
}): ComponentRect {
  const unitPixels = positiveNumber(input.gridSize, 10) * 2;
  const scale = positiveNumber(input.scale ?? 1, 1);
  const bounds = canvasUnitBounds(input.canvasPixels, input.gridSize);
  const minimumUnits = resolveMinimumComponentUnits({
    minimumPixels: input.minimumPixels,
    gridSize: input.gridSize,
  });
  const startX = clamp(Math.round(input.start.x), 0, Math.max(0, bounds.width - 1));
  const startY = clamp(Math.round(input.start.y), 0, Math.max(0, bounds.height - 1));
  const startWidth = clamp(Math.round(input.start.sizeX), 1, bounds.width - startX);
  const startHeight = clamp(Math.round(input.start.sizeY), 1, bounds.height - startY);
  const deltaX = Math.round(input.deltaPixels.x / scale / unitPixels);
  const deltaY = Math.round(input.deltaPixels.y / scale / unitPixels);
  let left = startX;
  let right = startX + startWidth;
  let top = startY;
  let bottom = startY + startHeight;

  if (input.direction.includes('e')) {
    const sizeX = resolveActiveSize({
      startSize: startWidth,
      desiredSize: startWidth + deltaX,
      minimumUnits,
      maximumSize: bounds.width - left,
    });
    right = left + sizeX;
  } else if (input.direction.includes('w')) {
    const sizeX = resolveActiveSize({
      startSize: startWidth,
      desiredSize: startWidth - deltaX,
      minimumUnits,
      maximumSize: right,
    });
    left = right - sizeX;
  }
  if (input.direction.includes('s')) {
    const sizeY = resolveActiveSize({
      startSize: startHeight,
      desiredSize: startHeight + deltaY,
      minimumUnits,
      maximumSize: bounds.height - top,
    });
    bottom = top + sizeY;
  } else if (input.direction.includes('n')) {
    const sizeY = resolveActiveSize({
      startSize: startHeight,
      desiredSize: startHeight - deltaY,
      minimumUnits,
      maximumSize: bottom,
    });
    top = bottom - sizeY;
  }

  return {
    x: left,
    y: top,
    sizeX: right - left,
    sizeY: bottom - top,
  };
}

export function createAnimationFrameCommitter<T>(input: {
  requestFrame: (callback: () => void) => number;
  cancelFrame: (id: number) => void;
  commit: (value: T) => void;
}) {
  let frameId: number | null = null;
  let pendingValue: T | undefined;
  let hasPendingValue = false;
  let disposed = false;

  function commitPending() {
    if (!hasPendingValue) return;
    const value = pendingValue as T;
    pendingValue = undefined;
    hasPendingValue = false;
    input.commit(value);
  }

  return {
    schedule(value: T) {
      if (disposed) return;
      pendingValue = value;
      hasPendingValue = true;
      if (frameId !== null) return;
      frameId = input.requestFrame(() => {
        frameId = null;
        commitPending();
      });
    },
    flush() {
      if (disposed) return;
      if (frameId !== null) input.cancelFrame(frameId);
      frameId = null;
      commitPending();
    },
    dispose() {
      if (frameId !== null) input.cancelFrame(frameId);
      frameId = null;
      pendingValue = undefined;
      hasPendingValue = false;
      disposed = true;
    },
  };
}

export function createTransformFinisher(input: {
  flush?: () => void;
  clearGuide: () => void;
  cleanup: () => void;
  finish: () => void;
}): () => boolean {
  let finished = false;
  return () => {
    if (finished) return false;
    finished = true;
    input.flush?.();
    input.clearGuide();
    input.cleanup();
    input.finish();
    return true;
  };
}

type PointerTransformTarget = {
  addEventListener: (type: 'mousemove' | 'mouseup', listener: (event: MouseEvent) => void) => void;
  removeEventListener: (type: 'mousemove' | 'mouseup', listener: (event: MouseEvent) => void) => void;
};

export function bindPointerTransformListeners(
  target: PointerTransformTarget,
  onMove: (event: MouseEvent) => void,
  onUp: (event: MouseEvent) => void,
): () => void {
  let active = true;
  target.addEventListener('mousemove', onMove);
  target.addEventListener('mouseup', onUp);
  return () => {
    if (!active) return;
    active = false;
    target.removeEventListener('mousemove', onMove);
    target.removeEventListener('mouseup', onUp);
  };
}

type ScreenGeometryTarget = {
  addEventListener: (type: 'resize' | 'scroll', listener: () => void, capture?: boolean) => void;
  removeEventListener: (type: 'resize' | 'scroll', listener: () => void, capture?: boolean) => void;
};

type ScreenGeometryObserver = {
  observe: (element: object) => void;
  disconnect: () => void;
};

export function bindScreenGeometryTracking(input: {
  target: ScreenGeometryTarget;
  element: object;
  measure: () => void;
  createResizeObserver?: (listener: () => void) => ScreenGeometryObserver;
}): () => void {
  let active = true;
  const measureWhileActive = () => {
    if (active) input.measure();
  };
  input.target.addEventListener('resize', measureWhileActive);
  input.target.addEventListener('scroll', measureWhileActive, true);
  const observer = input.createResizeObserver?.(measureWhileActive);
  observer?.observe(input.element);
  measureWhileActive();

  return () => {
    if (!active) return;
    active = false;
    input.target.removeEventListener('resize', measureWhileActive);
    input.target.removeEventListener('scroll', measureWhileActive, true);
    observer?.disconnect();
  };
}
