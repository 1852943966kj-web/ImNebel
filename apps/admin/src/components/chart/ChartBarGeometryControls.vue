<template>
  <div class="chart-bar-geometry-controls">
    <a-form-item v-if="normalizedModel.widthMode === 'auto'" label="类目组间距">
      <a-input-number
        :value="normalizedModel.categoryGapPercent"
        :min="0"
        :max="80"
        addon-after="%"
        class="chart-bar-geometry-controls__input"
        @change="setCategoryGapPercent"
      />
    </a-form-item>
    <a-form-item v-if="normalizedBarSeriesCount > 1" label="组内系列间距">
      <a-input-number
        :value="normalizedModel.seriesGapPercent"
        :min="0"
        :max="100"
        addon-after="%"
        class="chart-bar-geometry-controls__input"
        @change="setSeriesGapPercent"
      />
    </a-form-item>
    <a-form-item label="柱宽模式">
      <a-segmented
        :value="normalizedModel.widthMode"
        :options="widthModeOptions"
        block
        @change="setWidthMode"
      />
    </a-form-item>
    <a-form-item v-if="normalizedModel.widthMode === 'fixed'" label="固定柱宽">
      <a-input-number
        :value="normalizedModel.fixedWidth"
        :min="8"
        :max="96"
        addon-after="px"
        class="chart-bar-geometry-controls__input"
        @change="setFixedWidth"
      />
    </a-form-item>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import {
  normalizeBarGeometryModel,
  type BarGeometryModel,
} from '@shared/chartVisualConfig';

const props = defineProps<{
  modelValue: BarGeometryModel;
  barSeriesCount: number;
}>();

const emit = defineEmits<{
  'update:modelValue': [value: BarGeometryModel];
}>();

const widthModeOptions = [
  { value: 'auto', label: '自动' },
  { value: 'fixed', label: '固定' },
] as const;

const normalizedModel = computed(() => normalizeBarGeometryModel(props.modelValue));
const normalizedBarSeriesCount = computed(() => {
  const count = Number(props.barSeriesCount);
  return Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0;
});

function updateModel(patch: Partial<BarGeometryModel>) {
  emit('update:modelValue', normalizeBarGeometryModel({
    ...normalizedModel.value,
    ...patch,
  }));
}

function numericInput(value: unknown): number {
  const text = String(value ?? '').trim();
  return text ? Number(text) : Number.NaN;
}

function setCategoryGapPercent(value: unknown) {
  updateModel({ categoryGapPercent: numericInput(value) });
}

function setSeriesGapPercent(value: unknown) {
  updateModel({ seriesGapPercent: numericInput(value) });
}

function setWidthMode(value: unknown) {
  updateModel({ widthMode: value === 'fixed' ? 'fixed' : 'auto' });
}

function setFixedWidth(value: unknown) {
  updateModel({ fixedWidth: numericInput(value) });
}
</script>

<style scoped>
.chart-bar-geometry-controls__input {
  width: 100%;
}
</style>
