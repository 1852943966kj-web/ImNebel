<template>
  <DashboardFilterRenderer
    :component="element"
    :value="currentValue"
    :options="runtimeOptions"
    :loading="optionsLoading"
    :error="remoteOptionsError"
    :style="filterTokenStyle"
    @change="onFilterChange"
    @retry="loadRemoteOptions"
  />
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useDashboardEditorStore } from '@/stores/dashboardEditor';
import { getDashboardDraftFilterOptions } from '@/services/dashboardCenter';
import type { EditorComponent } from '@/types/dashboard-center';
import DashboardFilterRenderer from '@shared/components/DashboardFilterRenderer.vue';
import {
  dashboardFilterValueKey,
  normalizeFilterOptionSource,
} from '@shared/dashboardFilterLinkage';
import type { DashboardThemeRuntime } from '@shared/dashboardThemes';

const props = defineProps<{ element: EditorComponent; themeRuntime: DashboardThemeRuntime }>();
const store = useDashboardEditorStore();
const currentValue = ref<unknown>();
const remoteOptions = ref<Array<{ label: string; value: unknown }>>([]);
const remoteOptionsError = ref('');
const optionsLoading = ref(false);
let optionLoadGeneration = 0;
const filterValueKey = computed(() => dashboardFilterValueKey(props.element as any));
const optionSource = computed(() => normalizeFilterOptionSource(props.element.filterConfig as any));
const usesOptions = computed(() => {
  const type = props.element.filterConfig?.filterType;
  return type === 'select' || type === 'checkbox';
});
const runtimeOptions = computed(() => optionSource.value.mode === 'static'
  ? optionSource.value.options
  : remoteOptions.value);
const targetComponents = computed(() => store.componentData.filter((component) => {
  if (component.innerType !== 'chart' && component.innerType !== 'metricCard') return false;
  return (component.pageId || 'page_1') === (props.element.pageId || store.currentPageId || 'page_1');
}));
const renderTokens = computed(() => props.themeRuntime.tokens);
const filterTokenStyle = computed(() => ({
  background: 'transparent',
  color: renderTokens.value.text.primary,
  border: '0px solid transparent',
  '--filter-label-text': renderTokens.value.text.primary,
  '--filter-text-secondary': renderTokens.value.text.secondary,
  '--filter-border-subtle': renderTokens.value.border.subtle,
  '--filter-control-height': renderTokens.value.mode === 'dark' ? '36px' : '38px',
  '--filter-control-surface': renderTokens.value.surface.component,
  '--filter-control-border': renderTokens.value.border.subtle,
  '--filter-control-text': renderTokens.value.text.primary,
  '--filter-focus-ring': renderTokens.value.focus.ring,
}));

async function loadRemoteOptions() {
  const generation = ++optionLoadGeneration;
  if ((props.element as any).previewOnly === true || !usesOptions.value) {
    optionsLoading.value = false;
    return;
  }
  if (optionSource.value.mode === 'static') {
    remoteOptions.value = [];
    remoteOptionsError.value = '';
    optionsLoading.value = false;
    return;
  }
  if (!optionSource.value.sourceId || !optionSource.value.field) {
    remoteOptions.value = [];
    remoteOptionsError.value = '';
    optionsLoading.value = false;
    return;
  }
  if (!store.dashboardId) {
    optionsLoading.value = false;
    return;
  }
  optionsLoading.value = true;
  remoteOptionsError.value = '';
  try {
    const result = await getDashboardDraftFilterOptions(store.dashboardId, props.element.id, {
      filterComponent: props.element,
      targetComponents: targetComponents.value,
    }, {
      suppressErrorMessage: true,
    });
    if (generation !== optionLoadGeneration) return;
    remoteOptions.value = result.options || [];
  } catch (error: any) {
    if (generation !== optionLoadGeneration) return;
    remoteOptionsError.value = error?.response?.data?.message || error?.message || '筛选选项加载失败';
  } finally {
    if (generation === optionLoadGeneration) optionsLoading.value = false;
  }
}

function onFilterChange(value: unknown) {
  currentValue.value = value;
  store.setFilterValue(props.element, value);
}

watch(
  () => store.filterValues[filterValueKey.value],
  (value) => {
    currentValue.value = value === undefined ? props.element.filterConfig?.defaultValue : value;
  },
  { immediate: true, deep: true },
);

watch(
  () => props.element.filterConfig?.filterType,
  () => {
    currentValue.value = undefined;
    remoteOptions.value = [];
    remoteOptionsError.value = '';
    store.setFilterValue(props.element, undefined);
    void loadRemoteOptions();
  },
);

watch(
  () => [
    store.dashboardId,
    props.element.id,
    JSON.stringify(props.element.filterConfig?.optionSource || {}),
    JSON.stringify(props.element.filterConfig?.targetMappings || []),
  ],
  () => void loadRemoteOptions(),
);

onMounted(() => void loadRemoteOptions());
</script>

<style scoped>
:deep(.ant-select-selector),
:deep(.ant-picker),
:deep(.ant-input),
:deep(.ant-input-affix-wrapper) {
  min-height: var(--filter-control-height);
  background: var(--filter-control-surface);
  border-color: var(--filter-control-border);
  color: var(--filter-control-text);
}

:deep(.ant-select-selection-item),
:deep(.ant-picker-input > input),
:deep(.ant-input) {
  color: var(--filter-control-text);
}
</style>
