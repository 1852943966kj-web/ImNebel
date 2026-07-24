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

function positiveNumber(value: number, fallback: number): number {
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(Math.max(value, minimum), maximum);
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
