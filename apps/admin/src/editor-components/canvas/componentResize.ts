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

function normalizeRect(start: ComponentRect, bounds: PixelSize, minimumUnits: number): ComponentRect {
  const minimumWidth = Math.min(minimumUnits, bounds.width);
  const minimumHeight = Math.min(minimumUnits, bounds.height);
  const sizeX = clamp(Math.round(start.sizeX), minimumWidth, bounds.width);
  const sizeY = clamp(Math.round(start.sizeY), minimumHeight, bounds.height);
  return {
    x: clamp(Math.round(start.x), 0, bounds.width - sizeX),
    y: clamp(Math.round(start.y), 0, bounds.height - sizeY),
    sizeX,
    sizeY,
  };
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
  const start = normalizeRect(input.start, bounds, minimumUnits);
  const deltaX = Math.round(input.deltaPixels.x / scale / unitPixels);
  const deltaY = Math.round(input.deltaPixels.y / scale / unitPixels);
  let left = start.x;
  let right = start.x + start.sizeX;
  let top = start.y;
  let bottom = start.y + start.sizeY;

  if (input.direction.includes('e')) {
    right = clamp(right + deltaX, left + Math.min(minimumUnits, bounds.width), bounds.width);
  } else if (input.direction.includes('w')) {
    left = clamp(left + deltaX, 0, right - Math.min(minimumUnits, bounds.width));
  }
  if (input.direction.includes('s')) {
    bottom = clamp(bottom + deltaY, top + Math.min(minimumUnits, bounds.height), bounds.height);
  } else if (input.direction.includes('n')) {
    top = clamp(top + deltaY, 0, bottom - Math.min(minimumUnits, bounds.height));
  }

  return {
    x: left,
    y: top,
    sizeX: right - left,
    sizeY: bottom - top,
  };
}
