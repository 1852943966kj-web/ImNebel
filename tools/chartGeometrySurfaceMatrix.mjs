import { isDeepStrictEqual } from 'node:util';

export const DENSITY_CATEGORY_COUNTS = [21, 25, 84, 163];
export const DENSITY_SURFACE_ROLES = ['dashboard-editor', 'analysis-editor', 'portal-dashboard'];

const PARITY_FIELDS = [
  'signature',
  'chartType',
  'labelLayoutApplicable',
  'logicalWidth',
  'logicalHeight',
  'categories',
  'seriesNames',
  'seriesTypes',
  'seriesLengths',
  'categoryWindow',
  'labelLayoutSignature',
  'labelLayoutComplete',
  'labelCount',
  'overlapCount',
  'guideCount',
  'guideByLabelId',
  'maximumVisibleCount',
  'windowMaximal',
  'nextLargerWindowComplete',
  'axisLabelRotation',
  'barGap',
  'barCategoryGap',
];

const SOURCE_PARITY_FIELDS = [
  'chartType',
  'labelLayoutApplicable',
  'categories',
  'seriesNames',
  'seriesTypes',
  'seriesLengths',
  'barGap',
  'barCategoryGap',
];

function validateDensityRecord(record, categoryCount, surfaceRole, errors) {
  const prefix = `${categoryCount} 类目的 ${surfaceRole}`;
  if (!String(record?.signature || '').trim()) errors.push(`${prefix} signature 无效`);
  if (!String(record?.chartType || '').trim()) errors.push(`${prefix} chartType 无效`);
  for (const field of ['sourceRowCount', 'sourceCategoryCount', 'axisCategoryCount']) {
    if (Number(record?.[field]) !== categoryCount) {
      errors.push(`${prefix} ${field} 必须为 ${categoryCount}，实际 ${record?.[field]}`);
    }
  }
  if (!Array.isArray(record?.categories) || record.categories.length !== categoryCount) {
    errors.push(`${prefix} categories.length 必须为 ${categoryCount}`);
  }
  const seriesNames = record?.seriesNames;
  const seriesTypes = record?.seriesTypes;
  const seriesLengths = record?.seriesLengths;
  if (!Array.isArray(seriesNames) || seriesNames.length === 0) {
    errors.push(`${prefix} seriesNames 无效`);
  }
  if (!Array.isArray(seriesTypes) || seriesTypes.length !== seriesNames?.length) {
    errors.push(`${prefix} seriesTypes 无效`);
  }
  if (!Array.isArray(seriesLengths)
    || seriesLengths.length !== seriesNames?.length
    || seriesLengths.some((length) => Number(length) !== categoryCount)) {
    errors.push(`${prefix} seriesLengths 必须全部为 ${categoryCount}`);
  }
  if (!Object.hasOwn(record || {}, 'categoryWindow')) {
    errors.push(`${prefix} categoryWindow 缺失`);
  } else if (record.categoryWindow !== null && (
    record.categoryWindow?.present !== true
    || !Number.isFinite(Number(record.categoryWindow?.startValue))
    || !Number.isFinite(Number(record.categoryWindow?.endValue))
    || !['horizontal', 'vertical'].includes(record.categoryWindow?.orient)
    || record.categoryWindow?.handleSize === null
    || record.categoryWindow?.handleSize === undefined
  )) {
    errors.push(`${prefix} categoryWindow 无效`);
  }
  if (!Number.isFinite(Number(record?.axisLabelRotation))) {
    errors.push(`${prefix} axisLabelRotation 无效`);
  }
  if (typeof record?.labelLayoutApplicable !== 'boolean') {
    errors.push(`${prefix} labelLayoutApplicable 无效`);
  }
  const window = record?.categoryWindow;
  if (window) {
    const startValue = Number(window.startValue);
    const endValue = Number(window.endValue);
    if (startValue < 0 || endValue < startValue || endValue >= categoryCount) {
      errors.push(`${prefix} categoryWindow 超出类目边界`);
    }
  }
  if (record?.labelLayoutApplicable === true) {
    for (const field of ['logicalWidth', 'logicalHeight']) {
      if (!Number.isFinite(Number(record?.[field])) || Number(record[field]) <= 0) {
        errors.push(`${prefix} ${field} 无效`);
      }
    }
    if (!String(record?.labelLayoutSignature || '').trim()) {
      errors.push(`${prefix} labelLayoutSignature 无效`);
    }
    if (record?.labelLayoutComplete !== true) errors.push(`${prefix} labelLayoutComplete 必须为 true`);
    for (const field of ['labelCount', 'overlapCount', 'guideCount', 'maximumVisibleCount']) {
      if (!Number.isInteger(Number(record?.[field])) || Number(record[field]) < 0) {
        errors.push(`${prefix} ${field} 无效`);
      }
    }
    if (!record?.guideByLabelId || typeof record.guideByLabelId !== 'object' || Array.isArray(record.guideByLabelId)) {
      errors.push(`${prefix} guideByLabelId 无效`);
    } else if (Object.values(record.guideByLabelId).filter(Boolean).length !== Number(record.guideCount)) {
      errors.push(`${prefix} guideByLabelId 与 guideCount 不一致`);
    }
    if (Number(record?.overlapCount) !== 0) errors.push(`${prefix} overlapCount 必须为 0`);
    if (record?.windowMaximal !== true) errors.push(`${prefix} windowMaximal 必须为 true`);
    const visibleCount = window
      ? Number(window.endValue) - Number(window.startValue) + 1
      : categoryCount;
    if (Number(record?.maximumVisibleCount) !== visibleCount) {
      errors.push(`${prefix} maximumVisibleCount 必须等于当前可见窗口 ${visibleCount}`);
    }
    if (![true, false, null].includes(record?.nextLargerWindowComplete)) {
      errors.push(`${prefix} nextLargerWindowComplete 无效`);
    }
  }
  for (const field of ['barGap', 'barCategoryGap']) {
    if (record?.[field] === null || record?.[field] === undefined) {
      errors.push(`${prefix} ${field} 缺失`);
    }
  }
}

export function validateChartSurfaceMatrix(records) {
  const errors = [];
  const matrixRecords = (Array.isArray(records) ? records : [])
    .filter((record) => Number.isFinite(Number(record?.densityCategoryCount)));

  for (const categoryCount of DENSITY_CATEGORY_COUNTS) {
    const byRole = new Map();
    for (const surfaceRole of DENSITY_SURFACE_ROLES) {
      const matches = matrixRecords.filter((record) => (
        record?.surfaceRole === surfaceRole
        && Number(record?.densityCategoryCount) === categoryCount
      ));
      if (matches.length !== 1) {
        errors.push(`${categoryCount} 类目必须且只能包含一个 ${surfaceRole} 记录，实际 ${matches.length}`);
      } else {
        validateDensityRecord(matches[0], categoryCount, surfaceRole, errors);
        byRole.set(surfaceRole, matches[0]);
      }
    }
    if (byRole.size !== DENSITY_SURFACE_ROLES.length) continue;

    const reference = byRole.get('dashboard-editor');
    for (const surfaceRole of DENSITY_SURFACE_ROLES.slice(1)) {
      const candidate = byRole.get(surfaceRole);
      const sameLogicalSize = reference.labelLayoutApplicable === true
        && candidate.labelLayoutApplicable === true
        && Number(reference.logicalWidth) > 0
        && Number(reference.logicalHeight) > 0
        && reference.logicalWidth === candidate.logicalWidth
        && reference.logicalHeight === candidate.logicalHeight;
      const parityFields = sameLogicalSize ? PARITY_FIELDS : SOURCE_PARITY_FIELDS;
      for (const field of parityFields) {
        if (!isDeepStrictEqual(reference[field], candidate[field])) {
          errors.push(`${categoryCount} 类目的 ${field} 在 dashboard-editor 与 ${surfaceRole} 不一致`);
        }
      }
    }
  }

  return errors;
}
