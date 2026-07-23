<template>
  <DashboardComponentState :render-state="renderState" :tokens="tokens" kind="metric-card">
    <div
      class="metric-card-renderer"
      :class="[layoutModeClass, { 'metric-card-renderer--overflow': layout.overflow === 'vertical' }]"
      :style="rootStyle"
    >
      <article
        v-for="(item, index) in items"
        :key="item.id"
        class="metric-item"
        :class="metricItemClass(index)"
        :data-metric-index="index"
        :style="itemStyle(index)"
      >
        <div class="metric-label">{{ item.label }}</div>
        <button
          class="metric-value-line"
          type="button"
          :aria-label="item.ariaLabel || `${item.label}：${item.displayParts.fullText}`"
          :aria-describedby="tooltipId(item.id)"
          @click="toggleTooltip(item.id)"
          @keydown="onTooltipKeydown($event, item.id)"
        >
          <span class="metric-value-prefix">{{ item.displayParts.prefix }}</span>
          <span class="metric-value-text">{{ item.displayParts.numeric }}</span>
          <span v-if="item.displayParts.unit" class="metric-value-unit">{{ item.displayParts.unit }}</span>
          <span v-if="item.displayParts.suffix" class="metric-value-suffix">{{ item.displayParts.suffix }}</span>
        </button>
        <div v-if="item.statusText" :class="['metric-status', metricStatusClass(item)]">{{ item.statusText }}</div>
        <div v-show="openTooltipId === item.id" :id="tooltipId(item.id)" class="metric-tooltip" role="tooltip">
          {{ item.label }}：{{ item.displayParts.fullText }}
        </div>
      </article>
    </div>
  </DashboardComponentState>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import type { DashboardRenderTokens } from '@sanqingqi/schemas';
import type { MetricDisplayParts } from '../dashboardValueFormat';
import type { MetricLayoutSolution } from '../metricCard';
import type { RenderMetrics } from '../renderMetrics';
import { visualPxToLogicalCssPx } from '../renderMetrics';
import type { ComponentRenderState } from '../dashboardVisualState';
import DashboardComponentState from './DashboardComponentState.vue';

type Typography = { titleFontSize: number; valueFontSize: number; unitFontSize: number; statusFontSize: number };
type MetricRenderItem = { id: string; label: string; displayParts: MetricDisplayParts; statusText?: string; ariaLabel?: string };
const props = defineProps<{ items: MetricRenderItem[]; metrics: RenderMetrics; layout: MetricLayoutSolution; typography: Typography[]; tokens: DashboardRenderTokens; renderState: ComponentRenderState }>();
const openTooltipId = ref<string | null>(null);
const layoutModeClass = computed(() => `metric-card-renderer--${props.layout.resolvedMode}`);
const tooltipId = (id: string) => `metric-tooltip-${id.replace(/[^a-zA-Z0-9_-]/g, '-')}`;
const toggleTooltip = (id: string) => { openTooltipId.value = openTooltipId.value === id ? null : id; };
function metricItemClass(index: number) {
  if (props.layout.heroIndex === undefined) return {};
  return {
    'metric-item--hero': index === props.layout.heroIndex,
    'metric-item--support': index !== props.layout.heroIndex,
  };
}
function onTooltipKeydown(event: KeyboardEvent, id: string) {
  if (event.key === 'Enter' || event.key === ' ' || event.code === 'Space') { event.preventDefault(); openTooltipId.value = id; }
  if (event.key === 'Escape') openTooltipId.value = null;
}
function metricStatusClass(item: MetricRenderItem) {
  if (item.statusText === '↑') return 'metric-status--positive';
  if (item.statusText === '↓') return 'metric-status--negative';
  return 'metric-status--warning';
}
const px = (value: number) => `${visualPxToLogicalCssPx(value, props.metrics)}px`;
const rootStyle = computed(() => ({
  height: props.layout.overflow === 'vertical' ? px(props.layout.contentVisualHeight) : '100%',
  color: props.tokens.metric.valueColor ?? props.tokens.text.primary,
  '--metric-divider': props.tokens.metric.divider,
  '--metric-label': props.tokens.metric.labelColor ?? props.tokens.text.secondary,
  '--metric-value': props.tokens.metric.valueColor ?? props.tokens.text.primary,
  '--metric-status-positive': props.tokens.state.positive,
  '--metric-status-warning': props.tokens.state.warning,
  '--metric-status-negative': props.tokens.state.negative,
  '--metric-tooltip-bg': props.tokens.tooltip.background,
  '--metric-tooltip-color': props.tokens.tooltip.text,
}));
function itemStyle(index: number) {
  const rect = props.layout.itemRects[index];
  const type = props.typography[index];
  if (!rect) return {};
  return {
    left: px(rect.x), top: px(rect.y), width: px(rect.width), height: px(rect.height),
    '--metric-title-size': px(type?.titleFontSize ?? 12),
    '--metric-value-size': px(type?.valueFontSize ?? 24),
    '--metric-unit-size': px(type?.unitFontSize ?? 12),
    '--metric-status-size': px(type?.statusFontSize ?? 11),
    '--metric-row-label-size': px(Math.max(type?.titleFontSize ?? 12, Math.min(20, (type?.valueFontSize ?? 24) * 0.68))),
  };
}
</script>

<style scoped>
.metric-card-renderer { position: relative; width: 100%; min-height: 100%; overflow: hidden; background: transparent; }
.metric-card-renderer--overflow { overflow-y: auto; overflow-x: hidden; }
.metric-item { position: absolute; box-sizing: border-box; display: flex; flex-direction: column; justify-content: center; min-width: 0; padding: 6px 12px; border-bottom: 1px solid var(--metric-divider); background: transparent; }
.metric-item:last-child { border-bottom-color: transparent; }
.metric-label { min-width: 0; color: var(--metric-label); font-size: var(--metric-title-size); line-height: 1.35; white-space: normal; word-break: break-word; }
.metric-value-line { display: flex; align-items: baseline; width: 100%; min-width: 0; padding: 0; border: 0; color: var(--metric-value); background: transparent; white-space: nowrap; cursor: pointer; }
.metric-value-text, .metric-value-prefix { font-size: var(--metric-value-size); font-weight: 700; font-variant-numeric: tabular-nums; }
.metric-value-unit, .metric-value-suffix { flex: 0 0 auto; margin-left: 4px; font-size: var(--metric-unit-size); }
.metric-status { color: var(--metric-label); font-size: var(--metric-status-size); }
.metric-status--positive { color: var(--metric-status-positive); }
.metric-status--warning { color: var(--metric-status-warning); }
.metric-status--negative { color: var(--metric-status-negative); }
.metric-tooltip { position: absolute; z-index: 2; left: 12px; bottom: 8px; max-width: calc(100% - 24px); padding: 6px 8px; color: var(--metric-tooltip-color); background: var(--metric-tooltip-bg); border-radius: 4px; }

.metric-card-renderer--default-grid .metric-item,
.metric-card-renderer--hero-1 .metric-item,
.metric-card-renderer--hero-2 .metric-item--support,
.metric-card-renderer--legacy-vertical .metric-item {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  column-gap: 12px;
  align-items: center;
  padding-block: 4px;
}
.metric-card-renderer--default-grid .metric-label,
.metric-card-renderer--hero-1 .metric-label { font-size: var(--metric-row-label-size); color: var(--metric-value); }
.metric-card-renderer--default-grid .metric-value-line,
.metric-card-renderer--hero-1 .metric-value-line,
.metric-card-renderer--hero-2 .metric-item--support .metric-value-line,
.metric-card-renderer--legacy-vertical .metric-value-line { width: auto; justify-content: flex-end; }
.metric-card-renderer--hero-1 .metric-item--hero .metric-label { font-size: var(--metric-row-label-size); font-weight: 500; }
.metric-card-renderer--hero-1 .metric-item--hero { padding-block: 6px; }

.metric-card-renderer--hero-2 .metric-item--hero {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  justify-content: center;
}
.metric-card-renderer--hero-2 .metric-item--hero .metric-value-line { justify-content: flex-start; }

.metric-card-renderer--hero-3 .metric-item {
  align-items: center;
  text-align: center;
}
.metric-card-renderer--hero-3 .metric-value-line { justify-content: center; }

.metric-card-renderer--equal-pair .metric-item,
.metric-card-renderer--equal-strip .metric-item {
  align-items: center;
  border-bottom-color: transparent;
  text-align: center;
}
.metric-card-renderer--equal-pair .metric-value-line,
.metric-card-renderer--equal-strip .metric-value-line { justify-content: center; }
</style>
