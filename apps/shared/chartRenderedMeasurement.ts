export type Rect = { x: number; y: number; width: number; height: number };

export type RgbaSample =
  | { status: 'sampled'; r: number; g: number; b: number; a: number }
  | { status: 'unknown' };

export type ChartRenderedMeasurement = {
  generation: string;
  plotRect: Rect;
  visibleWindow: { startRawIndex: number; endRawIndex: number };
  marks: Array<{
    seriesId: string;
    rawIndex: number;
    categoryIndex: number;
    value?: number | null;
    barRect: Rect;
    barHostSamples: RgbaSample[];
  }>;
  labels: Array<{
    seriesId: string;
    rawIndex: number;
    text: string;
    fontFamily: string;
    fontSize: number;
    measuredWidth: number;
    measuredHeight: number;
    value?: number | null;
  }>;
  surfaceHostSamples: RgbaSample[];
};

export type ChartRenderedLabelRequest = {
  seriesId: string;
  renderIndex: number;
  text: string;
  fontSize: number;
  fontFamily: string;
  value?: number | null;
};

export type CollectChartRenderedMeasurementInput = {
  chart: any;
  generation: string;
  labelRequests: ChartRenderedLabelRequest[];
};

export type ChartRenderedAxisTextBounds = {
  canvasRect: Rect;
  items: Array<{
    axis: 'xAxis' | 'yAxis';
    axisIndex: number;
    text: string;
    rect: Rect;
  }>;
};

export type ChartRenderedTextBounds = {
  canvasRect: Rect;
  items: Array<{
    role: 'axis' | 'legend' | 'title' | 'series';
    ownerIndex: number;
    text: string;
    rect: Rect;
  }>;
};

const emptyRect: Rect = { x: 0, y: 0, width: 0, height: 0 };

function finite(value: unknown, fallback = 0): number {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : fallback;
}

function normalizedRect(source: any): Rect | null {
  if (!source) return null;
  const x = finite(source.x, Number.NaN);
  const y = finite(source.y, Number.NaN);
  const width = finite(source.width, Number.NaN);
  const height = finite(source.height, Number.NaN);
  if (![x, y, width, height].every(Number.isFinite)) return null;
  if (width < 0 || height < 0 || (width === 0 && height === 0)) return null;
  return { x, y, width, height };
}

function matrixRect(source: Rect, transform: unknown): Rect {
  if (!Array.isArray(transform) || transform.length < 6) return source;
  const [a, b, c, d, e, f] = transform.map((value) => finite(value, 0));
  const points = [
    { x: source.x, y: source.y },
    { x: source.x + source.width, y: source.y },
    { x: source.x, y: source.y + source.height },
    { x: source.x + source.width, y: source.y + source.height },
  ].map((point) => ({
    x: point.x * a + point.y * c + e,
    y: point.x * b + point.y * d + f,
  }));
  const left = Math.min(...points.map((point) => point.x));
  const top = Math.min(...points.map((point) => point.y));
  const right = Math.max(...points.map((point) => point.x));
  const bottom = Math.max(...points.map((point) => point.y));
  return { x: left, y: top, width: right - left, height: bottom - top };
}

function finalElementRect(element: any): Rect | null {
  const source = element?.getBoundingRect?.();
  if (!source) return null;
  const clone = typeof source.clone === 'function' ? source.clone() : { ...source };
  const transform = element?.getComputedTransform?.() ?? element?.transform;
  if (transform && typeof clone.applyTransform === 'function') {
    clone.applyTransform(transform);
    return normalizedRect(clone);
  }
  return normalizedRect(matrixRect(normalizedRect(clone) ?? emptyRect, transform));
}

function intersectRects(left: Rect, right: Rect): Rect | null {
  const x = Math.max(left.x, right.x);
  const y = Math.max(left.y, right.y);
  const rightEdge = Math.min(left.x + left.width, right.x + right.width);
  const bottomEdge = Math.min(left.y + left.height, right.y + right.height);
  if (rightEdge <= x || bottomEdge <= y) return null;
  return { x, y, width: rightEdge - x, height: bottomEdge - y };
}

function visibleTextElementRect(element: any, inheritedClipPaths: unknown[] = []): Rect | null {
  let visibleRect = finalElementRect(element);
  if (!visibleRect) return null;
  const clipPaths = Array.isArray(element?.__clipPaths)
    ? element.__clipPaths
    : inheritedClipPaths;
  for (const clipPath of clipPaths) {
    const clipRect = finalElementRect(clipPath);
    if (!clipRect) continue;
    visibleRect = intersectRects(visibleRect, clipRect);
    if (!visibleRect) return null;
  }
  return visibleRect;
}

function getCanvasContext(chart: any): CanvasRenderingContext2D | null {
  const canvas = chart?.getZr?.()?.painter?.getRenderedCanvas?.();
  const context = canvas?.getContext?.('2d') ?? canvas?.getContext?.();
  return context || null;
}

function samplePoint(context: CanvasRenderingContext2D | null, x: number, y: number): RgbaSample {
  if (!context || typeof context.getImageData !== 'function') return { status: 'unknown' };
  try {
    const data = context.getImageData(Math.round(x), Math.round(y), 1, 1)?.data;
    if (!data || data.length < 4) return { status: 'unknown' };
    return {
      status: 'sampled',
      r: Number(data[0]) || 0,
      g: Number(data[1]) || 0,
      b: Number(data[2]) || 0,
      a: Math.max(0, Math.min(1, (Number(data[3]) || 0) / 255)),
    };
  } catch {
    return { status: 'unknown' };
  }
}

function sampleRect(context: CanvasRenderingContext2D | null, source: Rect): RgbaSample[] {
  const centerX = source.x + source.width / 2;
  const centerY = source.y + source.height / 2;
  return [
    samplePoint(context, centerX, centerY),
    samplePoint(context, source.x + 1, source.y + 1),
    samplePoint(context, source.x + Math.max(1, source.width - 1), source.y + Math.max(1, source.height - 1)),
  ];
}

function seriesById(chart: any, seriesId: string): any {
  const model = chart?.getModel?.();
  const direct = model?.getSeriesById?.(seriesId);
  if (direct) return direct;
  const series = model?.getSeries?.();
  return Array.isArray(series)
    ? series.find((item) => String(item?.id ?? item?.name ?? '') === seriesId)
    : null;
}

function plotRectFor(chart: any): Rect {
  const rect = chart?.getModel?.()?.getComponent?.('grid', 0)?.coordinateSystem?.getRect?.();
  return normalizedRect(rect) ?? emptyRect;
}

function textWidth(context: CanvasRenderingContext2D | null, text: string, fontSize: number, fontFamily: string): number {
  if (context && typeof context.measureText === 'function') {
    const previousFont = context.font;
    try {
      context.font = `${fontSize}px ${fontFamily}`;
      const measured = context.measureText(text);
      return Math.max(0, finite(measured?.width, 0));
    } finally {
      context.font = previousFont;
    }
  }
  return String(text || '').length * fontSize * 0.56;
}

export function collectChartRenderedAxisTextBounds(chart: any): ChartRenderedAxisTextBounds {
  const items: ChartRenderedAxisTextBounds['items'] = [];
  const model = chart?.getModel?.();
  for (const axis of ['xAxis', 'yAxis'] as const) {
    const components = model?.findComponents?.({ mainType: axis }) || [];
    for (const [fallbackIndex, component] of components.entries()) {
      const axisIndex = Math.max(0, Math.trunc(finite(component?.componentIndex, fallbackIndex)));
      const view = chart?.getViewOfComponentModel?.(component);
      const visited = new Set<unknown>();
      view?.group?.traverse?.((element: any) => {
        if (!element || visited.has(element) || element.ignore || element.invisible) return;
        visited.add(element);
        const text = String(element?.style?.text ?? '').trim();
        if (element.type !== 'text' || !text) return;
        const rect = visibleTextElementRect(element);
        if (!rect) return;
        items.push({ axis, axisIndex, text, rect });
      });
    }
  }
  return {
    canvasRect: {
      x: 0,
      y: 0,
      width: Math.max(0, finite(chart?.getWidth?.())),
      height: Math.max(0, finite(chart?.getHeight?.())),
    },
    items,
  };
}

export function collectChartRenderedTextBounds(chart: any): ChartRenderedTextBounds {
  const items: ChartRenderedTextBounds['items'] = [];
  const visited = new Set<unknown>();
  const captureGroup = (
    group: any,
    role: ChartRenderedTextBounds['items'][number]['role'],
    ownerIndex: number,
  ) => {
    group?.traverse?.((element: any) => {
      if (!element || element.ignore || element.invisible) return;
      const captureText = (textElement: any, inheritedClipPaths: unknown[] = []) => {
        if (!textElement || visited.has(textElement) || textElement.ignore || textElement.invisible) return;
        visited.add(textElement);
        const text = String(textElement?.style?.text ?? '').trim();
        if (textElement.type !== 'text' || !text) return;
        const rect = visibleTextElementRect(textElement, inheritedClipPaths);
        if (!rect) return;
        items.push({ role, ownerIndex, text, rect });
      };
      captureText(element);
      const attachedText = element?.getTextContent?.() ?? element?.textContent;
      captureText(attachedText, Array.isArray(element?.__clipPaths) ? element.__clipPaths : []);
    });
  };

  const model = chart?.getModel?.();
  for (const [mainType, role] of [
    ['xAxis', 'axis'],
    ['yAxis', 'axis'],
    ['legend', 'legend'],
    ['title', 'title'],
  ] as const) {
    const components = model?.findComponents?.({ mainType }) || [];
    components.forEach((component: any, fallbackIndex: number) => {
      const ownerIndex = Math.max(0, Math.trunc(finite(component?.componentIndex, fallbackIndex)));
      captureGroup(chart?.getViewOfComponentModel?.(component)?.group, role, ownerIndex);
    });
  }
  const series = model?.getSeries?.() || [];
  series.forEach((seriesModel: any, fallbackIndex: number) => {
    const ownerIndex = Math.max(0, Math.trunc(finite(seriesModel?.seriesIndex, fallbackIndex)));
    captureGroup(chart?.getViewOfSeriesModel?.(seriesModel)?.group, 'series', ownerIndex);
  });

  return {
    canvasRect: {
      x: 0,
      y: 0,
      width: Math.max(0, finite(chart?.getWidth?.())),
      height: Math.max(0, finite(chart?.getHeight?.())),
    },
    items,
  };
}

export function collectChartRenderedMeasurement(
  input: CollectChartRenderedMeasurementInput,
): ChartRenderedMeasurement {
  const context = getCanvasContext(input.chart);
  const rawIndexes: number[] = [];
  const marks: ChartRenderedMeasurement['marks'] = [];
  const labels: ChartRenderedMeasurement['labels'] = [];

  for (const request of input.labelRequests || []) {
    const renderIndex = Math.max(0, Math.trunc(finite(request.renderIndex)));
    const seriesModel = seriesById(input.chart, String(request.seriesId || ''));
    const data = seriesModel?.getData?.();
    if (!data) continue;
    const rawIndex = Math.trunc(finite(data.getRawIndex?.(renderIndex), renderIndex));
    rawIndexes.push(rawIndex);
    const element = data.getItemGraphicEl?.(renderIndex);
    if (!element || element.ignore) continue;
    const barRect = finalElementRect(element);
    if (!barRect) continue;

    const fontSize = Math.max(1, finite(request.fontSize, 12));
    const fontFamily = String(request.fontFamily || 'sans-serif');
    const text = String(request.text ?? '');
    const numericValue = finite(request.value, Number.NaN);
    const value = Number.isFinite(numericValue) ? numericValue : null;
    marks.push({
      seriesId: String(request.seriesId || ''),
      rawIndex,
      categoryIndex: rawIndex,
      value,
      barRect,
      barHostSamples: sampleRect(context, barRect),
    });
    labels.push({
      seriesId: String(request.seriesId || ''),
      rawIndex,
      text,
      fontFamily,
      fontSize,
      measuredWidth: textWidth(context, text, fontSize, fontFamily),
      measuredHeight: fontSize,
      value,
    });
  }

  const plotRect = plotRectFor(input.chart);
  return {
    generation: String(input.generation || ''),
    plotRect,
    visibleWindow: rawIndexes.length
      ? { startRawIndex: Math.min(...rawIndexes), endRawIndex: Math.max(...rawIndexes) }
      : { startRawIndex: 0, endRawIndex: -1 },
    marks,
    labels,
    surfaceHostSamples: sampleRect(context, plotRect),
  };
}
