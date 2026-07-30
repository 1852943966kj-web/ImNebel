import type {
  DashboardRenderTokens,
  DashboardThemeRuntimeSnapshot,
  DashboardVisualOverrides,
} from "./dashboard-theme.js";
import { barVisualOverridesFromViewConfig } from "./chart-bar-visual.js";
import type { ChartSpec, ChartVisualSpec, QueryPlan, QuerySort } from "./chart-runtime.js";

export type RevisionString = string;

export type DashboardPublishSummary = {
  dashboardId: string;
  dashboardName: string;
  publishStatus: 'draft' | 'pending' | 'published' | 'offline';
  publishRevision: string | null;
  dataBindingStatus: 'ready' | 'missing' | 'invalid';
  catalogSummary: { id: string | null; name: string; configured: boolean };
  categorySummary: { id: string | null; name: string; configured: boolean };
  audienceSummary: { roleCount: number; departmentCount: number; userCount: number };
  allowExport: boolean;
  inheritDataRule: boolean;
  publishedAt: string | null;
  blockingIssues: Array<{ code: string; message: string }>;
  updatedAt: string;
};

export type SyncIssueCode =
  | "REFERENCE_MISSING"
  | "STEP_MISSING"
  | "FIELD_MISSING"
  | "SOURCE_UNAVAILABLE"
  | "SOURCE_REF_REQUIRED"
  | "SOURCE_REF_INVALID"
  | "SOURCE_ASSET_MISMATCH"
  | "INVALID_DASHBOARD_OVERRIDE";

export type AnalysisFilter = {
  field: string;
  operator: string;
  value: unknown;
};

export type DashboardChartSourceRef = {
  kind: "analysisChart";
  analysisTableId: string;
  analysisStepId: string;
  chartAssetId: string;
  sourceRevision: RevisionString;
  sourceFingerprint: string;
};

export type DashboardChartOverrides = {
  titleOverride?: string;
  visual?: Partial<ChartVisualSpec>;
  /** @deprecated Legacy stored override compatibility only. New writers must omit this field. */
  themeRole?: "hero" | "panel" | "compact" | "table" | "metric";
  lockSourceRevision?: boolean;
  layoutVariant?: DashboardLayoutMode;
  layoutSlot?: string | null;
  layoutGeometryCustomized?: boolean;
  layoutGeometries?: Partial<Record<DashboardLayoutMode, {
    x: number;
    y: number;
    sizeX: number;
    sizeY: number;
  }>>;
};

export type DashboardChartOverrideDiagnostic = {
  code:
    | "DASHBOARD_OVERRIDE_UNKNOWN_KEY"
    | "DASHBOARD_OVERRIDE_INVALID_VALUE"
    | "DASHBOARD_VISUAL_OVERRIDE_UNKNOWN_KEY"
    | "DASHBOARD_VISUAL_OVERRIDE_QUERY_FIELD";
  path: string;
  message: string;
};

export type DashboardChartOverrideValidationResult = {
  valid: boolean;
  diagnostics: DashboardChartOverrideDiagnostic[];
};

export type AnalysisMeasure = {
  field: string;
  displayName?: string;
  aggregation: string;
  metricKind?: "value" | "ratio";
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
};

export type AnalysisChartDefinition = {
  sourceRef: DashboardChartSourceRef;
  analysisTableId: string;
  analysisStepId: string;
  datasetId: string;
  inputNodeId: string;
  chartType: string;
  title: string;
  xField: string[];
  yFields: AnalysisMeasure[];
  barMeasures: AnalysisMeasure[];
  lineMeasures: AnalysisMeasure[];
  tableFields: string[];
  metricItems: AnalysisMeasure[];
  metricCardLayout: string;
  bubbleSizeField: string;
  sortField: string;
  sortDirection: string;
  analysisFilters: AnalysisFilter[];
  analysisVisualDefaults: Record<string, unknown>;
  sourceRevision: RevisionString;
  sourceFingerprint: string;
};

export type AnalysisChartAsset = {
  id: string;
  title: string;
  chartType: string;
  sourceRef: DashboardChartSourceRef;
  chartSpec: ChartSpec;
  queryPlan: QueryPlan;
  outputFields: string[];
  displayName: string;
  visualDefaults: Record<string, unknown>;
  referenceCount: number;
  fieldsLockedInDashboard: true;
  previewModes: ["analysis", "dashboard-panel", "dashboard-hero", "compact-card"];
  diagnostics?: Array<{ code: string; message: string; field?: string }>;
};

export type DashboardDefinitionBinding = {
  sourceRef?: DashboardChartSourceRef;
  analysisTableId?: string;
  analysisStepId?: string;
  sourceRevision?: RevisionString;
  sourceFingerprint?: string;
  titleOverride?: string | null;
  dashboardOverrides?: DashboardChartOverrides;
  dashboardFilterBindings?: Array<{ filterId: string; targetField: string }>;
  dashboardVisualOverrides?: DashboardVisualOverrides;
  metricCardLayout?: string;
  metricCardSchemaVersion?: number;
};

export const DASHBOARD_BINDING_KEYS = [
  "analysisTableId",
  "analysisStepId",
  "sourceRevision",
  "sourceFingerprint",
  "titleOverride",
  "dashboardOverrides",
  "dashboardFilterBindings",
  "metricCardLayout",
  "metricCardSchemaVersion",
] as const;

export const ANALYSIS_OWNED_KEYS = [
  "datasetId",
  "sourceRef",
  "inputNodeId",
  "chartType",
  "title",
  "xField",
  "yFields",
  "barMeasures",
  "lineMeasures",
  "tableFields",
  "metricItems",
  "metricCardLayout",
  "bubbleSizeField",
  "sortField",
  "sortDirection",
  "analysisFilters",
  "analysisVisualDefaults",
] as const;

export type DashboardComponentRevisionContext = {
  componentId: string;
  definitionRevision: RevisionString;
  dataDependencyRevision: RevisionString;
};

export type DashboardRevisionContext = {
  dashboardId: string;
  dashboardConfigRevision: RevisionString;
  journalRevision: RevisionString;
  analysisSetFingerprint: string;
  dataRevision: RevisionString;
  dataUpdatedAt?: string;
  permissionRevision: RevisionString;
  publishRevision?: RevisionString;
  components: DashboardComponentRevisionContext[];
};

export type RevisionSurface = "admin" | "portal";

export type RevisionContextOptions = {
  surface?: RevisionSurface;
  publishRevision?: RevisionString;
};

export type DashboardSyncIssue = {
  componentId: string;
  code: SyncIssueCode;
  message: string;
  missingFields: string[];
  retryable: boolean;
  sourceRevision?: RevisionString;
};

export type DashboardRevisionResponse = DashboardRevisionContext & {
  definitionChangedIds: string[];
  dataChangedIds: string[];
  removedIds: string[];
  requiresConfigReload: boolean;
  syncIssues: DashboardSyncIssue[];
};

export type FrozenComponentQueryPlan = {
  componentId: string;
  analysisTableId: string;
  inputNodeId: string;
  flowSnapshot: unknown;
  requiredFields: string[];
  analysisFilters: AnalysisFilter[];
  orderBy?: QuerySort[];
  sort?: { field: string; direction?: "asc" | "desc" | string };
};

export type DashboardFilterControlType = "select" | "checkbox" | "input" | "dateRange";

export type DashboardFilterOption = {
  label: string;
  value: unknown;
};

export type DashboardFilterFieldOptionSource = {
  mode: "field";
  sourceType: "analysis" | "dataset";
  sourceId: string;
  sourceTableName?: string;
  analysisStepId?: string;
  inputNodeId?: string;
  field: string;
};

export type DashboardFilterStaticOptionSource = {
  mode: "static";
  options: DashboardFilterOption[];
};

export type DashboardFilterOptionSource =
  | DashboardFilterFieldOptionSource
  | DashboardFilterStaticOptionSource;

export type DashboardFilterTargetMapping = {
  componentId: string;
  field: string;
  sourceType?: "analysis" | "dataset";
  sourceId?: string;
  sourceTableName?: string;
  status?: "ok" | "missing";
};

export type DashboardFilterConfigContract = {
  filterType: DashboardFilterControlType;
  optionSource: DashboardFilterOptionSource;
  targetMappings: DashboardFilterTargetMapping[];
  [key: string]: unknown;
};

type DashboardFilterConfigInput = Record<string, unknown> & {
  filterType?: unknown;
  field?: unknown;
  datasetId?: unknown;
  analysisTableId?: unknown;
  sourceType?: unknown;
  sourceId?: unknown;
  sourceTableName?: unknown;
  analysisStepId?: unknown;
  inputNodeId?: unknown;
  options?: unknown;
  optionSource?: unknown;
  targetMappings?: unknown;
};

function filterText(value: unknown): string {
  return String(value ?? "").trim();
}

function shouldKeepFilterSourceTableName(
  sourceType: "analysis" | "dataset",
  analysisStepId: string,
  inputNodeId: string,
): boolean {
  return sourceType !== "analysis" || (!analysisStepId && !inputNodeId);
}

function normalizeDashboardFilterOptions(value: unknown): DashboardFilterOption[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) return [];
    const option = item as Record<string, unknown>;
    if (!Object.prototype.hasOwnProperty.call(option, "value")) return [];
    const normalizedValue = typeof option.value === "string" ? option.value.trim() : option.value;
    if (normalizedValue === undefined || normalizedValue === "") return [];
    const label = filterText(option.label) || filterText(normalizedValue);
    if (!label) return [];
    return [{ label, value: normalizedValue }];
  });
}

export function normalizeDashboardFilterTargetMappings(value: unknown): DashboardFilterTargetMapping[] {
  if (!Array.isArray(value)) return [];
  const mappings = new Map<string, DashboardFilterTargetMapping>();
  for (const item of value) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const source = item as Record<string, unknown>;
    const componentId = filterText(source.componentId);
    if (!componentId || mappings.has(componentId)) continue;
    const sourceType = source.sourceType === "analysis" || source.sourceType === "dataset"
      ? source.sourceType
      : undefined;
    const sourceId = filterText(source.sourceId);
    const sourceTableName = filterText(source.sourceTableName);
    mappings.set(componentId, {
      componentId,
      field: filterText(source.field),
      ...(sourceType ? { sourceType } : {}),
      ...(sourceId ? { sourceId } : {}),
      ...(sourceTableName ? { sourceTableName } : {}),
      ...(source.status === "missing" ? { status: "missing" as const } : { status: "ok" as const }),
    });
  }
  return [...mappings.values()];
}

function legacyFilterSource(config: DashboardFilterConfigInput): {
  sourceType: "analysis" | "dataset";
  sourceId: string;
  sourceTableName?: string;
} {
  const mappings = normalizeDashboardFilterTargetMappings(config.targetMappings)
    .filter((mapping) => mapping.sourceType && mapping.sourceId);
  const uniqueSources = new Map<string, DashboardFilterTargetMapping>();
  for (const mapping of mappings) {
    uniqueSources.set(
      `${mapping.sourceType}:${mapping.sourceId}:${mapping.sourceTableName ?? ""}`,
      mapping,
    );
  }
  const inferred = uniqueSources.size === 1 ? [...uniqueSources.values()][0] : undefined;
  const analysisTableId = filterText(config.analysisTableId);
  const datasetId = filterText(config.datasetId);
  const explicitType = config.sourceType === "analysis" || config.sourceType === "dataset"
    ? config.sourceType
    : undefined;
  if (inferred) {
    return {
      sourceType: inferred.sourceType!,
      sourceId: inferred.sourceId!,
      ...(inferred.sourceTableName ? { sourceTableName: inferred.sourceTableName } : {}),
    };
  }
  if (uniqueSources.size > 1) {
    const sourceTypes = new Set([...uniqueSources.values()].map((mapping) => mapping.sourceType));
    const consensusType = sourceTypes.size === 1
      ? [...sourceTypes][0]
      : explicitType;
    return {
      sourceType: consensusType === "analysis" ? "analysis" : "dataset",
      sourceId: "",
    };
  }
  const sourceType = explicitType
    ?? (analysisTableId ? "analysis" : datasetId ? "dataset" : "dataset");
  const sourceId = filterText(config.sourceId) || analysisTableId || datasetId || "";
  const sourceTableName = filterText(config.sourceTableName);
  return {
    sourceType,
    sourceId,
    ...(sourceTableName ? { sourceTableName } : {}),
  };
}

export function normalizeDashboardFilterOptionSource(
  input: DashboardFilterConfigInput = {},
): DashboardFilterOptionSource {
  const raw = input.optionSource && typeof input.optionSource === "object" && !Array.isArray(input.optionSource)
    ? input.optionSource as Record<string, unknown>
    : null;
  if (raw?.mode === "field") {
    const sourceType = raw.sourceType === "analysis" || raw.sourceType === "dataset"
      ? raw.sourceType
      : filterText(raw.analysisStepId) || filterText(input.analysisTableId)
        ? "analysis"
        : "dataset";
    const sourceTableName = filterText(raw.sourceTableName);
    const analysisStepId = filterText(raw.analysisStepId);
    const inputNodeId = filterText(raw.inputNodeId);
    return {
      mode: "field",
      sourceType,
      sourceId: filterText(raw.sourceId),
      ...(sourceTableName && shouldKeepFilterSourceTableName(sourceType, analysisStepId, inputNodeId) ? { sourceTableName } : {}),
      ...(analysisStepId ? { analysisStepId } : {}),
      ...(inputNodeId ? { inputNodeId } : {}),
      field: filterText(raw.field),
    };
  }
  if (raw?.mode === "static") {
    return { mode: "static", options: normalizeDashboardFilterOptions(raw.options) };
  }

  const field = filterText(input.field);
  if (field) {
    const source = legacyFilterSource(input);
    const analysisStepId = filterText(input.analysisStepId);
    const inputNodeId = filterText(input.inputNodeId);
    const { sourceTableName, ...sourceWithoutTable } = source;
    const normalizedSource = sourceTableName && shouldKeepFilterSourceTableName(source.sourceType, analysisStepId, inputNodeId)
      ? source
      : sourceWithoutTable;
    return {
      mode: "field",
      ...normalizedSource,
      ...(analysisStepId ? { analysisStepId } : {}),
      ...(inputNodeId ? { inputNodeId } : {}),
      field,
    };
  }
  return { mode: "static", options: normalizeDashboardFilterOptions(input.options) };
}

export function canonicalDashboardFilterConfig(
  input: DashboardFilterConfigInput = {},
): DashboardFilterConfigContract {
  const controlTypes = new Set<DashboardFilterControlType>(["select", "checkbox", "input", "dateRange"]);
  const filterType = controlTypes.has(input.filterType as DashboardFilterControlType)
    ? input.filterType as DashboardFilterControlType
    : "select";
  const {
    field: _field,
    datasetId: _datasetId,
    analysisTableId: _analysisTableId,
    sourceType: _sourceType,
    sourceId: _sourceId,
    sourceTableName: _sourceTableName,
    analysisStepId: _analysisStepId,
    inputNodeId: _inputNodeId,
    options: _options,
    fieldMapping: _fieldMapping,
    linkageTargets: _linkageTargets,
    optionSource: _optionSource,
    targetMappings: _targetMappings,
    ...rest
  } = input;
  return {
    ...rest,
    filterType,
    optionSource: normalizeDashboardFilterOptionSource(input),
    targetMappings: normalizeDashboardFilterTargetMappings(input.targetMappings)
      .sort((left, right) => left.componentId.localeCompare(right.componentId)),
  };
}

export type FrozenFilterOptionQueryPlan = {
  filterId: string;
  sourceType: "analysis" | "dataset";
  sourceId: string;
  datasetId?: string;
  sourceTableName?: string;
  analysisStepId?: string;
  inputNodeId?: string;
  field: string;
  flowSnapshot?: unknown;
  sourceRevision: RevisionString;
};

export type DashboardLayoutMode = "commandScreen" | "business";

export type DashboardPublishedComponentSnapshot = {
  componentId: string;
  sourceRef?: DashboardChartSourceRef;
  sourceRevision?: RevisionString;
  sourceFingerprint?: string;
  analysisTableId?: string;
  analysisStepId?: string;
  chartSpecSnapshot?: ChartSpec;
  queryPlanSnapshot?: QueryPlan;
  frozenQueryPlan?: FrozenComponentQueryPlan;
  dashboardOverrides?: DashboardChartOverrides;
  filterBindings?: unknown[];
  clickLinkage?: unknown;
  drilldown?: unknown;
  dataRevision: RevisionString;
  permissionRevision: RevisionString;
};

export type DashboardPublishedFieldMappingKind = "filter" | "click" | "drilldown";

export type DashboardPublishedFieldMapping = {
  kind: DashboardPublishedFieldMappingKind;
  sourceComponentId: string;
  targetComponentId: string;
  sourceAnalysisTableId: string;
  targetAnalysisTableId: string;
  sourceInputNodeId: string;
  targetInputNodeId: string;
  sourceField: string;
  targetField: string;
  compatibilityStatus: "compatible" | "invalid" | "unknown";
  invalidReason?: string;
  explicit: boolean;
};

export type DashboardPublishedRuntimeMappings = {
  filters: unknown[];
  interactions: unknown[];
  drilldowns: unknown[];
  fieldMappings: DashboardPublishedFieldMapping[];
};

export const DASHBOARD_PRESENTATION_POLICY_VERSION = "adaptive-reading-v1";

export const DASHBOARD_PRESENTATION_POLICY = {
  pagePadding: 24,
  gap: 16,
  desktopColumns: 12,
  tabletColumns: 8,
  mobileColumns: 4,
  axisFontSize: 12,
  bodyFontSize: 14,
  horizontalRowHeight: 32,
  summaryTopN: {
    rankMin: 8,
    rankMax: 20,
    pie: 8,
  },
} as const;

export type DashboardPublishBundle = {
  dashboardId: string;
  publishRevision: RevisionString;
  dashboardConfigRevision: RevisionString;
  layoutMode: DashboardLayoutMode;
  dashboardSnapshot: Record<string, unknown>;
  components: Record<string, DashboardPublishedComponentSnapshot>;
  runtimeMappings: DashboardPublishedRuntimeMappings;
  resolvedDefinitions: Record<string, AnalysisChartDefinition>;
  resolutionSnapshots: Record<string, unknown>;
  queryPlans: Record<string, FrozenComponentQueryPlan>;
  filterOptionPlans: Record<string, FrozenFilterOptionQueryPlan>;
  analysisRevisions: Record<string, RevisionString>;
  dataRevision: RevisionString;
  permissionRevision: RevisionString;
  themeSnapshot: DashboardThemeRuntimeSnapshot | DashboardRenderTokens;
  themeFingerprint: string;
  presentationPolicyVersion: typeof DASHBOARD_PRESENTATION_POLICY_VERSION;
  presentationPolicyFingerprint: string;
  presentationPolicySnapshot: typeof DASHBOARD_PRESENTATION_POLICY;
  createdAt: string;
};

type ChartDefinitionInput = {
  analysisTableId?: unknown;
  analysisStepId?: unknown;
  datasetId?: unknown;
  sourceRevision?: unknown;
  step?: {
    nodeId?: unknown;
    inputNodeId?: unknown;
    config?: Record<string, unknown>;
  };
};

function asString(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function normalizeSortDirection(value: unknown): "" | "asc" | "desc" {
  const text = asString(value).trim().toLowerCase();
  if (text === "asc" || text === "desc") return text;
  return "";
}

function asStringArray(value: unknown): string[] {
  if (Array.isArray(value))
    return value.filter((item): item is string => typeof item === "string");
  return typeof value === "string" && value ? [value] : [];
}

function asMeasures(value: unknown): AnalysisMeasure[] {
  const items = Array.isArray(value)
    ? value
    : value && typeof value === "object"
      ? [value]
      : [];
  return items.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const source = item as Record<string, unknown>;
    if (typeof source.field !== "string" || !source.field) return [];
    const measure: AnalysisMeasure = {
      field: source.field,
      aggregation: asString(source.aggregation, "SUM"),
    };
    for (const key of [
      "displayName",
      "numeratorField",
      "denominatorField",
      "numeratorAggregation",
      "denominatorAggregation",
      "unit",
      "unitSuffix",
      "valuePrefix",
      "valueSuffix",
      "color",
    ] as const) {
      if (typeof source[key] === "string") measure[key] = source[key] as string;
    }
    if (source.metricKind === "value" || source.metricKind === "ratio")
      measure.metricKind = source.metricKind;
    for (const key of [
      "decimalPlaces",
      "colorOpacity",
      "ratioMultiplier",
    ] as const) {
      if (typeof source[key] === "number") measure[key] = source[key] as number;
    }
    return [measure];
  });
}

function firstNonEmptyMeasures(...values: unknown[]): AnalysisMeasure[] {
  for (const value of values) {
    const measures = asMeasures(value);
    if (measures.length > 0) return measures;
  }
  return [];
}

function asFilters(value: unknown): AnalysisFilter[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const source = item as Record<string, unknown>;
    if (typeof source.field !== "string" || typeof source.operator !== "string")
      return [];
    return [
      { field: source.field, operator: source.operator, value: source.value },
    ];
  });
}

const DASHBOARD_CHART_OVERRIDE_KEYS = new Set([
  "titleOverride",
  "visual",
  // Legacy stored bundles remain valid, but new producers do not write this key.
  "themeRole",
  "lockSourceRevision",
  "layoutVariant",
  "layoutSlot",
  "layoutGeometryCustomized",
  "layoutGeometries",
]);

const DASHBOARD_CHART_VISUAL_OVERRIDE_KEYS = new Set([
  // Legacy nested overrides remain valid on read and roundtrip.
  "themeRole",
  "label",
  "legend",
  "axis",
  "series",
  "bar",
  "line",
  "table",
  "metric",
  "showLabel",
  "labelPosition",
  "showGridLines",
  "softenAxisLines",
  "roundedBars",
  "gaugeDisplayMode",
  "gaugePercentLabel",
  "lineSmooth",
]);

const DASHBOARD_CHART_LABEL_OVERRIDE_KEYS = new Set([
  "visible",
  "position",
]);

const DASHBOARD_CHART_QUERY_SHAPE_KEYS = new Set([
  "analysisTableId",
  "analysisStepId",
  "sourceRef",
  "sourceRevision",
  "sourceFingerprint",
  "chartSpec",
  "queryPlan",
  "dataSource",
  "dimensions",
  "measures",
  "encodings",
  "xField",
  "yFields",
  "barMeasures",
  "lineMeasures",
  "tableFields",
  "metricItems",
  "aggregation",
  "formula",
  "filters",
  "analysisFilters",
  "sort",
  "sortField",
  "sortDirection",
]);

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== "object") return false;
  try {
    return !Array.isArray(value);
  } catch {
    return false;
  }
}

function cloneChartContractValue<T>(
  input: T,
  seen = new WeakMap<object, unknown>(),
  forceCloneCurrent = false,
  forceVisualChild = false,
): T {
  if (input === null || typeof input !== "object") return input;
  if (seen.has(input)) return seen.get(input) as T;

  let isDate = false;
  try {
    isDate = input instanceof Date;
  } catch {
    // Proxies may reject prototype inspection; fall through to guarded object cloning.
  }
  if (isDate && !forceCloneCurrent) {
    try {
      const output = new Date(Date.prototype.getTime.call(input));
      seen.set(input, output);
      return output as T;
    } catch {
      // A Date proxy without a readable internal slot is handled as a generic object.
    }
  }

  let isArray = false;
  try {
    isArray = Array.isArray(input);
  } catch {
    // Revoked proxies are handled as guarded generic objects.
  }
  if (isArray) {
    let length = 0;
    try {
      const inputLength = Number(Reflect.get(input, "length"));
      if (Number.isInteger(inputLength) && inputLength >= 0 && inputLength <= 0xFFFFFFFF) {
        length = inputLength;
      }
    } catch {
      // A proxy may reject length reads; enumerable entries can still be copied.
    }
    const output: unknown[] = new Array(length);
    seen.set(input, output);
    let keys: string[];
    try {
      keys = Object.keys(input);
    } catch {
      return output as T;
    }
    for (const key of keys) {
      try {
        (output as unknown as Record<string, unknown>)[key] = cloneChartContractValue(
          Reflect.get(input, key),
          seen,
        );
      } catch {
        // Skip only the array entry whose accessor rejects the read.
      }
    }
    return output as T;
  }

  let prototype: object | null = Object.prototype;
  let prototypeReadable = true;
  try {
    prototype = Object.getPrototypeOf(input);
  } catch {
    prototypeReadable = false;
  }
  let keys: string[] = [];
  let keysReadable = true;
  try {
    keys = Object.keys(input);
  } catch {
    keysReadable = false;
  }
  const hasPlainPrototype = prototype === Object.prototype || prototype === null;
  if (prototypeReadable && keysReadable && !hasPlainPrototype && !forceCloneCurrent) {
    return input;
  }

  const output = Object.create(
    prototypeReadable && hasPlainPrototype ? prototype : Object.prototype,
  ) as Record<string, unknown>;
  seen.set(input, output);
  if (!keysReadable) return output as T;
  const orderedKeys = forceVisualChild && keys.includes("visual")
    ? ["visual", ...keys.filter((key) => key !== "visual")]
    : keys;
  for (const key of orderedKeys) {
    try {
      output[key] = cloneChartContractValue(
        Reflect.get(input as object, key),
        seen,
        forceVisualChild && key === "visual",
      );
    } catch {
      // Contract-external accessors that throw are omitted deterministically.
    }
  }
  return output as T;
}

export function chartVisualSpecForNewWrite(input: unknown): Partial<ChartVisualSpec> {
  if (!input || typeof input !== "object") return {};
  const output = cloneChartContractValue(input, new WeakMap(), true);
  if (!isPlainRecord(output)) return {};
  Reflect.deleteProperty(output, "themeRole");
  return output as Partial<ChartVisualSpec>;
}

export function chartSpecForNewWrite<T extends ChartSpec>(input: T): T {
  const output = cloneChartContractValue(input, new WeakMap(), true, true);
  if (!isPlainRecord(output)) return output;
  const visual = Reflect.get(output, "visual");
  if (isPlainRecord(visual)) {
    Reflect.deleteProperty(visual, "themeRole");
  } else {
    Reflect.set(output, "visual", {});
  }
  return output;
}

function containsDashboardQueryShape(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(containsDashboardQueryShape);
  if (!isPlainRecord(value)) return false;
  return Object.entries(value).some(([key, child]) =>
    DASHBOARD_CHART_QUERY_SHAPE_KEYS.has(key) || containsDashboardQueryShape(child),
  );
}

export function normalizeStoredDashboardChartOverrides(input: unknown): unknown {
  if (!isPlainRecord(input)) return input;
  const output = cloneChartContractValue(input, new WeakMap(), true, true);
  if (!isPlainRecord(output.visual)) return output;

  output.visual = Object.fromEntries(
    Object.entries(output.visual).flatMap(([key, value]) => {
      const supported = DASHBOARD_CHART_VISUAL_OVERRIDE_KEYS.has(key);
      const queryShaped = DASHBOARD_CHART_QUERY_SHAPE_KEYS.has(key)
        || containsDashboardQueryShape(value);
      if (!supported && !queryShaped) return [];
      if (key !== "label" || !isPlainRecord(value)) return [[key, value]];

      const label = Object.fromEntries(
        Object.entries(value).filter(([labelKey, labelValue]) =>
          DASHBOARD_CHART_LABEL_OVERRIDE_KEYS.has(labelKey)
          || DASHBOARD_CHART_QUERY_SHAPE_KEYS.has(labelKey)
          || containsDashboardQueryShape(labelValue),
        ),
      );
      return [[key, label]];
    }),
  );
  return output;
}

function chartOverrideDiagnostic(
  code: DashboardChartOverrideDiagnostic["code"],
  path: string,
  message: string,
): DashboardChartOverrideDiagnostic {
  return { code, path, message };
}

function collectNestedQueryShapeDiagnostics(
  value: unknown,
  path: string,
  diagnostics: DashboardChartOverrideDiagnostic[],
): void {
  if (Array.isArray(value)) {
    value.forEach((item, index) =>
      collectNestedQueryShapeDiagnostics(item, `${path}.${index}`, diagnostics),
    );
    return;
  }
  if (!isPlainRecord(value)) return;
  for (const [key, child] of Object.entries(value)) {
    const childPath = `${path}.${key}`;
    if (DASHBOARD_CHART_QUERY_SHAPE_KEYS.has(key)) {
      diagnostics.push(chartOverrideDiagnostic(
        "DASHBOARD_VISUAL_OVERRIDE_QUERY_FIELD",
        childPath,
        `视觉覆盖不能修改查询语义字段“${key}”`,
      ));
      continue;
    }
    collectNestedQueryShapeDiagnostics(child, childPath, diagnostics);
  }
}

export function validateDashboardChartOverrides(
  input: unknown,
): DashboardChartOverrideValidationResult {
  const diagnostics: DashboardChartOverrideDiagnostic[] = [];
  if (input === undefined || input === null) return { valid: true, diagnostics };
  if (!isPlainRecord(input)) {
    diagnostics.push(chartOverrideDiagnostic(
      "DASHBOARD_OVERRIDE_UNKNOWN_KEY",
      "dashboardOverrides",
      "看板图表覆盖必须是对象",
    ));
    return { valid: false, diagnostics };
  }

  for (const key of Object.keys(input)) {
    if (!DASHBOARD_CHART_OVERRIDE_KEYS.has(key)) {
      diagnostics.push(chartOverrideDiagnostic(
        "DASHBOARD_OVERRIDE_UNKNOWN_KEY",
        key,
        `看板图表覆盖不支持字段“${key}”`,
      ));
    }
  }

  if (
    input.layoutVariant !== undefined
    && input.layoutVariant !== "commandScreen"
    && input.layoutVariant !== "business"
  ) {
    diagnostics.push(chartOverrideDiagnostic(
      "DASHBOARD_OVERRIDE_INVALID_VALUE",
      "layoutVariant",
      "看板布局变体仅支持 commandScreen 或 business",
    ));
  }
  if (
    input.layoutSlot !== undefined
    && input.layoutSlot !== null
    && typeof input.layoutSlot !== "string"
  ) {
    diagnostics.push(chartOverrideDiagnostic(
      "DASHBOARD_OVERRIDE_INVALID_VALUE",
      "layoutSlot",
      "看板布局槽位必须是字符串或 null",
    ));
  }
  if (
    input.layoutGeometryCustomized !== undefined
    && typeof input.layoutGeometryCustomized !== "boolean"
  ) {
    diagnostics.push(chartOverrideDiagnostic(
      "DASHBOARD_OVERRIDE_INVALID_VALUE",
      "layoutGeometryCustomized",
      "看板布局自定义几何标记必须是布尔值",
    ));
  }
  if (input.layoutGeometries !== undefined) {
    if (!isPlainRecord(input.layoutGeometries)) {
      diagnostics.push(chartOverrideDiagnostic(
        "DASHBOARD_OVERRIDE_INVALID_VALUE",
        "layoutGeometries",
        "看板布局几何映射必须是对象",
      ));
    } else {
      for (const [mode, geometry] of Object.entries(input.layoutGeometries)) {
        const path = `layoutGeometries.${mode}`;
        const validMode = mode === "business" || mode === "commandScreen";
        const validGeometry = isPlainRecord(geometry)
          && typeof geometry.x === "number"
          && typeof geometry.y === "number"
          && typeof geometry.sizeX === "number"
          && typeof geometry.sizeY === "number"
          && [geometry.x, geometry.y, geometry.sizeX, geometry.sizeY].every(Number.isFinite)
          && geometry.x >= 0
          && geometry.y >= 0
          && geometry.sizeX > 0
          && geometry.sizeY > 0;
        if (!validMode || !validGeometry) {
          diagnostics.push(chartOverrideDiagnostic(
            "DASHBOARD_OVERRIDE_INVALID_VALUE",
            path,
            "看板布局几何必须包含非负坐标和正数尺寸",
          ));
        }
      }
    }
  }

  const visual = input.visual;
  if (visual !== undefined && !isPlainRecord(visual)) {
    diagnostics.push(chartOverrideDiagnostic(
      "DASHBOARD_VISUAL_OVERRIDE_UNKNOWN_KEY",
      "visual",
      "看板图表视觉覆盖必须是对象",
    ));
  }
  if (isPlainRecord(visual)) {
    for (const key of Object.keys(visual)) {
      const path = `visual.${key}`;
      if (DASHBOARD_CHART_QUERY_SHAPE_KEYS.has(key)) {
        diagnostics.push(chartOverrideDiagnostic(
          "DASHBOARD_VISUAL_OVERRIDE_QUERY_FIELD",
          path,
          `视觉覆盖不能修改查询语义字段“${key}”`,
        ));
        continue;
      }
      if (!DASHBOARD_CHART_VISUAL_OVERRIDE_KEYS.has(key)) {
        diagnostics.push(chartOverrideDiagnostic(
          "DASHBOARD_VISUAL_OVERRIDE_UNKNOWN_KEY",
          path,
          `看板图表视觉覆盖不支持字段“${key}”`,
        ));
        collectNestedQueryShapeDiagnostics(visual[key], path, diagnostics);
        continue;
      }
      collectNestedQueryShapeDiagnostics(visual[key], path, diagnostics);
    }
  }

  return { valid: diagnostics.length === 0, diagnostics };
}

function stableProjection(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stableProjection);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.keys(value as Record<string, unknown>)
      .sort()
      .filter((key) => (value as Record<string, unknown>)[key] !== undefined)
      .map((key) => [
        key,
        stableProjection((value as Record<string, unknown>)[key]),
      ]),
  );
}

const ANALYSIS_CUSTOM_STYLE_KEYS = [
  "axisColor",
  "splitLineColor",
  "showLabel",
  "labelPosition",
  "showGridLines",
  "softenAxisLines",
  "showXAxisLabels",
  "roundedBars",
  "lineSmooth",
  "lineArea",
  "lineSymbol",
] as const;

function projectDefinedKeys(
  source: Record<string, unknown>,
  keys: readonly string[],
): Record<string, unknown> {
  return Object.fromEntries(keys.flatMap((key) => (
    Object.prototype.hasOwnProperty.call(source, key) && source[key] !== undefined
      ? [[key, structuredClone(source[key])]]
      : []
  )));
}

function analysisVisualDefaults(
  config: Record<string, unknown>,
): Record<string, unknown> {
  const legacyDefaults =
    config.customStyle && typeof config.customStyle === "object"
      ? projectDefinedKeys(config.customStyle as Record<string, unknown>, ANALYSIS_CUSTOM_STYLE_KEYS)
      : {};
  for (const key of [
    "showLabel",
    "showGridLines",
    "labelPosition",
    "lineSmooth",
    "maxValue",
    "gaugeDisplayMode",
    "gaugePercentLabel",
    "xAxisName",
    "leftYAxisName",
    "rightYAxisName",
  ]) {
    if (Object.prototype.hasOwnProperty.call(config, key)) {
      legacyDefaults[key] = structuredClone(config[key]);
    }
  }
  const visual = chartVisualSpecForNewWrite(config.visual) as Record<string, unknown>;
  const legacyBar = barVisualOverridesFromViewConfig(config);
  const canonicalBar = visual.bar && typeof visual.bar === "object" && !Array.isArray(visual.bar)
    ? visual.bar as Record<string, unknown>
    : undefined;
  if (legacyBar || canonicalBar) {
    visual.bar = {
      ...(legacyBar || {}),
      ...(canonicalBar || {}),
    };
  }
  return { ...legacyDefaults, ...visual };
}

function sha256Hex(value: string): string {
  const bytes = new TextEncoder().encode(value);
  const bitLength = bytes.length * 8;
  const paddedLength = Math.ceil((bytes.length + 9) / 64) * 64;
  const message = new Uint8Array(paddedLength);
  message.set(bytes);
  message[bytes.length] = 0x80;
  const view = new DataView(message.buffer);
  view.setUint32(paddedLength - 4, bitLength >>> 0, false);
  view.setUint32(
    paddedLength - 8,
    Math.floor(bitLength / 0x1_0000_0000),
    false,
  );

  const constants = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1,
    0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
    0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786,
    0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147,
    0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
    0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b,
    0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a,
    0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
    0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ]);
  const hash = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c,
    0x1f83d9ab, 0x5be0cd19,
  ]);
  const words = new Uint32Array(64);
  const rotateRight = (word: number, bits: number) =>
    (word >>> bits) | (word << (32 - bits));

  for (let offset = 0; offset < message.length; offset += 64) {
    for (let index = 0; index < 16; index += 1)
      words[index] = view.getUint32(offset + index * 4, false);
    for (let index = 16; index < 64; index += 1) {
      const first = words[index - 15];
      const second = words[index - 2];
      const sigma0 =
        rotateRight(first, 7) ^ rotateRight(first, 18) ^ (first >>> 3);
      const sigma1 =
        rotateRight(second, 17) ^ rotateRight(second, 19) ^ (second >>> 10);
      words[index] =
        (words[index - 16] + sigma0 + words[index - 7] + sigma1) >>> 0;
    }
    let [a, b, c, d, e, f, g, h] = hash;
    for (let index = 0; index < 64; index += 1) {
      const sum1 = rotateRight(e, 6) ^ rotateRight(e, 11) ^ rotateRight(e, 25);
      const choice = (e & f) ^ (~e & g);
      const temp1 = (h + sum1 + choice + constants[index] + words[index]) >>> 0;
      const sum0 = rotateRight(a, 2) ^ rotateRight(a, 13) ^ rotateRight(a, 22);
      const majority = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (sum0 + majority) >>> 0;
      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }
    hash[0] = (hash[0] + a) >>> 0;
    hash[1] = (hash[1] + b) >>> 0;
    hash[2] = (hash[2] + c) >>> 0;
    hash[3] = (hash[3] + d) >>> 0;
    hash[4] = (hash[4] + e) >>> 0;
    hash[5] = (hash[5] + f) >>> 0;
    hash[6] = (hash[6] + g) >>> 0;
    hash[7] = (hash[7] + h) >>> 0;
  }
  return Array.from(hash, (word) => word.toString(16).padStart(8, "0")).join(
    "",
  );
}

export function stableFingerprint(value: unknown): string {
  return `sha256:${sha256Hex(stableStringify(value))}`;
}

export function stableStringify(value: unknown): string {
  return JSON.stringify(stableProjection(value));
}

export function normalizeAnalysisChartDefinition(
  input: ChartDefinitionInput,
): AnalysisChartDefinition {
  const step = input.step ?? {};
  const config = step.config ?? {};
  const roles =
    config.roles && typeof config.roles === "object"
      ? (config.roles as Record<string, unknown>)
      : {};
  const chartType = asString(config.chartType, "bar");
  const roleCurrentValue = roles.currentValue ?? roles.value;
  const roleGaugeValues =
    chartType === "gauge" || chartType === "gaugeFull"
      ? [roles.currentValue, roles.targetValue].filter(Boolean)
      : undefined;
  const measures = firstNonEmptyMeasures(
    roles.measures,
    config.yFields,
    roleGaugeValues,
    chartType === "metricCard" ? roleCurrentValue : undefined,
  );
  const metricItems = firstNonEmptyMeasures(
    config.metricItems,
    roles.metrics,
    roles.measures,
    chartType === "metricCard" ? roleCurrentValue : undefined,
  );
  const rawSortDirection = Object.prototype.hasOwnProperty.call(config, "sortOrder")
    ? config.sortOrder
    : config.sortDirection;
  const sortDirection = normalizeSortDirection(rawSortDirection);
  const sortField = sortDirection ? asString(config.sortField) : "";
  const definition = {
    analysisTableId: asString(input.analysisTableId),
    analysisStepId: asString(input.analysisStepId, asString(step.nodeId)),
    datasetId: asString(input.datasetId),
    inputNodeId: asString(step.inputNodeId),
    chartType,
    title: asString(config.title),
    xField: asStringArray(roles.dimension ?? roles.dimensions ?? config.xField),
    yFields: measures,
    barMeasures: asMeasures(roles.barMeasures ?? config.barMeasures),
    lineMeasures: asMeasures(roles.lineMeasures ?? config.lineMeasures),
    tableFields: asStringArray(config.tableFields ?? roles.fields),
    metricItems,
    metricCardLayout: asString(config.metricCardLayout, "hero-support-1"),
    bubbleSizeField: asString(config.bubbleSizeField),
    sortField,
    sortDirection,
    analysisFilters: asFilters(config.filters ?? config.analysisFilters),
    analysisVisualDefaults: analysisVisualDefaults(config),
    sourceRevision: asString(input.sourceRevision, "0"),
  };
  const sourceFingerprint = stableFingerprint(definition);
  return {
    ...definition,
    sourceFingerprint,
    sourceRef: {
      kind: "analysisChart",
      analysisTableId: definition.analysisTableId,
      analysisStepId: definition.analysisStepId,
      chartAssetId: definition.analysisStepId,
      sourceRevision: definition.sourceRevision,
      sourceFingerprint,
    },
  };
}

export function mergeResolvedDefinition(
  definition: AnalysisChartDefinition,
  binding: DashboardDefinitionBinding & Record<string, unknown>,
): AnalysisChartDefinition & DashboardDefinitionBinding {
  const result: AnalysisChartDefinition & DashboardDefinitionBinding = {
    ...(Object.fromEntries(
      ANALYSIS_OWNED_KEYS.map((key) => [key, structuredClone(definition[key])]),
    ) as Pick<AnalysisChartDefinition, (typeof ANALYSIS_OWNED_KEYS)[number]>),
    analysisTableId: definition.analysisTableId,
    analysisStepId: definition.analysisStepId,
    sourceRevision: definition.sourceRevision,
    sourceFingerprint: definition.sourceFingerprint,
    sourceRef: structuredClone(definition.sourceRef),
  } as AnalysisChartDefinition & DashboardDefinitionBinding;

  for (const key of DASHBOARD_BINDING_KEYS) {
    if (key === "sourceRevision" || key === "sourceFingerprint") continue;
    const value = binding[key];
    if (value !== undefined && value !== null) {
      (result as Record<string, unknown>)[key] = structuredClone(value);
    }
  }
  if (typeof binding.titleOverride === "string")
    result.title = binding.titleOverride;
  return result;
}
