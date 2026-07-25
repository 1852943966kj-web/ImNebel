import { DASHBOARD_CATEGORY_NAVIGATOR_ID } from './categoryNavigator';
import { CHART_FONT_FAMILY } from './chartGeometry';

export type PortalChartPresentationOptions = {
  mode?: 'presentation' | 'editor';
  renderScale?: number;
  textColor?: string;
  fontWeight?: number;
  axisFontSize?: number;
  labelFontSize?: number;
  logicalWidth?: number;
  logicalHeight?: number;
};

type ResolvedPortalChartPresentationOptions = {
  mode: 'presentation' | 'editor';
  textColor?: string;
  fontWeight: number;
  axisFontSize: number;
  labelFontSize: number;
};

export type ChartPresentationResult<T> = {
  option: T;
  sourceIndexMap: number[];
};

function asArray<T>(value: T | T[] | undefined): T[] {
  if (!value) return [];
  return Array.isArray(value) ? value : [value];
}

function restoreArrayShape<T>(source: T | T[] | undefined, next: T[]): T | T[] | undefined {
  if (!source) return source;
  return Array.isArray(source) ? next : next[0];
}

function clonePresentationValue<T>(value: T): T {
  if (Array.isArray(value)) return value.map((item) => clonePresentationValue(item)) as T;
  if (value && typeof value === 'object') {
    if (value instanceof Date) return new Date(value.getTime()) as T;
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .map(([key, item]) => [key, clonePresentationValue(item)]),
    ) as T;
  }
  return value;
}

function presentationTextStyle(style: any, label = false): Record<string, any> {
  const source = style && typeof style === 'object' ? style : {};
  const rich: any = source.rich && typeof source.rich === 'object'
    ? Object.fromEntries(Object.entries(source.rich).map(([name, value]) => [
        name,
        presentationTextStyle(value, label),
      ]))
    : source.rich;
  return {
    ...source,
    ...(rich ? { rich } : {}),
    fontFamily: CHART_FONT_FAMILY,
    ...(label ? { textBorderWidth: 0, textShadowBlur: 0 } : {}),
  };
}

function strengthenAxis(axis: any, options: ResolvedPortalChartPresentationOptions) {
  if (!axis || typeof axis !== 'object') return axis;
  const isCategoryAxis = axis.type === 'category';
  return {
    ...axis,
    axisLabel: {
      ...presentationTextStyle(axis.axisLabel),
      show: axis.axisLabel?.show === false ? false : true,
      fontSize: axis.axisLabel?.fontSize ?? options.axisFontSize,
      fontWeight: axis.axisLabel?.fontWeight ?? options.fontWeight,
      color: options.textColor ?? axis.axisLabel?.color,
      interval: isCategoryAxis ? 0 : axis.axisLabel?.interval,
      hideOverlap: isCategoryAxis ? false : axis.axisLabel?.hideOverlap,
    },
    nameTextStyle: presentationTextStyle(axis.nameTextStyle),
    splitLine: axis.splitLine ? {
      ...axis.splitLine,
      lineStyle: {
        ...(axis.splitLine.lineStyle || {}),
        opacity: Math.min(Number(axis.splitLine.lineStyle?.opacity ?? 1), 0.3),
      },
    } : axis.splitLine,
  };
}

function strengthenSeries(series: any, options: ResolvedPortalChartPresentationOptions) {
  if (!series || typeof series !== 'object') return series;
  const sourceLabel = series.label;
  const next = {
    ...series,
    ...(sourceLabel && typeof sourceLabel === 'object' ? { label: {
      ...presentationTextStyle(sourceLabel, true),
      fontSize: sourceLabel.fontSize ?? options.labelFontSize,
      fontWeight: sourceLabel.fontWeight ?? options.fontWeight,
      color: options.textColor ?? sourceLabel.color,
    } } : {}),
    emphasis: {
      ...(series.emphasis || {}),
      focus: series.emphasis?.focus || 'series',
    },
  };
  for (const key of ['endLabel', 'detail', 'title', 'axisLabel']) {
    if (series[key] && typeof series[key] === 'object') {
      next[key] = presentationTextStyle(series[key], true);
    }
  }
  return next;
}

function strengthenLegend(legend: any, options: ResolvedPortalChartPresentationOptions) {
  if (!legend || typeof legend !== 'object') return legend;
  return {
    ...legend,
    textStyle: {
      ...presentationTextStyle(legend.textStyle),
      color: options.textColor ?? legend.textStyle?.color,
      fontSize: legend.textStyle?.fontSize ?? options.axisFontSize,
      fontWeight: legend.textStyle?.fontWeight ?? options.fontWeight,
    },
    pageTextStyle: presentationTextStyle(legend.pageTextStyle),
  };
}

function strengthenTitle(title: any) {
  if (!title || typeof title !== 'object') return title;
  return {
    ...title,
    textStyle: presentationTextStyle(title.textStyle),
    subtextStyle: presentationTextStyle(title.subtextStyle),
  };
}

function strengthenTooltip(tooltip: any) {
  if (!tooltip || typeof tooltip !== 'object') return tooltip;
  return {
    ...tooltip,
    textStyle: presentationTextStyle(tooltip.textStyle),
  };
}

function hasAxis(option: Record<string, any>): boolean {
  return option.xAxis !== undefined || option.yAxis !== undefined;
}

function strengthenPresentation<T extends Record<string, any>>(
  option: T,
  options: ResolvedPortalChartPresentationOptions,
): T {
  if (options.mode !== 'presentation') return option;
  const xAxis = asArray(option.xAxis).map((axis) => strengthenAxis(axis, options));
  const yAxis = asArray(option.yAxis).map((axis) => strengthenAxis(axis, options));
  const series = asArray(option.series).map((item) => strengthenSeries(item, options));
  const legend = asArray(option.legend).map((item) => strengthenLegend(item, options));
  const title = asArray(option.title).map(strengthenTitle);
  const tooltip = asArray(option.tooltip).map(strengthenTooltip);
  const restoredTooltip = restoreArrayShape(option.tooltip, tooltip);
  const tooltipDefaults = {
    trigger: hasAxis(option) ? 'axis' : 'item',
    confine: true,
  };
  const presentedTooltip = Array.isArray(restoredTooltip)
    ? restoredTooltip.map((item) => ({ ...tooltipDefaults, ...item }))
    : {
        ...tooltipDefaults,
        ...(restoredTooltip || {}),
        textStyle: presentationTextStyle((restoredTooltip as any)?.textStyle),
      };

  return {
    ...option,
    animation: false,
    animationDuration: 0,
    animationDurationUpdate: 0,
    textStyle: {
      ...presentationTextStyle(option.textStyle),
      color: options.textColor ?? option.textStyle?.color,
      fontWeight: options.fontWeight,
      textShadowBlur: 0,
    },
    title: restoreArrayShape(option.title, title),
    tooltip: presentedTooltip,
    legend: restoreArrayShape(option.legend, legend),
    xAxis: restoreArrayShape(option.xAxis, xAxis),
    yAxis: restoreArrayShape(option.yAxis, yAxis),
    series: restoreArrayShape(option.series, series),
  } as T;
}

function fullDataCount(option: Record<string, any>): number {
  const axisCounts = [...asArray(option.xAxis), ...asArray(option.yAxis)]
    .filter((axis) => axis?.type === 'category' && Array.isArray(axis.data))
    .map((axis) => axis.data.length);
  const seriesCounts = asArray(option.series).map((series) => (
    Array.isArray(series?.data) ? series.data.length : 0
  ));
  return Math.max(0, ...axisCounts, ...seriesCounts);
}

function sourceIndexes(count: number) {
  return Array.from({ length: count }, (_, index) => index);
}

export function resolvePresentationSourceIndex(sourceIndexMap: number[], dataIndex: unknown): number {
  if (typeof dataIndex !== 'number' || !Number.isInteger(dataIndex) || dataIndex < 0) return -1;
  const index = dataIndex;
  if (index >= sourceIndexMap.length) return -1;
  const mapped = sourceIndexMap[index];
  return Number.isInteger(mapped) && mapped >= 0 ? mapped : -1;
}

function resolvePresentationOptions(
  rawOptions: PortalChartPresentationOptions,
): ResolvedPortalChartPresentationOptions {
  return {
    mode: rawOptions.mode || 'presentation',
    textColor: rawOptions.textColor,
    fontWeight: rawOptions.fontWeight ?? 600,
    axisFontSize: rawOptions.axisFontSize ?? 12,
    labelFontSize: rawOptions.labelFontSize ?? 12,
  };
}

export function buildChartPresentationResult<T extends Record<string, any>>(
  source: T,
  rawOptions: PortalChartPresentationOptions = {},
): ChartPresentationResult<T> {
  const prepared = clonePresentationValue(source) as Record<string, any>;
  const systemNavigator = asArray(prepared.dataZoom)
    .find((item) => item?.id === DASHBOARD_CATEGORY_NAVIGATOR_ID && item?.type === 'slider');
  if (systemNavigator) prepared.dataZoom = [systemNavigator];
  else delete prepared.dataZoom;
  return {
    option: strengthenPresentation(prepared, resolvePresentationOptions(rawOptions)) as T,
    sourceIndexMap: sourceIndexes(fullDataCount(prepared)),
  };
}

export function applyPortalChartPresentation<T extends Record<string, any>>(
  option: T,
  rawOptions: PortalChartPresentationOptions = {},
): T {
  return buildChartPresentationResult(option, rawOptions).option;
}
