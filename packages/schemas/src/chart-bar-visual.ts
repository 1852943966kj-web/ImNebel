export type ChartBarVisualSpec = {
  radius?: number;
  widthMode?: 'auto' | 'fixed';
  fixedWidth?: number;
  seriesGapPercent?: number;
  categoryGapPercent?: number;
  /** @deprecated Legacy ChartSpec compatibility; use fixedWidth + widthMode. */
  maxWidth?: number | 'auto';
  /** @deprecated Legacy ChartSpec compatibility; use seriesGapPercent. */
  gapPercent?: number;
  fillMode?: 'solid' | 'gradient' | 'glass';
};

function cleanText(value: unknown): string {
  return String(value ?? '').trim();
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

function optionalFiniteNumber(value: unknown): number | undefined {
  if (value === undefined || value === null || cleanText(value) === '') return undefined;
  const number = Number(value);
  return Number.isFinite(number) ? number : undefined;
}

function optionalClampedNumber(value: unknown, minimum: number, maximum: number): number | undefined {
  const number = optionalFiniteNumber(value);
  return number === undefined ? undefined : Math.max(minimum, Math.min(maximum, number));
}

function optionalPercent(value: unknown, maximum: number): number | undefined {
  const text = cleanText(value);
  if (!text) return undefined;
  const numericText = text.endsWith('%') ? text.slice(0, -1).trim() : text;
  if (!numericText) return undefined;
  const number = Number(numericText);
  return Number.isFinite(number) ? Math.max(0, Math.min(maximum, number)) : undefined;
}

export function barVisualOverridesFromViewConfig(
  viewConfig: Record<string, unknown>,
): ChartBarVisualSpec | undefined {
  const customStyle = asRecord(viewConfig.customStyle);
  const result: ChartBarVisualSpec = {};

  const radius = optionalClampedNumber(
    viewConfig.barRadius ?? customStyle.barRadius,
    0,
    Number.MAX_SAFE_INTEGER,
  );
  if (radius !== undefined) result.radius = radius;

  const seriesGapPercent = optionalPercent(viewConfig.barGap ?? customStyle.barGap, 100);
  if (seriesGapPercent !== undefined) result.seriesGapPercent = seriesGapPercent;

  const categoryGapPercent = optionalPercent(
    viewConfig.barCategoryGap ?? customStyle.barCategoryGap,
    80,
  );
  if (categoryGapPercent !== undefined) result.categoryGapPercent = categoryGapPercent;

  const explicitMode = cleanText(
    viewConfig.barWidthMode ?? customStyle.barWidthMode,
  ).toLowerCase();
  const fixedWidth = optionalClampedNumber(
    viewConfig.barMaxWidth ?? customStyle.barMaxWidth,
    8,
    96,
  );
  if (explicitMode === 'auto') {
    result.widthMode = 'auto';
  } else if (explicitMode === 'fixed' || fixedWidth !== undefined) {
    result.widthMode = 'fixed';
    if (fixedWidth !== undefined) result.fixedWidth = fixedWidth;
  }

  const fillMode = cleanText(viewConfig.barFillMode ?? customStyle.barFillMode);
  if (fillMode === 'solid' || fillMode === 'gradient' || fillMode === 'glass') {
    result.fillMode = fillMode;
  }

  return Object.keys(result).length > 0 ? result : undefined;
}

export function normalizeChartBarVisualSpec(
  viewConfig: Record<string, unknown>,
): ChartBarVisualSpec {
  const analysisVisualDefaults = asRecord(viewConfig.analysisVisualDefaults);
  const explicitVisual = asRecord(viewConfig.visual);
  const nestedBar = {
    ...asRecord(analysisVisualDefaults.bar),
    ...asRecord(explicitVisual.bar),
  };
  const legacyBar = barVisualOverridesFromViewConfig(viewConfig);
  const hasDeprecatedMaxWidth = Object.prototype.hasOwnProperty.call(nestedBar, 'maxWidth');
  const hasDeprecatedAuto = hasDeprecatedMaxWidth
    && cleanText(nestedBar.maxWidth).toLowerCase() === 'auto';
  const deprecatedMaxWidth = hasDeprecatedAuto
    ? undefined
    : optionalClampedNumber(nestedBar.maxWidth, 8, 96);
  const rawFixedWidth = nestedBar.fixedWidth
    ?? deprecatedMaxWidth
    ?? (hasDeprecatedAuto ? undefined : legacyBar?.fixedWidth);
  const hasCanonicalWidthMode = Object.prototype.hasOwnProperty.call(nestedBar, 'widthMode');
  const canonicalWidthMode = cleanText(nestedBar.widthMode).toLowerCase();
  const widthMode = hasCanonicalWidthMode
    ? canonicalWidthMode === 'fixed' ? 'fixed' : 'auto'
    : hasDeprecatedAuto
      ? 'auto'
      : deprecatedMaxWidth !== undefined || legacyBar?.widthMode === 'fixed'
        ? 'fixed'
        : 'auto';
  const fixedWidth = cleanText(rawFixedWidth)
    ? optionalClampedNumber(rawFixedWidth, 8, 96)
    : undefined;
  const fillMode = cleanText(nestedBar.fillMode ?? legacyBar?.fillMode);

  return {
    radius: optionalClampedNumber(
      nestedBar.radius ?? legacyBar?.radius,
      0,
      Number.MAX_SAFE_INTEGER,
    ),
    widthMode,
    fixedWidth: fixedWidth ?? (widthMode === 'fixed' ? 24 : undefined),
    seriesGapPercent: optionalPercent(
      nestedBar.seriesGapPercent
        ?? nestedBar.gapPercent
        ?? legacyBar?.seriesGapPercent,
      100,
    ),
    categoryGapPercent: optionalPercent(
      nestedBar.categoryGapPercent
        ?? legacyBar?.categoryGapPercent,
      80,
    ),
    fillMode: fillMode === 'glass' ? 'glass' : fillMode === 'solid' ? 'solid' : 'gradient',
  };
}
