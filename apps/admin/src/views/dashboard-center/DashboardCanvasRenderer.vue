<template>
  <DashboardCanvasPresentationRenderer
    :components="renderComponents"
    :canvas-style="canvasStyle"
    :layout-mode="layoutMode"
    :framing="framing"
    :viewport="viewport"
    :refreshing-component-ids="refreshingComponentIds"
    :readonly="readonly"
    :scale-override="layoutMode === 'canvas' && framing === 'authored' ? scale : null"
    :min-scale="0.1"
    :max-scale="1"
    :text-color="themeRuntime.tokens.text.primary"
    :widget-surface-style="resolveWidgetSurfaceStyle"
  >
    <template #widget="{ component, widget, mode }">
      <component
        :is="resolvePreviewComponent(component)"
        v-bind="previewComponentProps(component, normalizeSlotMode(mode), widget)"
      />
    </template>
  </DashboardCanvasPresentationRenderer>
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
import DashboardCanvasPresentationRenderer from '@shared/components/DashboardCanvasPresentationRenderer.vue';
import type {
  DashboardCanvasFraming,
  DashboardCanvasLayoutMode,
  DashboardCanvasPresentationWidget,
} from '@shared/dashboardCanvasPresentation';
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
  layoutMode?: DashboardCanvasLayoutMode;
  framing?: DashboardCanvasFraming;
  viewport?: { width: number; height: number };
  refreshingComponentIds?: Set<string>;
  readonly?: boolean;
}>(), {
  refreshingComponentIds: () => new Set<string>(),
  readonly: true,
  scale: 1,
  layoutMode: 'canvas',
  framing: 'authored',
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

function asEditorComponent(component: unknown): EditorComponent {
  return component as EditorComponent;
}

function normalizeSlotMode(mode: unknown): DashboardCanvasLayoutMode {
  return mode === 'adaptive' ? 'adaptive' : 'canvas';
}

function componentVisualOverrides(comp: EditorComponent) {
  return (comp as any).dashboardVisualOverrides || (comp.viewConfig as any)?.dashboardVisualOverrides;
}

function componentTheme(comp: EditorComponent) {
  return deriveDashboardComponentThemeRuntime(
    props.themeRuntime,
    componentVisualOverrides(comp),
  );
}

function resolveWidgetSurfaceStyle(component: unknown): Record<string, string | number> {
  const comp = asEditorComponent(component);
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

function previewComponentProps(
  component: unknown,
  mode: DashboardCanvasLayoutMode,
  widget: DashboardCanvasPresentationWidget,
) {
  const comp = asEditorComponent(component);
  return {
    element: comp,
    ...(comp.innerType === 'chart'
      ? {}
      : { renderScale: mode === 'adaptive' ? 1 : widget.runtimePresentation.renderScale }),
    ...(['chart', 'metricCard', 'filter', 'text', 'group'].includes(comp.innerType)
      ? {
          themeRuntime: componentTheme(comp),
          ...(comp.innerType === 'chart'
            ? {
                presentationMode: props.readonly || mode === 'adaptive' ? 'dashboard' : 'editor',
                runtimeContainer: widget.runtimeContainer,
              }
            : {}),
        }
      : {}),
  };
}

function resolvePreviewComponent(component: unknown) {
  const comp = asEditorComponent(component);
  return componentMap[comp.innerType] || componentMap.decoration;
}
</script>
