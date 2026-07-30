import { DASHBOARD_CATEGORY_NAVIGATOR_ID } from './categoryNavigator';
import {
  CHART_FONT_FAMILY,
  resolveChartTypography,
  type ChartTypographyScale,
} from './chartTypography';

export type PortalChartPresentationOptions = {
  mode?: 'presentation' | 'editor';
  textColor?: string;
  fontWeight?: number;
  logicalWidth?: number;
  logicalHeight?: number;
  typography?: ChartTypographyScale;
};

type ResolvedPortalChartPresentationOptions = {
  mode: 'presentation' | 'editor';
  textColor?: string;
  fontWeight: number;
  typography: ChartTypographyScale;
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

function presentationTextStyle(
  style: any,
  fontSize: number,
  label = false,
  preserveFontSize = false,
): Record<string, any> {
  const source = style && typeof style === 'object' ? style : {};
  const rich: any = source.rich && typeof source.rich === 'object'
    ? Object.fromEntries(Object.entries(source.rich).map(([name, value]) => [
        name,
        presentationTextStyle(value, fontSize, label, preserveFontSize),
      ]))
    : source.rich;
  return {
    ...source,
    ...(rich ? { rich } : {}),
    fontFamily: CHART_FONT_FAMILY,
    fontSize: preserveFontSize && Number.isFinite(Number(source.fontSize))
      ? Number(source.fontSize)
      : fontSize,
    ...(label ? { textBorderWidth: 0, textShadowBlur: 0 } : {}),
  };
}

function strengthenAxis(axis: any, options: ResolvedPortalChartPresentationOptions) {
  if (!axis || typeof axis !== 'object') return axis;
  const isCategoryAxis = axis.type === 'category';
  return {
    ...axis,
    axisLabel: {
      ...presentationTextStyle(axis.axisLabel, options.typography.axis),
      show: axis.axisLabel?.show === false ? false : true,
      fontWeight: axis.axisLabel?.fontWeight ?? options.fontWeight,
      color: options.textColor ?? axis.axisLabel?.color,
      interval: isCategoryAxis ? 0 : axis.axisLabel?.interval,
      hideOverlap: isCategoryAxis ? false : axis.axisLabel?.hideOverlap,
    },
    nameTextStyle: presentationTextStyle(axis.nameTextStyle, options.typography.annotation),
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
      ...presentationTextStyle(sourceLabel, options.typography.dataLabel, true),
      fontWeight: sourceLabel.fontWeight ?? options.fontWeight,
      color: options.textColor ?? sourceLabel.color,
    } } : {}),
    emphasis: {
      ...(series.emphasis || {}),
      focus: series.emphasis?.focus || 'series',
    },
  };
  if (series.endLabel && typeof series.endLabel === 'object') {
    next.endLabel = presentationTextStyle(series.endLabel, options.typography.dataLabel, true);
  }
  if (series.axisLabel && typeof series.axisLabel === 'object') {
    next.axisLabel = presentationTextStyle(series.axisLabel, options.typography.axis, true);
  }
  if (series.title && typeof series.title === 'object') {
    next.title = presentationTextStyle(series.title, options.typography.annotation, true);
  }
  if (series.detail && typeof series.detail === 'object') {
    next.detail = presentationTextStyle(series.detail, options.typography.dataLabel, true, true);
  }
  return next;
}

function strengthenLegend(legend: any, options: ResolvedPortalChartPresentationOptions) {
  if (!legend || typeof legend !== 'object') return legend;
  return {
    ...legend,
    textStyle: {
      ...presentationTextStyle(legend.textStyle, options.typography.legend),
      color: options.textColor ?? legend.textStyle?.color,
      fontWeight: legend.textStyle?.fontWeight ?? options.fontWeight,
    },
    pageTextStyle: presentationTextStyle(legend.pageTextStyle, options.typography.legend),
  };
}

function strengthenTitle(title: any, options: ResolvedPortalChartPresentationOptions) {
  if (!title || typeof title !== 'object') return title;
  return {
    ...title,
    textStyle: presentationTextStyle(title.textStyle, options.typography.title),
    subtextStyle: presentationTextStyle(title.subtextStyle, options.typography.annotation),
  };
}

function strengthenTooltip(tooltip: any, options: ResolvedPortalChartPresentationOptions) {
  if (!tooltip || typeof tooltip !== 'object') return tooltip;
  return {
    ...tooltip,
    textStyle: presentationTextStyle(tooltip.textStyle, options.typography.annotation),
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
  const title = asArray(option.title).map((item) => strengthenTitle(item, options));
  const tooltip = asArray(option.tooltip).map((item) => strengthenTooltip(item, options));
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
        textStyle: presentationTextStyle((restoredTooltip as any)?.textStyle, options.typography.annotation),
      };

  return {
    ...option,
    animation: false,
    animationDuration: 0,
    animationDurationUpdate: 0,
    textStyle: {
      ...presentationTextStyle(option.textStyle, options.typography.annotation),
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
  const typography = rawOptions.typography
    ? { ...rawOptions.typography }
    : resolveChartTypography({
        width: Number(rawOptions.logicalWidth) || 360,
        height: Number(rawOptions.logicalHeight) || 240,
      });
  return {
    mode: rawOptions.mode || 'presentation',
    textColor: rawOptions.textColor,
    fontWeight: rawOptions.fontWeight ?? 600,
    typography,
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
