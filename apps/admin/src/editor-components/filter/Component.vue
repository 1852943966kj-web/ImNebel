<template>
  <div class="filter-component">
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

const props = defineProps<{ element: EditorComponent }>();
const store = useDashboardEditorStore();
const route = useRoute();

const currentValue = ref<unknown>(props.element.filterConfig?.defaultValue || undefined);
const remoteOptions = ref<Array<{ label: string; value: unknown }>>([]);
const remoteOptionsLoaded = ref(false);
const remoteOptionsError = ref('');
const optionsLoading = ref(false);

const selectOptions = computed(() =>
  remoteOptionsError.value
    ? []
    : remoteOptionsLoaded.value
    ? remoteOptions.value
    : (props.element.filterConfig?.options || []).map((item) => ({ label: item.label, value: item.value }))
);

async function loadRemoteOptions() {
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
    store.setFilterValue(props.element.id, undefined);
  } finally {
    optionsLoading.value = false;
  }
}

function onFilterChange() {
  store.setFilterValue(props.element.id, currentValue.value);
}

function onDateRangeChange(dates: any) {
  if (dates && Array.isArray(dates) && dates.length === 2 && dates[0] && dates[1]) {
    store.setFilterValue(props.element.id, [
      dayjs(dates[0]).format('YYYY-MM-DD'),
      dayjs(dates[1]).format('YYYY-MM-DD'),
    ]);
  } else {
    store.setFilterValue(props.element.id, undefined);
  }
}

watch(
  () => props.element.filterConfig?.filterType,
  () => {
    currentValue.value = undefined;
    remoteOptionsLoaded.value = false;
    remoteOptionsError.value = '';
    store.setFilterValue(props.element.id, undefined);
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
  background: rgba(255,255,255,0.92);
}
.filter-label { font-size: 13px; font-weight: 500; color: #475569; white-space: nowrap; }
.filter-control { flex: 1; min-width: 0; }
.filter-warning {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 16px;
  height: 16px;
  border-radius: 50%;
  background: #fff2e8;
  color: #d46b08;
  border: 1px solid #ffbb96;
  font-size: 11px;
  font-weight: 700;
  cursor: help;
}
</style>
