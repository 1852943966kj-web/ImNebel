<template>
  <div class="filter-component">
    <span class="filter-label">{{ element.filterConfig?.title || '筛选器' }}</span>
    <a-select
      v-if="element.filterConfig?.filterType === 'select'"
      v-model:value="currentValue"
      :placeholder="'请选择'"
      size="small"
      class="filter-control"
      :options="selectOptions"
      allow-clear
      @change="onFilterChange"
    />
    <a-input
      v-else-if="element.filterConfig?.filterType === 'input'"
      v-model:value="currentValue"
      placeholder="请输入"
      size="small"
      class="filter-control"
      @change="onFilterChange"
      allow-clear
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
import { ref, computed, watch } from 'vue';
import dayjs from 'dayjs';
import { useDashboardEditorStore } from '@/stores/dashboardEditor';
import type { EditorComponent } from '@/types/dashboard-center';

const props = defineProps<{ element: EditorComponent }>();
const store = useDashboardEditorStore();

const currentValue = ref<unknown>(props.element.filterConfig?.defaultValue || undefined);

const selectOptions = computed(() =>
  (props.element.filterConfig?.options || []).map(o => ({ label: o.label, value: o.value }))
);

function onFilterChange() {
  store.setFilterValue(props.element.id, currentValue.value);
}

function onDateRangeChange(dates: any, _dateStrings: any) {
  // ALWAYS format from dayjs objects to YYYY-MM-DD to avoid timezone shift
  if (dates && Array.isArray(dates) && dates.length === 2 && dates[0] && dates[1]) {
    store.setFilterValue(props.element.id, [
      dayjs(dates[0]).format('YYYY-MM-DD'),
      dayjs(dates[1]).format('YYYY-MM-DD')
    ]);
  } else {
    store.setFilterValue(props.element.id, undefined);
  }
}

// 编辑模式下切换配置时重置值
watch(
  () => props.element.filterConfig?.filterType,
  () => { currentValue.value = undefined; store.setFilterValue(props.element.id, undefined); }
);
</script>

<style scoped>
.filter-component { display: flex; align-items: center; gap: 8px; padding: 10px 14px; height: 100%; }
.filter-label { font-size: 13px; font-weight: 500; color: #595959; white-space: nowrap; }
.filter-control { flex: 1; min-width: 0; }
</style>
