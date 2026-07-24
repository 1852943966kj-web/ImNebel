<template>
  <div
    v-if="layoutMode === 'canvas'"
    class="dashboard-canvas-renderer"
    :class="{ 'dashboard-canvas-renderer--readonly': readonly }"
    :style="workbenchStyle"
    data-dashboard-canvas-renderer="true"
    :aria-readonly="readonly"
  >
    <div class="dashboard-canvas-renderer__canvas" :style="renderCanvasStyle" data-dashboard-canvas="true">
      <DashboardCanvasBackground
        :background-color="canvasStyle.backgroundColor"
        :background-image="canvasStyle.backgroundImage"
        :background-fit="canvasStyle.backgroundFit"
        :background-position="canvasStyle.backgroundPosition"
        :background-image-height="canvasStyle.backgroundImageHeight"
        :background-overlay="canvasStyle.backgroundOverlay"
      />
      <div
        v-for="comp in renderComponents"
        :key="comp.id"
        :data-component-id="comp.id"
        :class="['dashboard-canvas-renderer__widget', { 'dashboard-canvas-renderer__widget--refreshing': refreshingComponentIds.has(comp.id) }]"
        :style="widgetStyle(comp)"
      >
        <component :is="resolvePreviewComponent(comp)" v-bind="previewComponentProps(comp, 'canvas')" />
        <div
          v-if="refreshingComponentIds.has(comp.id)"
          class="dashboard-canvas-renderer__refresh-indicator"
        >
          <span></span>正在联动更新
        </div>
      </div>
    </div>
  </div>
  <div
    v-else
    class="dashboard-canvas-renderer dashboard-canvas-renderer--adaptive"
    :style="adaptiveSurfaceStyle"
    data-dashboard-canvas-renderer="true"
    data-layout-mode="adaptive"
    :aria-readonly="readonly"
  >
    <DashboardReadingGrid :layout="adaptiveLayout">
      <template #item="{ item }">
        <div
          :class="[
            'dashboard-canvas-renderer__adaptive-widget',
            { 'dashboard-canvas-renderer__widget--refreshing': refreshingComponentIds.has(item.id) },
          ]"
          :style="adaptiveWidgetStyle(componentForItem(item.id))"
        >
          <component
            :is="resolvePreviewComponent(componentForItem(item.id))"
            v-bind="previewComponentProps(componentForItem(item.id), 'adaptive')"
          />
          <div
            v-if="refreshingComponentIds.has(item.id)"
            class="dashboard-canvas-renderer__refresh-indicator"
          >
            <span></span>正在联动更新
          </div>
        </div>
      </template>
    </DashboardReadingGrid>
  </div>
</template>

<script setup lang="ts">
import { computed, type Component } from 'vue';
import type { CanvasStyle, EditorComponent } from '@/types/dashboard-center';
import ChartComponent from '@/editor-components/chart/Component.vue';
import TextComponent from '@/editor-components/text/Component.vue';
import PictureComponent from '@/editor-components/picture/Component.vue';
import FilterComponent from '@/editor-components/filter/Component.vue';
import GroupComponent from '@/editor-components/group/Component.vue';
import DecorationComponent from '@/editor-components/decoration/Component.vue';
import MetricCardComponent from '@/editor-components/metricCard/Component.vue';
import DashboardCanvasBackground from '@shared/components/DashboardCanvasBackground.vue';
import DashboardReadingGrid from '@shared/components/DashboardReadingGrid.vue';
import { resolveAdaptiveDashboardLayout } from '@shared/dashboardPresentation';
import {
  deriveDashboardComponentThemeRuntime,
  resolveDashboardComponentSurface,
  type DashboardThemeRuntime,
} from '@shared/dashboardThemes';
import { visibleDashboardLayoutComponents } from '@shared/dashboardLayoutVariants';
import { resolveDashboardChartType } from '@shared/dashboardComponentSemantics';

const props = withDefaults(defineProps<{
  components: EditorComponent[];
  canvasStyle: CanvasStyle;
  themeRuntime: DashboardThemeRuntime;
  scale?: number;
  layoutMode?: 'canvas' | 'adaptive';
  viewport?: { width: number; height: number };
  refreshingComponentIds?: Set<string>;
  readonly?: boolean;
}>(), {
  refreshingComponentIds: () => new Set<string>(),
  readonly: true,
  scale: 1,
  layoutMode: 'canvas',
  viewport: () => ({ width: 1440, height: 760 }),
});

const componentMap: Record<string, Component> = {
  chart: ChartComponent,
  text: TextComponent,
  picture: PictureComponent,
  filter: FilterComponent,
  group: GroupComponent,
  decoration: DecorationComponent,
  metricCard: MetricCardComponent,
};

const renderComponents = computed(() => visibleDashboardLayoutComponents(props.components));
const componentById = computed(() => new Map(renderComponents.value.map((component) => [component.id, component])));
const adaptiveLayout = computed(() => resolveAdaptiveDashboardLayout({
  components: renderComponents.value,
  viewport: props.viewport,
}));

const workbenchStyle = computed(() => ({
  width: `${(props.canvasStyle.width || 1920) * props.scale}px`,
  height: `${(props.canvasStyle.height || 1080) * props.scale}px`,
}));

const renderCanvasStyle = computed(() => {
  const tokens = props.themeRuntime.tokens;
  return {
    width: `${props.canvasStyle.width || 1920}px`,
    height: `${props.canvasStyle.height || 1080}px`,
    transform: `scale(${props.scale})`,
    transformOrigin: 'top left',
    backgroundColor: props.canvasStyle.backgroundColor,
    color: tokens.text.primary,
  };
});

const adaptiveSurfaceStyle = computed(() => {
  const tokens = props.themeRuntime.tokens;
  const backgroundImage = props.canvasStyle.backgroundImage
    ? `url(${props.canvasStyle.backgroundImage})`
    : 'none';
  return {
    backgroundColor: props.canvasStyle.backgroundColor || tokens.canvas.background,
    backgroundImage,
    backgroundSize: props.canvasStyle.backgroundFit || 'cover',
    backgroundPosition: props.canvasStyle.backgroundPosition || 'center',
    color: tokens.text.primary,
  };
});

function componentVisualOverrides(comp: EditorComponent) {
  return (comp as any).dashboardVisualOverrides || (comp.viewConfig as any)?.dashboardVisualOverrides;
}

function componentTheme(comp: EditorComponent) {
  return deriveDashboardComponentThemeRuntime(
    props.themeRuntime,
    componentVisualOverrides(comp),
  );
}

function widgetStyle(comp: EditorComponent): Record<string, string | number> {
  const px = (props.canvasStyle.grid || 10) * 2;
  const theme = componentTheme(comp);
  const tokens = theme.tokens;
  const surface = resolveDashboardComponentSurface({
    componentKind: comp.innerType,
    chartType: resolveDashboardChartType({ innerType: comp.innerType, viewConfig: comp.viewConfig }),
    themeRuntime: theme,
    dashboardVisualOverrides: componentVisualOverrides(comp),
    borderStyle: comp.style?.borderStyle ?? 'solid',
  });
  return {
    left: `${comp.x * px}px`,
    top: `${comp.y * px}px`,
    width: `${comp.sizeX * px}px`,
    height: `${comp.sizeY * px}px`,
    opacity: comp.style?.opacity ?? 1,
    borderRadius: `${theme.component.radius}px`,
    border: surface.border,
    backgroundColor: surface.backgroundColor,
    color: comp.style?.color || tokens.text.primary,
    boxShadow: surface.boxShadow,
    '--dashboard-surface-component': tokens.surface.component,
    '--dashboard-surface-plot': tokens.surface.plot,
    '--dashboard-surface-tint': tokens.surface.tint,
    '--dashboard-text-primary': tokens.text.primary,
    '--dashboard-text-secondary': tokens.text.secondary,
    '--dashboard-border-subtle': tokens.border.subtle,
    '--dashboard-state-selected-surface': tokens.state.selectedSurface,
    '--dashboard-state-refreshing-surface': tokens.state.refreshingSurface,
    '--dashboard-state-accent': tokens.state.accent,
    '--dashboard-focus-ring': tokens.focus.ring,
  };
}

function adaptiveWidgetStyle(comp: EditorComponent): Record<string, string | number> {
  const theme = componentTheme(comp);
  const tokens = theme.tokens;
  const surface = resolveDashboardComponentSurface({
    componentKind: comp.innerType,
    chartType: resolveDashboardChartType({ innerType: comp.innerType, viewConfig: comp.viewConfig }),
    themeRuntime: theme,
    dashboardVisualOverrides: componentVisualOverrides(comp),
    borderStyle: comp.style?.borderStyle ?? 'solid',
  });
  return {
    opacity: comp.style?.opacity ?? 1,
    borderRadius: `${theme.component.radius}px`,
    border: surface.border,
    backgroundColor: surface.backgroundColor,
    color: comp.style?.color || tokens.text.primary,
    boxShadow: surface.boxShadow,
    '--dashboard-surface-component': tokens.surface.component,
    '--dashboard-surface-plot': tokens.surface.plot,
    '--dashboard-surface-tint': tokens.surface.tint,
    '--dashboard-text-primary': tokens.text.primary,
    '--dashboard-text-secondary': tokens.text.secondary,
    '--dashboard-border-subtle': tokens.border.subtle,
    '--dashboard-state-selected-surface': tokens.state.selectedSurface,
    '--dashboard-state-refreshing-surface': tokens.state.refreshingSurface,
    '--dashboard-state-accent': tokens.state.accent,
    '--dashboard-focus-ring': tokens.focus.ring,
  };
}

function componentForItem(id: string): EditorComponent {
  return componentById.value.get(id) as EditorComponent;
}

function previewComponentProps(comp: EditorComponent, mode: 'canvas' | 'adaptive') {
  return {
    element: comp,
    renderScale: mode === 'adaptive' ? 1 : props.scale,
    ...(['chart', 'metricCard', 'filter', 'text', 'group'].includes(comp.innerType)
      ? {
          themeRuntime: componentTheme(comp),
          ...(comp.innerType === 'chart'
            ? { presentationMode: props.readonly || mode === 'adaptive' ? 'dashboard' : 'editor' }
            : {}),
        }
      : {}),
  };
}

function resolvePreviewComponent(comp: EditorComponent) {
  return componentMap[comp.innerType] || componentMap.decoration;
}
</script>

<style scoped>
.dashboard-canvas-renderer {
  position: relative;
  flex: none;
}

.dashboard-canvas-renderer--adaptive {
  width: 100%;
  min-width: 0;
  min-height: 100%;
}

.dashboard-canvas-renderer__canvas {
  position: relative;
  overflow: hidden;
  border: 1px solid var(--dashboard-border-subtle, transparent);
}

.dashboard-canvas-renderer__widget {
  position: absolute;
  z-index: 3;
  overflow: hidden;
  transition: opacity 0.16s ease;
}

.dashboard-canvas-renderer__adaptive-widget {
  position: relative;
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  box-sizing: border-box;
  transition: opacity 0.16s ease;
}

.dashboard-canvas-renderer__widget--refreshing {
  opacity: 0.86;
}

.dashboard-canvas-renderer__refresh-indicator {
  position: absolute;
  top: 8px;
  right: 8px;
  z-index: 8;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 3px 7px;
  border: 1px solid var(--dashboard-border-subtle);
  border-radius: 999px;
  background: var(--dashboard-state-refreshing-surface);
  color: var(--dashboard-text-primary);
  font-size: 11px;
  line-height: 16px;
  pointer-events: none;
}

.dashboard-canvas-renderer__refresh-indicator span {
  width: 7px;
  height: 7px;
  border: 1.5px solid var(--dashboard-state-accent);
  border-right-color: transparent;
  border-radius: 50%;
  animation: dashboard-canvas-refresh-spin 0.7s linear infinite;
}

@keyframes dashboard-canvas-refresh-spin {
  to { transform: rotate(360deg); }
}
</style>
