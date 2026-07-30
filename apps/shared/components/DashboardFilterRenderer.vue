<template>
  <div
    class="dashboard-filter-renderer"
    :data-dashboard-filter-id="componentId"
    :data-filter-control-type="filterType"
    :data-filter-option-source-mode="optionSourceMode"
    :data-filter-option-count="options.length"
    :data-filter-value="serializedValue"
    :data-filter-state="renderState"
  >
    <label class="dashboard-filter-renderer__label">{{ title }}</label>
    <div class="dashboard-filter-renderer__control" data-filter-control-host>
      <a-select
        v-if="filterType === 'select'"
        data-filter-control
        :aria-label="title"
        :value="selectControlValue"
        :loading="loading"
        :disabled="disabled"
        :placeholder="loading ? '加载中' : '请选择'"
        :not-found-content="loading ? '加载中' : '暂无选项'"
        size="small"
        allow-clear
        @change="emitChange"
      >
        <a-select-option
          v-for="(option, index) in options"
          :key="optionKey(option.value, index)"
          :value="dashboardFilterControlValue(option.value)"
          data-filter-option
          :data-filter-option-value="serializeValue(option.value)"
        >
          {{ option.label }}
        </a-select-option>
      </a-select>
      <a-checkbox-group
        v-else-if="filterType === 'checkbox'"
        data-filter-control
        :aria-label="title"
        :value="checkboxValue"
        :disabled="disabled || loading"
        @change="emitCheckboxChange"
      >
        <a-checkbox
          v-for="(option, index) in options"
          :key="optionKey(option.value, index)"
          :value="dashboardFilterControlValue(option.value)"
          data-filter-option
          :data-filter-option-value="serializeValue(option.value)"
        >
          {{ option.label }}
        </a-checkbox>
      </a-checkbox-group>
      <a-input
        v-else-if="filterType === 'input'"
        data-filter-control
        :aria-label="title"
        :value="value"
        :disabled="disabled"
        placeholder="请输入"
        size="small"
        allow-clear
        @change="emitInputChange"
        @press-enter="emitInputChange"
      />
      <div v-else class="dashboard-filter-renderer__date-control" data-filter-control>
        <a-range-picker
          :aria-label="title"
          :value="dateRangeValue"
          :disabled="disabled"
          format="YYYY-MM-DD"
          size="small"
          @change="emitDateRangeChange"
        />
      </div>
      <span v-if="loading && filterType === 'checkbox'" class="dashboard-filter-renderer__status">加载中</span>
      <span v-else-if="!loading && !error && usesOptions && options.length === 0" class="dashboard-filter-renderer__status">暂无选项</span>
    </div>
    <div v-if="error" class="dashboard-filter-renderer__error" role="alert">
      <span>{{ error }}</span>
      <a-button type="link" size="small" :disabled="disabled" @click="$emit('retry')">重试</a-button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import dayjs from 'dayjs';
import { normalizeFilterOptionSource, type DashboardComponentLike } from '../dashboardFilterLinkage';
import {
  dashboardFilterControlValue,
  dashboardFilterRuntimeValue,
  normalizeDashboardDateRangeValue,
} from '../dashboardFilterControlValue';

const props = withDefaults(defineProps<{
  component: DashboardComponentLike;
  value: unknown;
  options: Array<{ label: string; value: unknown }>;
  loading?: boolean;
  error?: string;
  disabled?: boolean;
}>(), {
  loading: false,
  error: '',
  disabled: false,
});

const emit = defineEmits<{
  change: [value: unknown];
  retry: [];
}>();

const filterType = computed(() => props.component.filterConfig?.filterType || 'select');
const title = computed(() => String(props.component.filterConfig?.title || props.component.label || '筛选器'));
const usesOptions = computed(() => filterType.value === 'select' || filterType.value === 'checkbox');
const componentId = computed(() => String(props.component.id || props.component.componentCode || ''));
const optionSourceMode = computed(() => usesOptions.value
  ? normalizeFilterOptionSource(props.component.filterConfig).mode
  : 'direct');
const renderState = computed(() => props.error
  ? 'error'
  : props.loading
    ? 'loading'
    : usesOptions.value && props.options.length === 0
      ? 'empty'
      : 'ready');
const optionValues = computed(() => props.options.map((option) => option.value));
const selectControlValue = computed(() => props.value === undefined
  ? undefined
  : dashboardFilterControlValue(props.value));
const checkboxValue = computed(() => Array.isArray(props.value)
  ? props.value.map(dashboardFilterControlValue)
  : props.value === undefined || props.value === null || props.value === ''
    ? []
    : [dashboardFilterControlValue(props.value)]);
const dateRangeValue = computed(() => {
  const range = normalizeDashboardDateRangeValue(props.value);
  if (!range) return undefined;
  const dates = range.map((item) => dayjs(item as any));
  return dates.every((item) => item.isValid()) ? dates : undefined;
});
const serializedValue = computed(() => serializeValue(props.value));

function serializeValue(value: unknown): string {
  if (value === undefined) return '';
  try {
    const serialized = JSON.stringify(value);
    return serialized === undefined ? String(value) : serialized;
  } catch {
    return String(value);
  }
}

function optionKey(value: unknown, index: number): string {
  return `${serializeValue(value)}:${index}`;
}

function emitChange(value: unknown) {
  emit('change', dashboardFilterRuntimeValue(value, optionValues.value));
}

function emitCheckboxChange(value: unknown) {
  emit('change', Array.isArray(value)
    ? value.map((item) => dashboardFilterRuntimeValue(item, optionValues.value))
      .filter((item) => item !== undefined)
    : []);
}

function emitInputChange(event: Event | KeyboardEvent) {
  const target = event.target as HTMLInputElement | null;
  emit('change', target?.value ?? '');
}

function emitDateRangeChange(_dates: unknown, dateStrings: [string, string] | string[]) {
  const range = normalizeDashboardDateRangeValue(dateStrings);
  emit('change', range ? [String(range[0]), String(range[1])] : undefined);
}
</script>

<style scoped>
.dashboard-filter-renderer {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  height: 100%;
  min-width: 0;
  padding: 10px 14px;
  color: var(--filter-control-text, var(--portal-filter-control-text, #1f2937));
}

.dashboard-filter-renderer__label {
  flex: 0 0 auto;
  color: var(--filter-label-text, var(--portal-text-primary, currentColor));
  font-size: 13px;
  font-weight: 500;
  white-space: nowrap;
}

.dashboard-filter-renderer__control {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: 1 1 auto;
  min-width: 0;
}

.dashboard-filter-renderer__date-control,
.dashboard-filter-renderer__date-control :deep(.ant-picker) {
  width: 100%;
}

.dashboard-filter-renderer__control > :deep(.ant-select),
.dashboard-filter-renderer__control > :deep(.ant-picker),
.dashboard-filter-renderer__control > :deep(.ant-input),
.dashboard-filter-renderer__control > :deep(.ant-input-affix-wrapper) {
  width: 100%;
  min-width: 0;
}

.dashboard-filter-renderer__control :deep(.ant-checkbox-group) {
  display: flex;
  align-items: center;
  gap: 6px 12px;
  min-width: 0;
  overflow-x: auto;
  white-space: nowrap;
}

.dashboard-filter-renderer__status {
  color: var(--filter-text-secondary, var(--portal-text-secondary, #64748b));
  font-size: 12px;
  white-space: nowrap;
}

.dashboard-filter-renderer__error {
  display: flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
  color: #b42318;
  font-size: 12px;
}

.dashboard-filter-renderer__error > span {
  max-width: 180px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
