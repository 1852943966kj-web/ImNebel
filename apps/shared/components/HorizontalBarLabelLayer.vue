<template>
  <div
    class="horizontal-bar-label-layer"
    :data-horizontal-bar-typography="JSON.stringify(typography)"
    aria-hidden="true"
  >
    <div
      v-if="decision.rail.visible"
      class="horizontal-bar-label-layer__rail"
      :style="railStyle"
    >
      <div class="horizontal-bar-label-layer__rail-content" :style="railContentStyle">
        <span
          v-for="item in railItems"
          :key="item.key"
          class="horizontal-bar-label-layer__text"
          :data-horizontal-bar-label="item.key"
          data-horizontal-bar-label-placement="safe-rail"
          :style="itemStyle(item, decision.rail.rect, decision.rail.contentWidth)"
        >
          {{ item.text }}
        </span>
      </div>
    </div>
    <span
      v-for="item in directItems"
      :key="item.key"
      class="horizontal-bar-label-layer__text"
      :data-horizontal-bar-label="item.key"
      :data-horizontal-bar-label-placement="item.placement"
      :style="itemStyle(item)"
    >
      {{ item.text }}
    </span>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import type { CSSProperties } from 'vue';
import type { ChartTypographyScale } from '../chartTypography';
import type { HorizontalBarLabelDecision } from '../horizontalBarLabelGeometry';

const props = defineProps<{
  decision: HorizontalBarLabelDecision;
  typography: ChartTypographyScale;
}>();

const railItems = computed(() =>
  props.decision.items.filter((item) => item.placement === 'safe-rail'),
);

const directItems = computed(() =>
  props.decision.items.filter((item) => item.placement !== 'safe-rail'),
);

const railStyle = computed<CSSProperties>(() => {
  const rect = props.decision.rail.rect;
  return {
    left: `${rect.x}px`,
    top: `${rect.y}px`,
    width: `${rect.width}px`,
    height: `${rect.height}px`,
    overflowX: props.decision.rail.scrollX ? 'auto' : 'hidden',
    overflowY: props.decision.rail.scrollY ? 'auto' : 'hidden',
    backgroundColor: props.decision.rail.backgroundColor || 'transparent',
  };
});

const railContentStyle = computed<CSSProperties>(() => ({
  width: `${Math.max(props.decision.rail.rect.width, props.decision.rail.contentWidth)}px`,
  height: `${Math.max(props.decision.rail.rect.height, props.decision.rail.contentHeight)}px`,
}));

function itemStyle(
  item: HorizontalBarLabelDecision['items'][number],
  coordinateOffset?: { x: number; y: number },
  minimumWidth?: number,
): CSSProperties {
  return {
    left: `${item.rect.x - (coordinateOffset?.x || 0)}px`,
    top: `${item.rect.y - (coordinateOffset?.y || 0)}px`,
    width: `${Math.max(item.rect.width, minimumWidth || 0)}px`,
    height: `${item.rect.height}px`,
    color: item.color,
    fontFamily: props.typography.family,
    fontSize: `${props.typography.dataLabel}px`,
  };
}
</script>

<style scoped>
.horizontal-bar-label-layer {
  position: absolute;
  inset: 0;
  overflow: hidden;
  pointer-events: none;
}

.horizontal-bar-label-layer__rail {
  position: absolute;
  pointer-events: auto;
}

.horizontal-bar-label-layer__rail-content {
  position: relative;
}

.horizontal-bar-label-layer__text {
  position: absolute;
  display: block;
  overflow: hidden;
  line-height: 1.1;
  text-overflow: clip;
  white-space: nowrap;
  text-shadow: none;
  background: transparent;
}
</style>
