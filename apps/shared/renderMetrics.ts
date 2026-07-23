export type RenderSize = { width: number; height: number };

export type RenderMetrics = {
  logicalSize: RenderSize;
  visualSize: RenderSize;
  renderScale: number;
  dpr: number;
};

export function createRenderMetrics(logicalSize: RenderSize, renderScale: number, dpr = 1): RenderMetrics {
  const scale = Math.max(0.01, Number(renderScale) || 1);
  return {
    logicalSize: { width: Math.max(0, Number(logicalSize.width) || 0), height: Math.max(0, Number(logicalSize.height) || 0) },
    visualSize: {
      width: Math.max(0, Number(logicalSize.width) || 0) * scale,
      height: Math.max(0, Number(logicalSize.height) || 0) * scale,
    },
    renderScale: scale,
    dpr: Math.max(1, Number(dpr) || 1),
  };
}

export function visualPxToLogicalCssPx(value: number, metrics: RenderMetrics): number {
  return value / metrics.renderScale;
}

export function visualSizeChanged(previous: RenderMetrics | null, next: RenderMetrics, threshold = 2): boolean {
  if (!previous) return true;
  return Math.abs(previous.visualSize.width - next.visualSize.width) >= threshold
    || Math.abs(previous.visualSize.height - next.visualSize.height) >= threshold;
}
