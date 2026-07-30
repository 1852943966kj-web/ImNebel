<template>
  <div class="dashboard-reading-grid" :style="gridStyle">
    <div
      v-for="item in layout.items"
      :key="item.id"
      class="dashboard-reading-grid__item"
      :class="`dashboard-reading-grid__item--${item.heightTier}`"
      :data-component-id="item.id"
      :data-width-tier="item.widthTier"
      :style="itemStyle(item)"
    >
      <slot name="item" :item="item" />
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import type { AdaptiveDashboardLayout, AdaptiveDashboardLayoutItem } from '../dashboardPresentation';

const props = defineProps<{ layout: AdaptiveDashboardLayout }>();

const gridStyle = computed(() => ({
  '--dashboard-reading-columns': String(props.layout.columns),
  '--dashboard-reading-gap': `${props.layout.gap}px`,
  '--dashboard-reading-padding': `${props.layout.pagePadding}px`,
}));

function itemStyle(item: AdaptiveDashboardLayoutItem) {
  const height = `${item.minHeight}px`;
  return {
    gridColumn: `span ${Math.min(props.layout.columns, Math.max(1, item.columnSpan))}`,
    minHeight: height,
    height,
  };
}
</script>

<style scoped>
.dashboard-reading-grid {
  display: grid;
  grid-template-columns: repeat(var(--dashboard-reading-columns), minmax(0, 1fr));
  grid-auto-flow: row;
  align-items: stretch;
  gap: var(--dashboard-reading-gap);
  width: 100%;
  min-width: 0;
  padding: var(--dashboard-reading-padding);
  box-sizing: border-box;
}

.dashboard-reading-grid__item {
  display: flex;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}

.dashboard-reading-grid__item > :slotted(*) {
  flex: 1 1 auto;
  min-width: 0;
  min-height: 0;
}
</style>
