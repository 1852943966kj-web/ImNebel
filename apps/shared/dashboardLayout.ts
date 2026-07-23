export type DashboardLayoutRect = {
  x: number;
  y: number;
  sizeX: number;
  sizeY: number;
};

export type DashboardCanvasUnits = {
  width: number;
  height: number;
};

export type DashboardPlacementOptions = {
  startX?: number;
  startY?: number;
  gap?: number;
};

export type DashboardPlacementResult<T extends DashboardLayoutRect> = {
  placed: T[];
  skipped: T[];
};

function normalizedRect(rect: DashboardLayoutRect): DashboardLayoutRect {
  return {
    x: Math.max(0, Math.floor(Number(rect.x) || 0)),
    y: Math.max(0, Math.floor(Number(rect.y) || 0)),
    sizeX: Math.max(1, Math.floor(Number(rect.sizeX) || 1)),
    sizeY: Math.max(1, Math.floor(Number(rect.sizeY) || 1)),
  };
}

export function dashboardRectsOverlap(a: DashboardLayoutRect, b: DashboardLayoutRect): boolean {
  const left = normalizedRect(a);
  const right = normalizedRect(b);
  return !(
    left.x + left.sizeX <= right.x ||
    right.x + right.sizeX <= left.x ||
    left.y + left.sizeY <= right.y ||
    right.y + right.sizeY <= left.y
  );
}

export function hasDashboardLayoutOverlap(rects: DashboardLayoutRect[]): boolean {
  for (let i = 0; i < rects.length; i += 1) {
    for (let j = i + 1; j < rects.length; j += 1) {
      if (dashboardRectsOverlap(rects[i], rects[j])) return true;
    }
  }
  return false;
}

function fitsCanvas(rect: DashboardLayoutRect, canvas: DashboardCanvasUnits): boolean {
  const candidate = normalizedRect(rect);
  return (
    candidate.x >= 0 &&
    candidate.y >= 0 &&
    candidate.x + candidate.sizeX <= Math.max(1, canvas.width) &&
    candidate.y + candidate.sizeY <= Math.max(1, canvas.height)
  );
}

function collides(rect: DashboardLayoutRect, occupied: DashboardLayoutRect[]): boolean {
  return occupied.some((item) => dashboardRectsOverlap(rect, item));
}

export function placeDashboardComponentWithoutOverlap<T extends DashboardLayoutRect>(
  occupied: DashboardLayoutRect[],
  component: T,
  canvas: DashboardCanvasUnits,
  options: DashboardPlacementOptions = {},
): T | null {
  const normalized = normalizedRect(component);
  const width = Math.max(1, Math.floor(Number(canvas.width) || 1));
  const height = Math.max(1, Math.floor(Number(canvas.height) || 1));
  const sizeX = Math.min(normalized.sizeX, width);
  const sizeY = Math.min(normalized.sizeY, height);
  const startX = Math.max(0, Math.floor(Number(options.startX ?? normalized.x) || 0));
  const startY = Math.max(0, Math.floor(Number(options.startY ?? normalized.y) || 0));
  const gap = Math.max(0, Math.floor(Number(options.gap ?? 1) || 0));
  const maxX = Math.max(0, width - sizeX);
  const maxY = Math.max(0, height - sizeY);
  const stepX = Math.max(1, sizeX + gap);
  const stepY = Math.max(1, sizeY + gap);
  const xCandidates = new Set<number>();
  const yCandidates = new Set<number>();

  for (let x = startX; x <= maxX; x += stepX) xCandidates.add(x);
  for (let x = 0; x <= maxX; x += stepX) xCandidates.add(x);
  xCandidates.add(maxX);

  for (let y = startY; y <= maxY; y += stepY) yCandidates.add(y);
  for (let y = 0; y <= maxY; y += stepY) yCandidates.add(y);
  yCandidates.add(maxY);

  const sortedY = [...yCandidates].sort((a, b) => a - b);
  const sortedX = [...xCandidates].sort((a, b) => a - b);
  for (const y of sortedY) {
    for (const x of sortedX) {
      const candidate = { ...component, x, y, sizeX, sizeY };
      if (fitsCanvas(candidate, { width, height }) && !collides(candidate, occupied)) {
        return candidate;
      }
    }
  }
  return null;
}

export function arrangeImportedComponents<T extends DashboardLayoutRect>(
  existing: DashboardLayoutRect[],
  candidates: T[],
  canvas: DashboardCanvasUnits,
  options: DashboardPlacementOptions = {},
): DashboardPlacementResult<T> {
  const occupied = existing.map(normalizedRect);
  const placed: T[] = [];
  const skipped: T[] = [];
  for (const candidate of candidates) {
    const next = placeDashboardComponentWithoutOverlap(occupied, candidate, canvas, options);
    if (!next) {
      skipped.push(candidate);
      continue;
    }
    placed.push(next);
    occupied.push(normalizedRect(next));
  }
  return { placed, skipped };
}
