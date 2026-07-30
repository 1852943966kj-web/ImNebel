<template>
  <div
    v-if="effectiveLayoutMode === 'canvas'"
    class="dashboard-canvas-presentation dashboard-canvas-renderer"
    :class="[
      rootClass,
      { 'dashboard-canvas-renderer--readonly': readonly },
    ]"
    :style="presentation.viewportStyle"
    data-dashboard-canvas-renderer="true"
    data-dashboard-canvas-presentation="true"
    :data-dashboard-camera="JSON.stringify(presentation.camera)"
    :data-dashboard-framing="presentation.framing"
    data-layout-mode="canvas"
    :aria-readonly="readonly"
  >
    <DashboardCanvasBackground
      class="dashboard-canvas-presentation__surface-background"
      :background-color="normalizedCanvasStyle.backgroundColor"
      :background-image="normalizedCanvasStyle.backgroundImage"
      :background-fit="normalizedCanvasStyle.backgroundFit"
      :background-position="normalizedCanvasStyle.backgroundPosition"
      :background-overlay="normalizedCanvasStyle.backgroundOverlay"
    />
    <div
      class="dashboard-canvas-presentation__canvas dashboard-canvas-renderer__canvas"
      :style="presentation.canvasStyle"
      data-dashboard-canvas="true"
    >
      <div
        v-for="widget in presentation.widgets"
        :key="widget.id"
        :data-component-id="widget.id"
        :data-dashboard-logical-frame="logicalFrameEvidence(widget)"
        :class="[
          'dashboard-canvas-presentation__widget',
          'dashboard-canvas-renderer__widget',
          widgetClassFor(widget, 'canvas'),
          { 'dashboard-canvas-renderer__widget--refreshing': isRefreshing(widget.id) },
        ]"
        :style="widgetStyleFor(widget, 'canvas')"
      >
        <slot name="widget" :component="widget.component" :widget="widget" :mode="canvasMode" />
        <div
          v-if="isRefreshing(widget.id)"
          class="dashboard-canvas-presentation__refresh-indicator dashboard-canvas-renderer__refresh-indicator"
          data-dashboard-refresh-indicator="compact"
          role="status"
          aria-live="polite"
          aria-label="正在联动更新"
          title="正在联动更新"
        >
          <span class="dashboard-canvas-presentation__refresh-spinner" aria-hidden="true"></span>
          <span class="dashboard-canvas-presentation__refresh-text">正在联动更新</span>
        </div>
      </div>
    </div>
  </div>

  <div
    v-else
    class="dashboard-canvas-presentation dashboard-canvas-renderer dashboard-canvas-renderer--adaptive"
    :class="rootClass"
    :style="adaptiveSurfaceStyle"
    data-dashboard-canvas-renderer="true"
    data-dashboard-canvas-presentation="true"
    data-layout-mode="adaptive"
    :aria-readonly="readonly"
  >
    <DashboardReadingGrid :layout="adaptiveLayout">
      <template #item="{ item }">
        <div
          v-if="componentForItem(item.id)"
          :data-dashboard-logical-frame="logicalFrameEvidence(adaptiveWidgetFor(item))"
          :class="[
            'dashboard-canvas-presentation__adaptive-widget',
            'dashboard-canvas-renderer__adaptive-widget',
            widgetClassFor(adaptiveWidgetFor(item), 'adaptive'),
            { 'dashboard-canvas-renderer__widget--refreshing': isRefreshing(item.id) },
          ]"
          :style="widgetStyleFor(adaptiveWidgetFor(item), 'adaptive')"
        >
          <slot
            name="widget"
            :component="componentForItem(item.id)"
            :widget="adaptiveWidgetFor(item)"
            :mode="adaptiveMode"
          />
          <div
            v-if="isRefreshing(item.id)"
            class="dashboard-canvas-presentation__refresh-indicator dashboard-canvas-renderer__refresh-indicator"
            data-dashboard-refresh-indicator="compact"
            role="status"
            aria-live="polite"
            aria-label="正在联动更新"
            title="正在联动更新"
          >
            <span class="dashboard-canvas-presentation__refresh-spinner" aria-hidden="true"></span>
            <span class="dashboard-canvas-presentation__refresh-text">正在联动更新</span>
          </div>
        </div>
      </template>
    </DashboardReadingGrid>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import DashboardCanvasBackground from './DashboardCanvasBackground.vue';
import DashboardReadingGrid from './DashboardReadingGrid.vue';
import {
  resolveAdaptiveDashboardLayout,
  resolveAdaptiveDashboardItemWidth,
  type AdaptiveDashboardLayoutItem,
} from '../dashboardPresentation';
import {
  resolveDashboardCanvasPresentation,
  type DashboardCanvasFraming,
  type DashboardCanvasLayoutMode,
  type DashboardCanvasPresentationWidget,
  type DashboardCanvasStyleLike,
  type DashboardComponentLike,
} from '../dashboardCanvasPresentation';

type PresentationWidget = DashboardCanvasPresentationWidget<DashboardComponentLike>;
type InputComponent = Record<string, any>;
type InputCanvasStyle = Record<string, any>;
type NormalizedCanvasStyle = DashboardCanvasStyleLike & {
  backgroundColor: string;
  backgroundImage: string | null;
  backgroundFit: 'cover' | 'contain' | 'fill';
  backgroundPosition: string;
  backgroundImageHeight: number | null;
  backgroundOverlay: string | null;
};
type WidgetSurfaceStyleResolver = (
  component: any,
  widget: PresentationWidget,
  mode: DashboardCanvasLayoutMode,
) => Record<string, string | number>;
type WidgetClassResolver = (
  component: any,
  widget: PresentationWidget,
  mode: DashboardCanvasLayoutMode,
) => unknown;

const props = withDefaults(defineProps<{
  components: InputComponent[];
  canvasStyle: InputCanvasStyle;
  layoutMode?: DashboardCanvasLayoutMode;
  framing?: DashboardCanvasFraming;
  viewport?: { width: number; height: number };
  refreshingComponentIds?: Set<string>;
  readonly?: boolean;
  fitPadding?: number;
  horizontalPadding?: number;
  verticalPadding?: number;
  minScale?: number;
  maxScale?: number;
  scaleOverride?: number | null;
  textColor?: string;
  rootClass?: string;
  widgetClass?: string | WidgetClassResolver | null;
  widgetSurfaceStyle?: WidgetSurfaceStyleResolver | null;
}>(), {
  components: () => [],
  viewport: () => ({ width: 1440, height: 760 }),
  refreshingComponentIds: () => new Set<string>(),
  readonly: true,
  framing: 'authored',
  fitPadding: 0,
  horizontalPadding: undefined,
  verticalPadding: undefined,
  minScale: 0.1,
  maxScale: 1,
  scaleOverride: null,
  textColor: 'inherit',
  rootClass: '',
  widgetClass: null,
  widgetSurfaceStyle: null,
});
defineSlots<{
  widget(props: {
    component: any;
    widget: PresentationWidget;
    mode: DashboardCanvasLayoutMode;
  }): any;
}>();

const canvasMode: DashboardCanvasLayoutMode = 'canvas';
const adaptiveMode: DashboardCanvasLayoutMode = 'adaptive';
const effectiveLayoutMode = computed<DashboardCanvasLayoutMode>(() =>
  props.layoutMode === 'adaptive' ? 'adaptive' : 'canvas',
);
const normalizedCanvasStyle = computed<NormalizedCanvasStyle>(() => {
  const source = props.canvasStyle || {};
  const backgroundFit = String(source.backgroundFit || '').trim();
  return {
    ...source,
    width: Number(source.width),
    height: Number(source.height),
    grid: Number(source.grid),
    backgroundColor: String(source.backgroundColor || 'transparent'),
    backgroundImage: source.backgroundImage ? String(source.backgroundImage) : null,
    backgroundFit: backgroundFit === 'contain' || backgroundFit === 'fill' ? backgroundFit : 'cover',
    backgroundPosition: String(source.backgroundPosition || 'center'),
    backgroundImageHeight: Number.isFinite(Number(source.backgroundImageHeight)) && Number(source.backgroundImageHeight) > 0
      ? Number(source.backgroundImageHeight)
      : null,
    backgroundOverlay: source.backgroundOverlay ? String(source.backgroundOverlay) : null,
  };
});
const renderComponents = computed<DashboardComponentLike[]>(() =>
  (Array.isArray(props.components) ? props.components : [])
    .filter((component) => component?.attr?.isShow !== false)
    .map((component) => component as DashboardComponentLike),
);
const componentById = computed(() => new Map(renderComponents.value.map((component, index) => [
  String(component.id || component.componentCode || `component-${index + 1}`),
  component,
])));
const presentation = computed(() => resolveDashboardCanvasPresentation({
  canvasStyle: normalizedCanvasStyle.value,
  components: renderComponents.value,
  viewport: props.viewport,
  layoutMode: effectiveLayoutMode.value,
  framing: props.framing,
  fitPadding: props.fitPadding,
  horizontalPadding: props.horizontalPadding,
  verticalPadding: props.verticalPadding,
  minScale: props.minScale,
  maxScale: props.maxScale,
  scaleOverride: props.scaleOverride,
  textColor: props.textColor,
}));
const adaptiveLayout = computed(() => resolveAdaptiveDashboardLayout({
  components: renderComponents.value.map((component, index) => ({
    id: String(component.id || component.componentCode || `component-${index + 1}`),
    componentId: String(component.id || component.componentCode || `component-${index + 1}`),
    componentCode: String(component.componentCode || component.id || `component-${index + 1}`),
    innerType: String(component.innerType || ''),
    componentType: String(component.componentType || component.innerType || ''),
    x: Number(component.x),
    y: Number(component.y),
    sizeX: Number(component.sizeX),
    sizeY: Number(component.sizeY),
    viewConfig: component.viewConfig as { chartType?: string } | undefined,
  })),
  viewport: props.viewport,
}));
const adaptiveSurfaceStyle = computed(() => {
  const backgroundImage = normalizedCanvasStyle.value.backgroundImage
    ? `url(${normalizedCanvasStyle.value.backgroundImage})`
    : 'none';
  return {
    backgroundColor: String(normalizedCanvasStyle.value.backgroundColor || ''),
    backgroundImage,
    backgroundSize: String(normalizedCanvasStyle.value.backgroundFit || 'cover'),
    backgroundPosition: String(normalizedCanvasStyle.value.backgroundPosition || 'center'),
    color: props.textColor || 'inherit',
  };
});

function isRefreshing(id: string): boolean {
  return props.refreshingComponentIds.has(id);
}

function logicalFrameEvidence(widget: PresentationWidget): string {
  return JSON.stringify(widget.frame);
}

function componentForItem(id: string): DashboardComponentLike | undefined {
  return componentById.value.get(id);
}

function adaptiveWidgetFor(item: AdaptiveDashboardLayoutItem): PresentationWidget {
  const component = componentForItem(item.id) || { id: item.id };
  const width = resolveAdaptiveDashboardItemWidth(
    adaptiveLayout.value,
    item,
    props.viewport.width,
  );
  const height = Math.max(1, item.minHeight);
  return {
    id: item.id,
    component,
    frame: { left: 0, top: 0, width, height },
    style: {
      width: '100%',
      height: '100%',
      opacity: component.style?.opacity ?? 1,
    },
    runtimeContainer: {
      width,
      height,
      density: 'normal',
    },
    runtimePresentation: {
      enabled: true,
      renderScale: 1,
      fontWeight: 650,
    },
  };
}

function widgetClassFor(widget: PresentationWidget, mode: DashboardCanvasLayoutMode) {
  if (typeof props.widgetClass === 'function') {
    return props.widgetClass(widget.component, widget, mode);
  }
  return props.widgetClass || '';
}

function widgetStyleFor(widget: PresentationWidget, mode: DashboardCanvasLayoutMode): Record<string, string | number> {
  const surfaceStyle = props.widgetSurfaceStyle?.(widget.component, widget, mode) || {};
  const geometryStyle = mode === 'canvas'
    ? {
        position: 'absolute',
        ...widget.style,
      }
    : {
        position: 'relative',
        width: '100%',
        height: '100%',
        minWidth: 0,
        minHeight: 0,
        ...widget.style,
      };
  return {
    ...surfaceStyle,
    ...geometryStyle,
    boxSizing: 'border-box',
  };
}
</script>

<style scoped>
.dashboard-canvas-presentation {
  position: relative;
  flex: none;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}

.dashboard-canvas-presentation__canvas {
  position: relative;
  z-index: 1;
  overflow: hidden;
  border: 1px solid var(--dashboard-border-subtle, transparent);
}

.dashboard-canvas-presentation[data-dashboard-framing="optimize"] .dashboard-canvas-presentation__canvas {
  overflow: visible;
}

.dashboard-canvas-presentation__surface-background {
  z-index: 0;
}

.dashboard-canvas-presentation__widget,
.dashboard-canvas-presentation__adaptive-widget {
  z-index: 3;
  overflow: hidden;
  transition: opacity 0.16s ease;
}

.dashboard-canvas-renderer--adaptive {
  width: 100%;
  min-width: 0;
  min-height: 100%;
}

.dashboard-canvas-presentation__adaptive-widget {
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 0;
}

.dashboard-canvas-renderer__widget--refreshing {
  opacity: 1;
  box-shadow: inset 0 0 0 1px var(--dashboard-state-accent, var(--portal-state-accent, currentColor));
}

.dashboard-canvas-presentation__refresh-indicator {
  position: absolute;
  top: 4px;
  right: 4px;
  z-index: 8;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 16px;
  height: 16px;
  padding: 0;
  border: 1px solid var(--dashboard-border-subtle, currentColor);
  border-radius: 50%;
  background: var(--dashboard-state-refreshing-surface, var(--portal-state-refreshing-surface, rgba(255, 255, 255, 0.88)));
  color: var(--dashboard-text-primary, var(--portal-text-primary, currentColor));
  pointer-events: none;
}

.dashboard-canvas-presentation__refresh-spinner {
  width: 7px;
  height: 7px;
  border: 1.5px solid var(--dashboard-state-accent, var(--portal-state-accent, currentColor));
  border-right-color: transparent;
  border-radius: 50%;
  animation: dashboard-canvas-refresh-spin 0.7s linear infinite;
}

.dashboard-canvas-presentation__refresh-text {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}

@keyframes dashboard-canvas-refresh-spin {
  to { transform: rotate(360deg); }
}
</style>
