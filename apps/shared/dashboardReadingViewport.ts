export type DashboardRect = { x: number; y: number; width: number; height: number };

function positive(value: unknown, fallback: number): number {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : fallback;
}

function nonNegative(value: unknown, fallback = 0): number {
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? number : fallback;
}

export function resolveDashboardContentBounds(
  frames: DashboardRect[],
  canvas: { width: number; height: number },
): DashboardRect {
  const canvasWidth = positive(canvas.width, 1);
  const canvasHeight = positive(canvas.height, 1);
  const visible = frames
    .map((frame) => ({
      x: nonNegative(frame.x),
      y: nonNegative(frame.y),
      width: positive(frame.width, 0),
      height: positive(frame.height, 0),
    }))
    .filter((frame) => frame.width > 0 && frame.height > 0);
  if (!visible.length) {
    return { x: 0, y: 0, width: canvasWidth, height: canvasHeight };
  }
  const left = Math.max(0, Math.min(...visible.map((frame) => frame.x)));
  const top = Math.max(0, Math.min(...visible.map((frame) => frame.y)));
  const right = Math.max(...visible.map((frame) => frame.x + frame.width));
  const bottom = Math.max(...visible.map((frame) => frame.y + frame.height));
  return {
    x: left,
    y: top,
    width: Math.max(1, right - left),
    height: Math.max(1, bottom - top),
  };
}

export function resolveDashboardReadingViewport(input: {
  canvas: { width: number; height: number };
  contentBounds: DashboardRect;
  viewport: { width: number; height: number };
  logicalPadding?: number;
}) {
  const canvasWidth = positive(input.canvas.width, 1);
  const canvasHeight = positive(input.canvas.height, 1);
  const viewportWidth = positive(input.viewport.width, canvasWidth);
  const viewportHeight = positive(input.viewport.height, canvasHeight);
  const padding = nonNegative(input.logicalPadding);
  const contentX = nonNegative(input.contentBounds.x);
  const contentY = nonNegative(input.contentBounds.y);
  const contentWidth = positive(input.contentBounds.width, canvasWidth);
  const contentHeight = positive(input.contentBounds.height, canvasHeight);
  const left = Math.max(0, contentX - padding);
  const top = Math.max(0, contentY - padding);
  const right = contentX + contentWidth + padding;
  const bottom = contentY + contentHeight + padding;
  const sourceBounds = {
    x: left,
    y: top,
    width: Math.max(1, right - left),
    height: Math.max(1, bottom - top),
  };
  const scale = Math.min(
    viewportWidth / sourceBounds.width,
    viewportHeight / sourceBounds.height,
  );
  const visualWidth = sourceBounds.width * scale;
  const visualHeight = sourceBounds.height * scale;
  const visualX = (viewportWidth - visualWidth) / 2;
  const visualY = (viewportHeight - visualHeight) / 2;
  return {
    scale,
    scaleX: scale,
    scaleY: scale,
    offsetX: visualX - sourceBounds.x * scale,
    offsetY: visualY - sourceBounds.y * scale,
    sourceBounds,
    visualBounds: {
      x: visualX,
      y: visualY,
      width: visualWidth,
      height: visualHeight,
    },
    unused: {
      left: Math.max(0, visualX),
      right: Math.max(0, viewportWidth - visualX - visualWidth),
      top: Math.max(0, visualY),
      bottom: Math.max(0, viewportHeight - visualY - visualHeight),
    },
    clipsContent: false as const,
    distortsContent: false as const,
  };
}
