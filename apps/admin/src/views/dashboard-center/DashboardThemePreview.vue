<template>
  <div class="theme-preview" :style="previewStyle">
    <div class="preview-panel" :style="panelStyle">
      <div class="preview-topline">
        <div class="mini-metric">
          <span>本月销售</span>
          <strong>128.6万</strong>
        </div>
        <div class="mini-legend">
          <span><i :style="{ background: theme.palette[0] }"></i>销售额</span>
          <span><i :style="{ background: theme.palette[1] }"></i>完成率</span>
        </div>
      </div>
      <div class="mini-chart">
        <div class="mini-axis mini-y-axis">
          <span>120</span>
          <span>60</span>
          <span>0</span>
        </div>
        <div class="mini-plot" :style="plotStyle">
          <div class="mini-grid"><i></i><i></i><i></i></div>
          <div class="mini-bars">
            <i
              v-for="(height, index) in barHeights"
              :key="index"
              :style="barStyle(index, height)"
            ><span>{{ barValues[index] }}</span></i>
          </div>
          <svg class="mini-line" viewBox="0 0 100 48" preserveAspectRatio="none" aria-hidden="true">
            <polyline :points="linePoints" :style="lineStyle" />
            <circle
              v-for="point in lineDots"
              :key="point.cx"
              :cx="point.cx"
              :cy="point.cy"
              r="1.8"
              :fill="theme.palette[1]"
            />
          </svg>
          <div class="mini-axis mini-x-axis">
            <span>一月</span><span>二月</span><span>三月</span><span>四月</span><span>五月</span>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import type { DashboardThemeDefinition } from '@shared/dashboardThemes';

const props = defineProps<{ theme: DashboardThemeDefinition }>();
const barHeights = [38, 62, 48, 78, 58];
const barValues = [42, 68, 53, 86, 64];
const lineDots = [
  { cx: 10, cy: 31 },
  { cx: 30, cy: 20 },
  { cx: 50, cy: 26 },
  { cx: 70, cy: 11 },
  { cx: 90, cy: 17 },
];
const linePoints = lineDots.map((point) => `${point.cx},${point.cy}`).join(' ');
const previewStyle = computed(() => {
  const image = props.theme.canvas.backgroundImage;
  const overlay = props.theme.canvas.backgroundOverlay;
  return {
    backgroundColor: props.theme.canvas.backgroundColor,
    backgroundImage: image
      ? `${overlay ? `linear-gradient(${overlay}, ${overlay}), ` : ''}url(${image})`
      : 'none',
    backgroundSize: props.theme.canvas.backgroundFit,
    backgroundPosition: props.theme.canvas.backgroundPosition,
    color: props.theme.text.primary,
  };
});
const panelStyle = computed(() => ({
  background: props.theme.component.backgroundColor,
  borderColor: props.theme.component.borderColor,
  borderRadius: `${Math.min(props.theme.component.borderRadius, 8)}px`,
  boxShadow: props.theme.component.boxShadow,
}));
const plotStyle = computed(() => ({
  '--axis-color': props.theme.chart.axisColor,
  '--grid-color': props.theme.chart.splitLineColor,
  '--label-color': props.theme.chart.label.color,
}));
const lineStyle = computed(() => ({
  fill: 'none',
  stroke: props.theme.palette[1],
  strokeWidth: props.theme.chart.line.width,
  filter: props.theme.chart.line.glow === 'none' ? 'none' : `drop-shadow(0 0 2px ${props.theme.chart.line.glow})`,
}));

function barStyle(index: number, height: number) {
  const colors = props.theme.chart.bar.gradientStops;
  const fallback = props.theme.palette[index % props.theme.palette.length];
  const background = props.theme.chart.bar.fillMode === 'solid'
    ? fallback
    : `linear-gradient(180deg, ${colors[0] || fallback}, ${colors[1] || fallback})`;
  return {
    height: `${height}%`,
    maxWidth: `${Math.min(props.theme.chart.bar.maxWidth, 18)}px`,
    background,
    borderRadius: `${Math.min(props.theme.chart.bar.radius, 4)}px ${Math.min(props.theme.chart.bar.radius, 4)}px 0 0`,
    boxShadow: props.theme.chart.bar.glow === 'none' ? 'none' : `0 0 5px ${props.theme.chart.bar.glow}`,
  };
}
</script>

<style scoped>
.theme-preview { height: 142px; padding: 9px; overflow: hidden; background-repeat: no-repeat; }
.preview-panel { height: 100%; display: grid; grid-template-rows: auto 1fr; gap: 6px; padding: 9px 10px 8px; border: 1px solid; overflow: hidden; }
.preview-topline { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; }
.mini-metric { display: grid; gap: 1px; }
.mini-metric span { color: v-bind('props.theme.text.secondary'); font-size: 8px; }
.mini-metric strong { color: v-bind('props.theme.metric.valueColor'); font-size: 15px; line-height: 1.1; letter-spacing: 0; }
.mini-legend { display: flex; gap: 6px; color: v-bind('props.theme.chart.legend.color'); font-size: 7px; }
.mini-legend span { display: inline-flex; align-items: center; gap: 2px; white-space: nowrap; }
.mini-legend i { width: 6px; height: 3px; border-radius: 1px; }
.mini-chart { min-height: 0; display: grid; grid-template-columns: 18px minmax(0, 1fr); gap: 4px; }
.mini-y-axis { height: 62px; display: flex; flex-direction: column; justify-content: space-between; align-items: flex-end; padding: 1px 0 9px; }
.mini-axis { color: var(--label-color); font-size: 7px; line-height: 1; }
.mini-plot { position: relative; min-width: 0; height: 62px; border-left: 1px solid var(--axis-color); border-bottom: 1px solid var(--axis-color); }
.mini-grid { position: absolute; inset: 0 0 9px; display: flex; flex-direction: column; justify-content: space-between; pointer-events: none; }
.mini-grid i { width: 100%; border-top: 1px dashed var(--grid-color); }
.mini-bars { position: absolute; inset: 4px 2px 9px; display: flex; align-items: end; justify-content: space-around; gap: 4px; }
.mini-bars > i { position: relative; flex: 1; min-width: 5px; }
.mini-bars > i span { position: absolute; left: 50%; bottom: calc(100% + 1px); transform: translateX(-50%); color: var(--label-color); font-size: 6px; font-style: normal; line-height: 1; }
.mini-line { position: absolute; inset: 0 2px 9px; width: calc(100% - 4px); height: calc(100% - 9px); overflow: visible; pointer-events: none; }
.mini-x-axis { position: absolute; right: 0; bottom: 0; left: 0; height: 8px; display: flex; justify-content: space-around; align-items: end; }
</style>
