<template>
  <div class="filter-component" :style="filterTokenStyle">
    <span class="filter-label">{{ element.filterConfig?.title || '筛选器' }}</span>
    <a-select
      v-if="element.filterConfig?.filterType === 'select'"
      v-model:value="currentValue"
      placeholder="请选择"
      size="small"
      class="filter-control"
      :options="selectOptions"
      :loading="optionsLoading"
      :disabled="Boolean(remoteOptionsError)"
      allow-clear
      @change="onFilterChange"
    />
    <a-tooltip v-if="remoteOptionsError" :title="remoteOptionsError">
      <span class="filter-warning">!</span>
    </a-tooltip>
    <a-input
      v-else-if="element.filterConfig?.filterType === 'input'"
      v-model:value="currentValue"
      placeholder="请输入"
      size="small"
      class="filter-control"
      allow-clear
      @change="onFilterChange"
      @pressEnter="onFilterChange"
    />
    <a-range-picker
      v-else-if="element.filterConfig?.filterType === 'dateRange'"
      v-model:value="currentValue"
      size="small"
      class="filter-control"
      @change="onDateRangeChange"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import dayjs from 'dayjs';
import { useDashboardEditorStore } from '@/stores/dashboardEditor';
import { getDashboardFilterOptions, getPortalDashboardFilterOptions } from '@/services/dashboardCenter';
import type { EditorComponent } from '@/types/dashboard-center';
import { normalizeDashboardDateRangeValue } from '@shared/dashboardFilterControlValue';
import { dashboardFilterValueKey } from '@shared/dashboardFilterLinkage';
import type { DashboardThemeRuntime } from '@shared/dashboardThemes';

const props = defineProps<{ element: EditorComponent; themeRuntime: DashboardThemeRuntime }>();
const store = useDashboardEditorStore();
const route = useRoute();

const filterValueKey = computed(() => dashboardFilterValueKey(props.element as any));
const currentValue = ref<unknown>();
const remoteOptions = ref<Array<{ label: string; value: unknown }>>([]);
const remoteOptionsLoaded = ref(false);
const remoteOptionsError = ref('');
const optionsLoading = ref(false);
const renderTokens = computed(() => props.themeRuntime.tokens);
const filterTokenStyle = computed(() => ({
  background: renderTokens.value.surface.component,
  color: renderTokens.value.text.secondary,
  border: `1px solid ${remoteOptionsError.value ? renderTokens.value.state.invalidSurface : renderTokens.value.border.subtle}`,
  '--filter-surface-component': renderTokens.value.surface.component,
  '--filter-text-secondary': renderTokens.value.text.secondary,
  '--filter-border-subtle': renderTokens.value.border.subtle,
  '--filter-state-selected-surface': renderTokens.value.state.selectedSurface,
  '--filter-state-invalid-surface': renderTokens.value.state.invalidSurface,
  '--filter-control-height': renderTokens.value.mode === 'dark' ? '36px' : '38px',
  '--filter-control-surface': renderTokens.value.surface.component,
  '--filter-control-border': renderTokens.value.border.subtle,
  '--filter-control-text': renderTokens.value.text.primary,
  '--filter-focus-ring': renderTokens.value.focus.ring,
}));

const selectOptions = computed(() =>
  remoteOptionsError.value
    ? []
    : remoteOptionsLoaded.value
    ? remoteOptions.value
    : (props.element.filterConfig?.options || []).map((item) => ({ label: item.label, value: item.value }))
);

async function loadRemoteOptions() {
  if ((props.element as any).previewOnly === true) return;
  if (props.element.filterConfig?.filterType !== 'select') return;
  if (!store.dashboardId) return;
  optionsLoading.value = true;
  remoteOptionsError.value = '';
  try {
    const loader = String(route.path).startsWith('/dashboard-center/')
      ? getDashboardFilterOptions
      : getPortalDashboardFilterOptions;
    const result = await loader(store.dashboardId, props.element.id);
    remoteOptions.value = result.options || [];
    remoteOptionsLoaded.value = true;
  } catch (error: any) {
    remoteOptions.value = [];
    remoteOptionsLoaded.value = false;
    remoteOptionsError.value = error?.response?.data?.message || error?.message || '远程筛选选项加载失败，请检查权限或字段映射';
    currentValue.value = undefined;
    store.setFilterValue(props.element, undefined);
  } finally {
    optionsLoading.value = false;
  }
}

function onFilterChange() {
  store.setFilterValue(props.element, currentValue.value);
}

function onDateRangeChange(dates: any) {
  if (dates && Array.isArray(dates) && dates.length === 2 && dates[0] && dates[1]) {
    store.setFilterValue(props.element, [
      dayjs(dates[0]).format('YYYY-MM-DD'),
      dayjs(dates[1]).format('YYYY-MM-DD'),
    ]);
  } else {
    store.setFilterValue(props.element, undefined);
  }
}

function toControlValue(value: unknown) {
  if (props.element.filterConfig?.filterType !== 'dateRange') return value;
  const range = normalizeDashboardDateRangeValue(value);
  if (!range) return undefined;
  const dates = range.map((item) => dayjs(item as any));
  return dates.every((item) => item.isValid()) ? dates : undefined;
}

watch(
  () => store.filterValues[filterValueKey.value],
  (value) => {
    const nextValue = value === undefined ? props.element.filterConfig?.defaultValue : value;
    currentValue.value = toControlValue(nextValue);
  },
  { immediate: true, deep: true },
);

watch(
  () => props.element.filterConfig?.filterType,
  () => {
    currentValue.value = undefined;
    remoteOptionsLoaded.value = false;
    remoteOptionsError.value = '';
    store.setFilterValue(props.element, undefined);
    loadRemoteOptions();
  }
);

watch(
  () => [
    store.dashboardId,
    props.element.id,
    props.element.filterConfig?.field,
    JSON.stringify(props.element.filterConfig?.fieldMapping || {}),
    JSON.stringify(props.element.filterConfig?.targetMappings || []),
    JSON.stringify(props.element.filterConfig?.linkageTargets || []),
  ],
  () => loadRemoteOptions(),
);

onMounted(() => {
  loadRemoteOptions();
});
</script>

<style scoped>
.filter-component {
  display: flex; align-items: center; gap: 8px; width: 100%; height: 100%; padding: 10px 14px;
  background: var(--filter-surface-component);
}
.filter-label { font-size: 13px; font-weight: 500; color: var(--filter-text-secondary); white-space: nowrap; }
.filter-control { flex: 1; min-width: 0; height: var(--filter-control-height); color: var(--filter-control-text); }
.filter-control:focus-within { outline: 2px solid var(--filter-focus-ring); outline-offset: 2px; }
.filter-component :deep(.ant-select-selector),
.filter-component :deep(.ant-picker),
.filter-component :deep(.ant-input),
.filter-component :deep(.ant-input-affix-wrapper) {
  min-height: var(--filter-control-height);
  background: var(--filter-control-surface);
  border-color: var(--filter-control-border);
  color: var(--filter-control-text);
}
.filter-component :deep(.ant-select-selection-item),
.filter-component :deep(.ant-picker-input > input),
.filter-component :deep(.ant-input) {
  color: var(--filter-control-text);
}
.filter-component :deep(.ant-select-focused .ant-select-selector),
.filter-component :deep(.ant-picker-focused),
.filter-component :deep(.ant-input:focus),
.filter-component :deep(.ant-input-affix-wrapper-focused) {
  border-color: var(--filter-focus-ring);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--filter-focus-ring) 22%, transparent);
}
.filter-warning {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 16px;
  height: 16px;
  border-radius: 50%;
  background: var(--filter-state-invalid-surface);
  color: var(--filter-text-secondary);
  border: 1px solid var(--filter-border-subtle);
  font-size: 11px;
  font-weight: 700;
  cursor: help;
}
</style>
