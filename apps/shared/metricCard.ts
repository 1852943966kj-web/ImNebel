export type MetricCardLayoutIntent =
  | 'default-flow' | 'hero-support-1' | 'hero-support-2'
  | 'hero-support-3' | 'equal-pair' | 'equal-strip';
export type LegacyMetricCardLayout = 'hero-support' | 'equal-grid' | 'horizontal-strip' | 'vertical-strip';
export type MetricCardLayout = MetricCardLayoutIntent | LegacyMetricCardLayout;
export type LegacyMetricLayoutMode = 'legacy-vertical' | undefined;

export const METRIC_CARD_LAYOUT_OPTIONS: ReadonlyArray<{
  value: MetricCardLayoutIntent;
  label: string;
}> = [
  { value: 'default-flow', label: '默认行式' },
  { value: 'hero-support-1', label: '主副指标 · 同行' },
  { value: 'hero-support-2', label: '主副指标 · 左对齐' },
  { value: 'hero-support-3', label: '主副指标 · 居中' },
  { value: 'equal-pair', label: '并列指标 · 双列' },
  { value: 'equal-strip', label: '并列指标 · 横排' },
];

import type { RenderMetrics } from './renderMetrics';
import { resolveChartTypography } from './chartTypography';

export type MetricRect = { x: number; y: number; width: number; height: number };
export type ResolvedMetricLayoutMode =
  | 'default-grid' | 'hero-1' | 'hero-2' | 'hero-3'
  | 'equal-pair' | 'equal-strip' | 'legacy-vertical' | 'stacked-fit';
export type MetricLayoutSolution = {
  requestedLayout: MetricCardLayoutIntent;
  resolvedMode: ResolvedMetricLayoutMode;
  columns: number;
  rows: number;
  compact: boolean;
  heroIndex?: number;
  itemRects: MetricRect[];
  minVisualSize: { width: number; height: number };
  overflow: 'none' | 'vertical';
  contentVisualHeight: number;
};

export type MetricRuleOperator = 'gt' | 'gte' | 'lt' | 'lte' | 'eq' | 'between';

export type MetricRuleIcon = 'arrow-up' | 'arrow-down' | 'arrow-flat' | 'none';

export type MetricConditionalRule = {
  id: string;
  operator: MetricRuleOperator;
  value: number | [number, number];
  textColor?: string;
  backgroundColor?: string;
  icon?: MetricRuleIcon;
  bold?: boolean;
};

export type MetricCardItem = {
  id: string;
  field: string;
  displayName?: string;
  aggregation: string;
  metricKind?: string;
  numeratorField?: string;
  denominatorField?: string;
  numeratorAggregation?: string;
  denominatorAggregation?: string;
  ratioMultiplier?: number;
  unit?: string;
  unitSuffix?: string;
  valuePrefix?: string;
  valueSuffix?: string;
  decimalPlaces?: number;
  color?: string;
  colorOpacity?: number;
  conditionalRules?: MetricConditionalRule[];
};

const LEGACY_METRIC_CARD_LAYOUTS = new Set<LegacyMetricCardLayout>([
  'hero-support',
  'equal-grid',
  'horizontal-strip',
  'vertical-strip',
]);
const METRIC_CARD_LAYOUTS = new Set<MetricCardLayoutIntent>([
  'default-flow', 'hero-support-1', 'hero-support-2', 'hero-support-3', 'equal-pair', 'equal-strip',
]);

const RULE_OPERATORS = new Set<MetricRuleOperator>(['gt', 'gte', 'lt', 'lte', 'eq', 'between']);
const RULE_ICONS = new Set<MetricRuleIcon>(['arrow-up', 'arrow-down', 'arrow-flat', 'none']);

function cleanText(value: unknown): string {
  return String(value ?? '').trim();
}

function optionalText(value: unknown): string | undefined {
  const text = cleanText(value);
  return text || undefined;
}

function normalizeRule(raw: unknown, index: number): MetricConditionalRule | null {
  if (!raw || typeof raw !== 'object') return null;
  const source = raw as Record<string, unknown>;
  const operator = cleanText(source.operator) as MetricRuleOperator;
  if (!RULE_OPERATORS.has(operator)) return null;

  let value: number | [number, number];
  if (operator === 'between') {
    if (!Array.isArray(source.value) || source.value.length < 2) return null;
    const lower = Number(source.value[0]);
    const upper = Number(source.value[1]);
    if (!Number.isFinite(lower) || !Number.isFinite(upper)) return null;
    value = [lower, upper];
  } else {
    const threshold = Number(source.value);
    if (!Number.isFinite(threshold)) return null;
    value = threshold;
  }

  const rule: MetricConditionalRule = {
    id: optionalText(source.id) || `rule-${index}`,
    operator,
    value,
  };
  const textColor = optionalText(source.textColor);
  const backgroundColor = optionalText(source.backgroundColor);
  const icon = cleanText(source.icon) as MetricRuleIcon;
  if (textColor) rule.textColor = textColor;
  if (backgroundColor) rule.backgroundColor = backgroundColor;
  if (RULE_ICONS.has(icon)) rule.icon = icon;
  if (typeof source.bold === 'boolean') rule.bold = source.bold;
  return rule;
}

function normalizeRules(raw: unknown): MetricConditionalRule[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const rules = raw
    .map((rule, index) => normalizeRule(rule, index))
    .filter((rule): rule is MetricConditionalRule => Boolean(rule));
  return rules.length ? rules : undefined;
}

function normalizeItem(raw: unknown, index: number): MetricCardItem | null {
  const source = typeof raw === 'string'
    ? { field: raw }
    : raw && typeof raw === 'object'
      ? raw as Record<string, unknown>
      : null;
  if (!source) return null;

  const field = cleanText(source.field);
  if (!field) return null;

  const item: MetricCardItem = {
    id: optionalText(source.id) || `metric-${field}-${index}`,
    field,
    aggregation: optionalText(source.aggregation) || 'SUM',
  };
  for (const key of [
    'displayName',
    'metricKind',
    'numeratorField',
    'denominatorField',
    'numeratorAggregation',
    'denominatorAggregation',
    'unit',
    'unitSuffix',
    'valuePrefix',
    'valueSuffix',
    'color',
  ] as const) {
    const value = optionalText(source[key]);
    if (value) item[key] = value;
  }
  const decimalPlaces = Number(source.decimalPlaces);
  const ratioMultiplier = Number(source.ratioMultiplier);
  const colorOpacity = Number(source.colorOpacity);
  const conditionalRules = normalizeRules(source.conditionalRules);
  if (Number.isFinite(decimalPlaces)) item.decimalPlaces = Math.min(6, Math.max(0, Math.floor(decimalPlaces)));
  if (Number.isFinite(ratioMultiplier)) item.ratioMultiplier = ratioMultiplier;
  if (Number.isFinite(colorOpacity)) item.colorOpacity = colorOpacity;
  if (conditionalRules) item.conditionalRules = conditionalRules;
  return item;
}

function legacyCurrentValue(raw: Record<string, unknown>): unknown[] {
  const roles = raw.roles;
  if (!roles || typeof roles !== 'object') return [];
  const currentValue = (roles as Record<string, unknown>).currentValue;
  return currentValue ? [currentValue] : [];
}

export function normalizeMetricCardConfig(raw: Record<string, unknown> = {}): {
  metricItems: MetricCardItem[];
  metricCardLayout: MetricCardLayout;
  schemaVersion: 1 | 2;
  persistedLayout: string;
  requestedLayout: MetricCardLayoutIntent;
  legacyLayout?: LegacyMetricCardLayout;
  legacyMode?: LegacyMetricLayoutMode;
} {
  const sourceItems = Array.isArray(raw.metricItems)
    ? raw.metricItems
    : Array.isArray(raw.yFields) && raw.yFields.length
      ? raw.yFields
      : legacyCurrentValue(raw);
  const metricItems: MetricCardItem[] = [];
  for (const sourceItem of sourceItems) {
    const item = normalizeItem(sourceItem, metricItems.length);
    if (item) metricItems.push(item);
    if (metricItems.length === 8) break;
  }

  const schemaVersion = Number(raw.metricCardSchemaVersion) === 2 ? 2 : 1;
  const rawLayout = cleanText(raw.metricCardLayout);
  const persistedLayout = rawLayout || (schemaVersion === 2 ? 'hero-support-2' : 'hero-support');
  const legacyLayout = LEGACY_METRIC_CARD_LAYOUTS.has(persistedLayout as LegacyMetricCardLayout)
    ? persistedLayout as LegacyMetricCardLayout
    : undefined;
  const legacyMap: Record<LegacyMetricCardLayout, MetricCardLayoutIntent> = {
    'hero-support': 'hero-support-1',
    'equal-grid': 'default-flow',
    'horizontal-strip': 'equal-strip',
    'vertical-strip': 'default-flow',
  };
  const requestedLayout = schemaVersion === 2
    ? (METRIC_CARD_LAYOUTS.has(persistedLayout as MetricCardLayoutIntent) ? persistedLayout as MetricCardLayoutIntent : 'hero-support-2')
    : (legacyLayout ? legacyMap[legacyLayout] : 'hero-support-1');
  return {
    metricItems,
    metricCardLayout: (legacyLayout ?? (schemaVersion === 2 ? requestedLayout : 'hero-support')) as MetricCardLayout,
    schemaVersion,
    persistedLayout,
    requestedLayout,
    ...(legacyLayout ? { legacyLayout } : {}),
    ...(legacyLayout === 'vertical-strip' ? { legacyMode: 'legacy-vertical' as const } : {}),
  };
}

export function serializeMetricCardConfig(
  config: ReturnType<typeof normalizeMetricCardConfig>,
  options: { layoutSelectionChanged: boolean; selectedLayout?: MetricCardLayoutIntent },
): Record<string, unknown> {
  if (options.layoutSelectionChanged) {
    return {
      metricItems: structuredClone(config.metricItems),
      metricCardSchemaVersion: 2,
      metricCardLayout: options.selectedLayout ?? config.requestedLayout,
    };
  }
  return {
    metricItems: structuredClone(config.metricItems),
    ...(config.schemaVersion === 2 ? { metricCardSchemaVersion: 2 } : {}),
    metricCardLayout: config.persistedLayout,
  };
}

function layoutColumns(layout: MetricCardLayoutIntent, itemCount: number, legacyMode?: LegacyMetricLayoutMode): number {
  if (legacyMode === 'legacy-vertical') return 1;
  if (layout === 'default-flow' || layout === 'hero-support-1' || layout === 'hero-support-2') return 1;
  if (layout === 'equal-pair') return Math.min(2, Math.max(1, itemCount));
  if (layout === 'equal-strip') return Math.min(4, Math.max(1, itemCount));
  if (layout === 'hero-support-3') return itemCount > 1 ? Math.min(3, itemCount - 1) : 1;
  return 1;
}

function resolvedMode(layout: MetricCardLayoutIntent, legacyMode?: LegacyMetricLayoutMode): ResolvedMetricLayoutMode {
  if (legacyMode === 'legacy-vertical') return 'legacy-vertical';
  if (layout === 'hero-support-1') return 'hero-1';
  if (layout === 'hero-support-2') return 'hero-2';
  if (layout === 'hero-support-3') return 'hero-3';
  if (layout === 'equal-pair') return 'equal-pair';
  if (layout === 'equal-strip') return 'equal-strip';
  return 'default-grid';
}

export function solveMetricCardLayout(input: {
  layout: MetricCardLayoutIntent;
  itemCount: number;
  metrics: RenderMetrics;
  spacing: number;
  legacyMode?: LegacyMetricLayoutMode;
}): MetricLayoutSolution {
  const count = Math.max(0, Math.min(8, Math.trunc(input.itemCount)));
  const gap = Math.max(8, input.spacing);
  const columns = Math.max(1, layoutColumns(input.layout, count, input.legacyMode));
  const isHero = input.layout.startsWith('hero-support') && count > 1 && input.legacyMode !== 'legacy-vertical';
  const supportCount = isHero ? count - 1 : count;
  const supportRows = Math.max(1, Math.ceil(supportCount / columns));
  const rows = isHero ? supportRows + 1 : supportRows;
  const minWidth = input.legacyMode === 'legacy-vertical'
    ? 104
    : input.layout === 'default-flow' ? 180
      : input.layout === 'hero-support-1' || input.layout === 'hero-support-2' ? 240
        : input.layout === 'hero-support-3' ? 240
          : columns === 4 ? 464 : columns === 2 ? 240 : 104;
  const minHeight = input.layout === 'default-flow'
    ? Math.max(100, count * 44 + Math.max(0, count - 1) * 8)
    : input.layout === 'hero-support-1' || input.layout === 'hero-support-2'
      ? Math.max(100, 72 + Math.max(0, count - 1) * 40 + Math.max(0, count - 1) * 8)
      : input.layout === 'hero-support-3'
        ? 168
        : input.layout === 'equal-pair'
          ? rows === 1 ? 100 : rows * 80 + (rows - 1) * gap
        : rows === 1 ? 100 : rows === 2 ? 184 : rows * 76 + (rows - 1) * 12;
  const minVisualSize = { width: minWidth, height: minHeight };
  const belowMin = input.metrics.visualSize.width < minWidth || input.metrics.visualSize.height < minHeight;
  if (belowMin && count > 0) {
    const width = Math.max(1, input.metrics.visualSize.width);
    const height = Math.max(1, input.metrics.visualSize.height);
    const compactGap = Math.min(gap, Math.max(0, Math.floor(height * 0.025)));
    const availableHeight = Math.max(1, height - Math.max(0, count - 1) * compactGap);
    const itemHeight = Math.max(1, availableHeight / count);
    const itemRects = Array.from({ length: count }, (_, index) => ({
      x: 0,
      y: index * (itemHeight + compactGap),
      width,
      height: index === count - 1
        ? Math.max(1, height - index * (itemHeight + compactGap))
        : itemHeight,
    }));
    return { requestedLayout: input.layout, resolvedMode: 'stacked-fit', columns: 1, rows: count, compact: true, itemRects, minVisualSize, overflow: 'none', contentVisualHeight: height };
  }

  const width = input.metrics.visualSize.width;
  const height = input.metrics.visualSize.height;
  const itemRects: MetricRect[] = [];
  if (isHero && count > 0) {
    const fullWidthSupportRows = input.layout === 'hero-support-1' || input.layout === 'hero-support-2';
    if (fullWidthSupportRows) {
      const totalGap = gap * supportCount;
      const availableHeight = height - totalGap;
      const heroHeight = Math.floor(availableHeight * 0.5);
      const supportHeight = supportCount > 0 ? (availableHeight - heroHeight) / supportCount : 0;
      itemRects.push({ x: 0, y: 0, width, height: heroHeight });
      for (let index = 1; index < count; index += 1) {
        const supportIndex = index - 1;
        itemRects.push({
          x: 0,
          y: heroHeight + gap + supportIndex * (supportHeight + gap),
          width,
          height: supportHeight,
        });
      }
    } else {
      const supportRowCount = Math.max(1, Math.ceil(supportCount / columns));
      const heroHeight = Math.floor((height - gap) * 0.58);
      const supportAreaHeight = height - heroHeight - gap;
      const supportHeight = (supportAreaHeight - gap * (supportRowCount - 1)) / supportRowCount;
      const supportWidth = (width - gap * (columns - 1)) / columns;
      itemRects.push({ x: 0, y: 0, width, height: heroHeight });
      for (let index = 1; index < count; index += 1) {
        const supportIndex = index - 1;
        itemRects.push({
          x: (supportIndex % columns) * (supportWidth + gap),
          y: heroHeight + gap + Math.floor(supportIndex / columns) * (supportHeight + gap),
          width: supportWidth,
          height: supportHeight,
        });
      }
    }
  } else {
    const rowCount = Math.max(1, Math.ceil(count / columns));
    const cellWidth = (width - gap * (columns - 1)) / columns;
    const cellHeight = (height - gap * (rowCount - 1)) / rowCount;
    for (let index = 0; index < count; index += 1) {
      const spansOddPairTail = input.layout === 'equal-pair'
        && columns === 2
        && count % 2 === 1
        && index === count - 1;
      itemRects.push({
        x: spansOddPairTail ? 0 : (index % columns) * (cellWidth + gap),
        y: Math.floor(index / columns) * (cellHeight + gap),
        width: spansOddPairTail ? width : cellWidth,
        height: cellHeight,
      });
    }
  }
  return { requestedLayout: input.layout, resolvedMode: resolvedMode(input.layout, input.legacyMode), columns, rows, compact: width < 360 || height < 184, ...(isHero ? { heroIndex: 0 } : {}), itemRects, minVisualSize, overflow: 'none', contentVisualHeight: height };
}

export function metricMinLogicalSize(solution: MetricLayoutSolution, metrics: RenderMetrics) {
  return { width: solution.minVisualSize.width / metrics.renderScale, height: solution.minVisualSize.height / metrics.renderScale };
}

export type MetricTypographySolution = {
  titleFontSize: number; valueFontSize: number; unitFontSize: number; statusFontSize: number;
  titleLineHeight: number; valueLineHeight: number; unitLineHeight: number; statusLineHeight: number; contentOverflow: boolean;
  labelFontSize?: number; itemInlinePadding?: number; itemColumnGap?: number; unitGap?: number;
  contentLayout: 'inline' | 'stacked'; itemBlockPadding?: number; itemRowGap?: number;
};

export function solveMetricTypography(input: {
  metrics: RenderMetrics;
  layout: MetricLayoutSolution;
  items: Array<{ label: string; fullText: string; unit?: string; status?: string }>;
  unitRatio: number;
  measureText: (request: { text: string; family?: string; weight?: number; size: number }) => number;
}): MetricTypographySolution[] {
  const semanticTypography = resolveChartTypography(input.metrics.logicalSize);
  return input.layout.itemRects.map((rect, index) => {
    const item = input.items[index] ?? { label: '', fullText: '' };
    const semanticCaptionFontSize = semanticTypography.annotation;
    const semanticCaptionLineHeight = semanticCaptionFontSize * 1.4;
    const stackedBlockPadding = 2;
    const stackedRowGap = 1;
    const stackedBorderBudget = 2;
    const minimumStackedValueFontSize = 18;
    const minimumStackedHeight = semanticCaptionLineHeight
      + minimumStackedValueFontSize * 1.2
      + stackedBlockPadding * 2
      + stackedRowGap
      + stackedBorderBudget;
    const contentLayout = input.layout.resolvedMode === 'stacked-fit' && rect.height >= minimumStackedHeight
      ? 'stacked'
      : 'inline';
    if (contentLayout === 'stacked') {
      const itemInlinePadding = 12;
      const itemColumnGap = 12;
      const unitGap = 4;
      const available = Math.max(1, rect.width - itemInlinePadding * 2);
      const titleFontSize = semanticCaptionFontSize;
      const labelFontSize = semanticCaptionFontSize;
      const statusFontSize = semanticCaptionFontSize;
      const titleLineHeight = semanticCaptionLineHeight;
      const statusLineHeight = statusFontSize * 1.4;
      const valueHeightBudget = Math.max(
        minimumStackedValueFontSize * 1.2,
        rect.height - titleLineHeight - stackedBlockPadding * 2 - stackedRowGap - stackedBorderBudget,
      );
      const valueFontMax = Math.min(30, Math.floor(valueHeightBudget / 1.2));
      const valueFontMin = Math.min(valueFontMax, minimumStackedValueFontSize);
      const statusWidth = item.status
        ? input.measureText({ text: item.status, weight: 700, size: statusFontSize })
        : 0;
      const valueWidthBudget = Math.max(1, available - (item.status ? itemColumnGap + statusWidth : 0));
      let valueFontSize = valueFontMax;
      while (
        valueFontSize > valueFontMin
        && input.measureText({ text: item.fullText, weight: 700, size: valueFontSize }) > valueWidthBudget
      ) valueFontSize -= 1;
      const valueLineHeight = valueFontSize * 1.2;
      const unitFontSize = Math.max(semanticCaptionFontSize, valueFontSize * input.unitRatio);
      const contentOverflow = input.measureText({ text: item.label, size: labelFontSize }) > available
        || input.measureText({ text: item.fullText, weight: 700, size: valueFontSize }) > valueWidthBudget
        || titleLineHeight + valueLineHeight + stackedBlockPadding * 2 + stackedRowGap + stackedBorderBudget > rect.height;
      return {
        titleFontSize,
        valueFontSize,
        unitFontSize,
        statusFontSize,
        titleLineHeight,
        valueLineHeight,
        unitLineHeight: unitFontSize * 1.2,
        statusLineHeight,
        labelFontSize,
        itemInlinePadding,
        itemColumnGap,
        unitGap,
        contentLayout,
        itemBlockPadding: stackedBlockPadding,
        itemRowGap: stackedRowGap,
        contentOverflow,
      };
    }
    const hero = rect.width >= 320 && rect.height >= 150;
    const tiny = rect.height < 24 || rect.width < 120;
    const itemInlinePadding = tiny ? Math.min(4, Math.max(1, Math.floor(rect.width * 0.02))) : 12;
    const itemColumnGap = tiny ? Math.min(6, Math.max(2, Math.floor(rect.width * 0.04))) : 12;
    const unitGap = tiny ? 2 : 4;
    const widthMax = hero ? 48 : rect.width >= 200 ? 36 : 30;
    const verticalBudget = Math.max(6, rect.height - (tiny ? 1 : 8));
    const heightMax = Math.max(tiny ? 6 : 18, Math.floor(verticalBudget / 1.2));
    const max = Math.min(widthMax, heightMax);
    const min = Math.min(max, hero ? 30 : tiny ? 5.5 : 18);
    const available = Math.max(1, rect.width - itemInlinePadding * 2);
    let valueFontSize = max;
    while (valueFontSize > min && input.measureText({ text: item.fullText, weight: 700, size: valueFontSize }) > available) valueFontSize -= 1;
    const baseTitleFontSize = Math.max(tiny ? 5.5 : 11, Math.min(tiny ? 10 : 14, rect.width / 16, verticalBudget / 1.4));
    let labelFontSize = tiny
      ? Math.min(baseTitleFontSize, valueFontSize)
      : Math.max(baseTitleFontSize, Math.min(20, valueFontSize * 0.68));
    const minLabelFontSize = tiny ? Math.min(labelFontSize, 5.5) : 11;
    const compactValueWidth = (size: number) => (
      input.measureText({ text: item.fullText, weight: 700, size })
      + (item.unit ? unitGap : 0)
    );
    const compactLabelWidth = (size: number) => input.measureText({ text: item.label, size });
    let statusFontSize = Math.max(tiny ? 5.5 : 11, Math.min(tiny ? 10 : 13, labelFontSize, verticalBudget / 1.4));
    const compactStatusWidth = (size: number) => (
      item.status ? input.measureText({ text: item.status, weight: 700, size }) : 0
    );
    const compactGapCount = item.status ? 2 : 1;
    const compactInlineBudget = Math.max(1, available - itemColumnGap * compactGapCount);
    if (tiny) {
      let guard = 0;
      while (
        guard < 80
        && compactLabelWidth(labelFontSize) + compactValueWidth(valueFontSize) + compactStatusWidth(statusFontSize) > compactInlineBudget
        && (labelFontSize > minLabelFontSize || valueFontSize > min || statusFontSize > minLabelFontSize)
      ) {
        const labelWidth = compactLabelWidth(labelFontSize);
        const valueWidth = compactValueWidth(valueFontSize);
        const statusWidth = compactStatusWidth(statusFontSize);
        if (statusWidth >= labelWidth && statusWidth >= valueWidth && statusFontSize > minLabelFontSize) {
          statusFontSize = Math.max(minLabelFontSize, statusFontSize - 0.5);
        } else if ((labelWidth >= valueWidth || valueFontSize <= min) && labelFontSize > minLabelFontSize) {
          labelFontSize = Math.max(minLabelFontSize, labelFontSize - 0.5);
        } else if (valueFontSize > min) {
          valueFontSize = Math.max(min, valueFontSize - 0.5);
          labelFontSize = Math.min(labelFontSize, valueFontSize);
          statusFontSize = Math.min(statusFontSize, valueFontSize);
        } else {
          break;
        }
        guard += 1;
      }
    }
    const titleFontSize = tiny ? labelFontSize : semanticCaptionFontSize;
    if (!tiny) {
      labelFontSize = semanticCaptionFontSize;
      statusFontSize = semanticCaptionFontSize;
    }
    const titleLineHeight = Math.min(rect.height, titleFontSize * (tiny ? 1.15 : 1.4));
    const valueLineHeight = Math.min(rect.height, valueFontSize * (tiny ? 1.15 : 1.2));
    const statusLineHeight = Math.min(rect.height, statusFontSize * (tiny ? 1.15 : 1.4));
    const contentOverflow = tiny
      ? compactLabelWidth(labelFontSize) + compactValueWidth(valueFontSize) + compactStatusWidth(statusFontSize) > compactInlineBudget
        || titleLineHeight > rect.height
        || valueLineHeight > rect.height
        || statusLineHeight > rect.height
      : input.measureText({ text: item.fullText, weight: 700, size: valueFontSize }) > available
        || titleLineHeight > rect.height
        || valueLineHeight > rect.height
        || statusLineHeight > rect.height;
    const unitFontSize = tiny
      ? valueFontSize * input.unitRatio
      : Math.max(semanticCaptionFontSize, valueFontSize * input.unitRatio);
    return {
      titleFontSize, valueFontSize, unitFontSize, statusFontSize,
      titleLineHeight, valueLineHeight, unitLineHeight: unitFontSize * 1.2, statusLineHeight,
      labelFontSize,
      itemInlinePadding,
      itemColumnGap,
      unitGap,
      contentLayout,
      contentOverflow,
    };
  });
}


function unitFactor(unit: unknown, rawValue: number): number {
  const normalized = cleanText(unit).toLowerCase();
  if (normalized === 'yi' || normalized.includes('亿')) return 100_000_000;
  if (normalized === 'wan' || normalized.includes('万')) return 10_000;
  if (normalized === 'qian' || normalized === 'thousand' || normalized.includes('千')) return 1_000;
  if (normalized === 'auto') {
    if (Math.abs(rawValue) >= 100_000_000) return 100_000_000;
    if (Math.abs(rawValue) >= 10_000) return 10_000;
  }
  return 1;
}

export function metricDisplayNumber(rawValue: unknown, item: Partial<MetricCardItem> = {}): number | null {
  if (rawValue === null || rawValue === undefined || rawValue === '') return null;
  const numericValue = Number(rawValue);
  if (!Number.isFinite(numericValue)) return null;
  const decimalValue = Number(item.decimalPlaces);
  const decimalPlaces = Number.isFinite(decimalValue)
    ? Math.min(6, Math.max(0, Math.floor(decimalValue)))
    : 0;
  const displayValue = numericValue / unitFactor(item.unit, numericValue);
  return Number(displayValue.toFixed(decimalPlaces));
}

export function resolveMetricRowValue(
  row: Record<string, unknown> | null | undefined,
  item: Partial<MetricCardItem> & Record<string, unknown> = {},
  seriesFallback?: unknown,
): unknown {
  const candidates = [
    item.field,
    item.alias,
    item.outputName,
    item.name,
    item.displayName,
    item.field ? `${item.field}(${item.aggregation || 'SUM'})` : '',
  ].map((value) => cleanText(value)).filter(Boolean);

  if (row) {
    for (const key of candidates) {
      const value = row[key];
      if (value !== undefined && value !== null && value !== '') return value;
    }
  }

  return seriesFallback !== undefined && seriesFallback !== null && seriesFallback !== ''
    ? seriesFallback
    : undefined;
}

function matchesRule(displayValue: number, rule: MetricConditionalRule): boolean {
  if (rule.operator === 'between') {
    if (!Array.isArray(rule.value)) return false;
    const lower = Number(rule.value[0]);
    const upper = Number(rule.value[1]);
    return Number.isFinite(lower) && Number.isFinite(upper)
      && displayValue >= Math.min(lower, upper)
      && displayValue <= Math.max(lower, upper);
  }

  const threshold = Number(rule.value);
  if (!Number.isFinite(threshold)) return false;
  if (rule.operator === 'gt') return displayValue > threshold;
  if (rule.operator === 'gte') return displayValue >= threshold;
  if (rule.operator === 'lt') return displayValue < threshold;
  if (rule.operator === 'lte') return displayValue <= threshold;
  return displayValue === threshold;
}

export function resolveMetricConditionalStyle(
  displayValue: number | null,
  rules: MetricConditionalRule[] = [],
): Partial<MetricConditionalRule> {
  if (displayValue === null || !Number.isFinite(displayValue)) return {};
  const matchedRule = rules.find((rule) => matchesRule(displayValue, rule));
  if (!matchedRule) return {};

  const style: Partial<MetricConditionalRule> = {};
  if (typeof matchedRule.textColor === 'string') style.textColor = matchedRule.textColor;
  if (typeof matchedRule.backgroundColor === 'string') style.backgroundColor = matchedRule.backgroundColor;
  if (matchedRule.icon) style.icon = matchedRule.icon;
  if (typeof matchedRule.bold === 'boolean') style.bold = matchedRule.bold;
  return style;
}
