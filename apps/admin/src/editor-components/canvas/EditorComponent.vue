<template>
  <div
    ref="editorComponentElement"
    class="editor-component"
    :class="{ 'is-active': isActive, 'is-dragging': isDragging, 'is-resizing': isResizing }"
    :data-component-id="element.id || element.componentCode"
    :data-dashboard-logical-frame="logicalFrameEvidence"
    data-runtime-state="ready"
    tabindex="0"
    role="group"
    :aria-label="componentAriaLabel"
    :style="componentStyle"
    @mousedown.stop="handleMouseDown"
    @keydown="handleKeyDown"
  >
    <!-- 内部组件内容 -->
    <div class="comp-content">
      <component :is="innerComp" :element="element" v-bind="innerComponentProps" />
    </div>

  </div>
  <Teleport to="body">
    <div
      v-if="isActive && transformOverlayLayout"
      class="comp-selection-border"
      :style="selectionBorderStyle"
    />
    <div
      v-if="isActive && !element.attr?.isLock && transformOverlayLayout"
      class="transform-interaction-overlay"
      :style="transformOverlayStyle"
    >
      <button
        v-for="direction in resizeDirections"
        :key="direction"
        type="button"
        class="resize-handle"
        :class="`resize-handle--${direction}`"
        :data-resize-direction="direction"
        :style="resizeHandleStyle(direction)"
        :aria-label="resizeHandleAriaLabel(direction)"
        @mousedown.stop="startResize($event, direction)"
        @keydown="handleResizeKeydown($event, direction)"
      ></button>
    </div>
    <output
      v-if="isResizing"
      class="resize-size-preview"
      :data-placement="resizePreviewOverlay.placement"
      :style="resizePreviewOverlay.style"
      aria-live="polite"
      aria-atomic="true"
    >{{ resizePreviewLabel }}</output>
  </Teleport>
</template>

<script setup lang="ts">
import { ref, computed, markRaw, onBeforeUnmount, onMounted, shallowRef, watch } from "vue";
import type { Component, VNode } from "vue";
import type { EditorComponent as EditorComponentType } from "@/types/dashboard-center";
import { useDashboardEditorStore } from "@/stores/dashboardEditor";
import {
  deriveDashboardComponentThemeRuntime,
  resolveDashboardComponentSurface,
  type DashboardThemeRuntime,
} from "@shared/dashboardThemes";
import { resolveDashboardChartType } from "@shared/dashboardComponentSemantics";
import { resolveDashboardComponentFrame } from "@shared/dashboardCanvasPresentation";
import {
  bindPointerTransformListeners,
  bindScreenGeometryTracking,
  createAnimationFrameCommitter,
  createTransformFinisher,
  resizeComponentRect,
  resolvePendingComponentScreenRect,
  resolveResizePreviewPlacement,
  resolveTransformOverlayLayout,
  type ComponentRect,
  type ResizeDirection,
  type ScreenRect,
} from "./componentResize";
import { isEditorInteractiveTarget } from "./editorInteraction";

// ---- 组件映射 ----
const COMPONENT_MAP: Record<string, () => Promise<Component>> = {
  chart: () => import("../chart/Component.vue"),
  text: () => import("../text/Component.vue"),
  picture: () => import("../picture/Component.vue"),
  filter: () => import("../filter/Component.vue"),
  group: () => import("../group/Component.vue"),
  decoration: () => import("../decoration/Component.vue"),
  metricCard: () => import("../metricCard/Component.vue"),
};

const DEFAULT_RENDER = (): VNode | null => null;

const props = defineProps<{
  element: EditorComponentType;
  isActive: boolean;
  gridSize: number;
  scale: number;
  themeRuntime: DashboardThemeRuntime;
}>();

const emit = defineEmits<{
  select: [el: EditorComponentType];
  updatePosition: [pos: { x?: number; y?: number; sizeX?: number; sizeY?: number }];
  updateGuide: [guide: { x?: number; y?: number } | null];
  transformStart: [payload: { kind: "move" | "resize"; rect: ComponentRect }];
  transformEnd: [payload: { kind: "move" | "resize"; rect: ComponentRect }];
}>();

const store = useDashboardEditorStore();
const componentVisualOverrides = computed(() =>
  (props.element as any).dashboardVisualOverrides || (props.element.viewConfig as any)?.dashboardVisualOverrides,
);
const componentThemeRuntime = computed(() => deriveDashboardComponentThemeRuntime(
  props.themeRuntime,
  componentVisualOverrides.value,
));
const logicalFrame = computed(() => resolveDashboardComponentFrame(props.element, props.gridSize));
const innerComponentProps = computed(() => ({
  ...(['chart', 'metricCard', 'filter', 'text', 'group'].includes(props.element.innerType)
    ? { themeRuntime: componentThemeRuntime.value }
    : {}),
  ...(props.element.innerType === 'chart'
    ? {
        editorViewportScale: props.scale,
        runtimeContainer: {
          width: logicalFrame.value.width,
          height: logicalFrame.value.height,
          density: 'normal' as const,
        },
      }
    : { renderScale: props.scale }),
}));
const componentAriaLabel = computed(() =>
  `选择看板组件：${props.element.label || props.element.name || props.element.componentCode || '未命名组件'}`,
);

function selectComponent() {
  emit("select", props.element);
}

function handleKeyDown(event: KeyboardEvent) {
  if (event.target !== event.currentTarget || isEditorInteractiveTarget(event.target)) return;
  if (event.key !== "Enter" && event.key !== " ") return;
  event.preventDefault();
  selectComponent();
}

// ---- 动态加载内部组件 ----
const innerComp = shallowRef<Component | (() => VNode | null)>(DEFAULT_RENDER);

watch(
  () => props.element.innerType,
  async (type) => {
    const loader = COMPONENT_MAP[type];
    if (loader) {
      const mod = await loader();
      innerComp.value = markRaw((mod as any).default || mod);
    } else {
      innerComp.value = DEFAULT_RENDER;
    }
  },
  { immediate: true }
);

// ---- 拖拽/缩放 ----
const isDragging = ref(false);
const isResizing = ref(false);
const editorComponentElement = ref<HTMLElement | null>(null);
const componentScreenRect = ref<ScreenRect | null>(null);
const measuredComponentRect = ref<ComponentRect | null>(null);
const measuredScreenUnitPixels = ref(1);
const resizePreviewRect = ref<ComponentRect | null>(null);
const resizeDirection = ref<ResizeDirection>("se");
const resizeDirections: ResizeDirection[] = ['nw', 'n', 'ne', 'w', 'e', 'sw', 's', 'se'];
const RESIZE_PREVIEW_SIZE = { width: 90, height: 26 } as const;
const RESIZE_DIRECTION_LABELS: Record<ResizeDirection, string> = {
  nw: '向左上调整组件大小',
  n: '向上调整组件高度',
  ne: '向右上调整组件大小',
  w: '向左调整组件宽度',
  e: '向右调整组件宽度',
  sw: '向左下调整组件大小',
  s: '向下调整组件高度',
  se: '向右下调整组件大小',
};
function resizeHandleAriaLabel(direction: ResizeDirection) {
  return RESIZE_DIRECTION_LABELS[direction];
}
const resizePreviewLabel = computed(() => {
  const rect = resizePreviewRect.value || componentRect();
  const pixelsPerUnit = props.gridSize * 2;
  return `${rect.sizeX * pixelsPerUnit} x ${rect.sizeY * pixelsPerUnit}`;
});
const activeComponentScreenRect = computed<ScreenRect | null>(() => {
  const pending = resizePreviewRect.value;
  const measuredScreen = componentScreenRect.value;
  const measuredLogical = measuredComponentRect.value;
  if (!isResizing.value || !pending || !measuredScreen || !measuredLogical) return measuredScreen;
  return resolvePendingComponentScreenRect({
    measuredScreenRect: measuredScreen,
    measuredComponentRect: measuredLogical,
    pendingComponentRect: pending,
    unitScreenPixels: measuredScreenUnitPixels.value,
  });
});
const transformOverlayLayout = computed(() => {
  const componentRect = activeComponentScreenRect.value;
  if (!componentRect) return null;
  return resolveTransformOverlayLayout({
    componentRect,
    viewport: {
      width: typeof window === "undefined" ? 1920 : window.innerWidth,
      height: typeof window === "undefined" ? 1080 : window.innerHeight,
    },
    minimumInteractiveSize: 36,
    handleSize: 9,
    margin: 4,
  });
});
const selectionBorderStyle = computed(() => {
  const rect = transformOverlayLayout.value?.selection;
  if (!rect) return {};
  return {
    left: `${rect.left}px`,
    top: `${rect.top}px`,
    width: `${rect.width}px`,
    height: `${rect.height}px`,
  };
});
const transformOverlayStyle = computed(() => {
  const frame = transformOverlayLayout.value?.frame;
  if (!frame) return {};
  return {
    left: `${frame.left}px`,
    top: `${frame.top}px`,
    width: `${frame.width}px`,
    height: `${frame.height}px`,
    "--dashboard-focus-ring": componentThemeRuntime.value.tokens.focus.ring,
  };
});
function resizeHandleStyle(direction: ResizeDirection) {
  const layout = transformOverlayLayout.value;
  if (!layout) return {};
  const rect = layout.handles[direction];
  return {
    left: `${rect.left - layout.frame.left}px`,
    top: `${rect.top - layout.frame.top}px`,
    width: `${rect.width}px`,
    height: `${rect.height}px`,
  };
}
const resizePreviewOverlay = computed(() => {
  const host = activeComponentScreenRect.value;
  const viewportWidth = typeof window === "undefined" ? 1920 : window.innerWidth;
  const viewportHeight = typeof window === "undefined" ? 1080 : window.innerHeight;
  if (!host) {
    return {
      placement: "right",
      style: { left: "8px", top: "8px" },
    };
  }
  const placement = resolveResizePreviewPlacement({
    hostRect: host,
    previewSize: RESIZE_PREVIEW_SIZE,
    viewport: { width: viewportWidth, height: viewportHeight },
    preferredDirection: resizeDirection.value,
    gap: 8,
    margin: 8,
  });
  return {
    placement: placement.placement,
    style: { left: `${placement.rect.left}px`, top: `${placement.rect.top}px` },
  };
});

const logicalFrameEvidence = computed(() => JSON.stringify(logicalFrame.value));

const componentStyle = computed(() => {
  const el = props.element;
  const frame = logicalFrame.value;
  const theme = componentThemeRuntime.value;
  const tokens = theme.tokens;
  const surface = resolveDashboardComponentSurface({
    componentKind: el.innerType,
    chartType: resolveDashboardChartType({ innerType: el.innerType, viewConfig: el.viewConfig }),
    themeRuntime: theme,
    dashboardVisualOverrides: componentVisualOverrides.value,
    borderStyle: el.style.borderStyle || "solid",
  });
  return {
    left: `${frame.left}px`,
    top: `${frame.top}px`,
    width: `${frame.width}px`,
    height: `${frame.height}px`,
    opacity: el.style.opacity,
    borderRadius: `${theme.component.radius}px`,
    border: surface.border,
    backgroundColor: surface.backgroundColor,
    color: el.style.color || tokens.text.primary,
    boxShadow: surface.boxShadow,
    zIndex: isDragging.value || isResizing.value ? 1000 : 1,
    "--dashboard-surface-component": tokens.surface.component,
    "--dashboard-surface-plot": tokens.surface.plot,
    "--dashboard-surface-tint": tokens.surface.tint,
    "--dashboard-text-primary": tokens.text.primary,
    "--dashboard-text-secondary": tokens.text.secondary,
    "--dashboard-border-subtle": tokens.border.subtle,
    "--dashboard-state-selected-surface": tokens.state.selectedSurface,
    "--dashboard-focus-ring": tokens.focus.ring,
  };
});

let removeScreenGeometryListeners: (() => void) | null = null;

function measureComponentScreenRect() {
  const rect = editorComponentElement.value?.getBoundingClientRect();
  componentScreenRect.value = rect
    ? { left: rect.left, top: rect.top, width: rect.width, height: rect.height }
    : null;
  measuredComponentRect.value = rect ? componentRect() : null;
  measuredScreenUnitPixels.value = props.gridSize * 2 * Math.max(0.1, Number(props.scale) || 1);
}

function stopScreenGeometryTracking() {
  removeScreenGeometryListeners?.();
  removeScreenGeometryListeners = null;
}

function startScreenGeometryTracking() {
  stopScreenGeometryTracking();
  const element = editorComponentElement.value;
  if (!element) return;
  removeScreenGeometryListeners = bindScreenGeometryTracking({
    target: {
      addEventListener: (type, listener, capture) => window.addEventListener(type, listener, capture),
      removeEventListener: (type, listener, capture) => window.removeEventListener(type, listener, capture),
    },
    element,
    measure: measureComponentScreenRect,
    createResizeObserver: typeof ResizeObserver === "undefined"
      ? undefined
      : (listener) => {
          const observer = new ResizeObserver(listener);
          return {
            observe: (target) => observer.observe(target as Element),
            disconnect: () => observer.disconnect(),
          };
        },
  });
}

watch(
  () => props.isActive,
  (active) => {
    if (active) startScreenGeometryTracking();
    else {
      finishActiveTransform();
      stopScreenGeometryTracking();
      componentScreenRect.value = null;
      measuredComponentRect.value = null;
    }
  },
  { flush: "post" },
);
watch(
  () => [props.element.x, props.element.y, props.element.sizeX, props.element.sizeY, props.gridSize, props.scale],
  () => {
    if (props.isActive) measureComponentScreenRect();
  },
  { flush: "post" },
);
onMounted(() => {
  if (props.isActive) startScreenGeometryTracking();
});

// ---- 拖拽移动 ----
let dragStartX = 0;
let dragStartY = 0;
let dragOrigX = 0;
let dragOrigY = 0;
let removePointerListeners: (() => void) | null = null;
let activeTransformFinish: (() => boolean) | null = null;

function finishActiveTransform(): boolean {
  const finish = activeTransformFinish;
  activeTransformFinish = null;
  return finish?.() ?? false;
}

function componentRect(): ComponentRect {
  return {
    x: props.element.x,
    y: props.element.y,
    sizeX: props.element.sizeX,
    sizeY: props.element.sizeY,
  };
}

function canvasUnitBounds() {
  const pxPerUnit = props.gridSize * 2;
  return {
    width: Math.max(1, Math.floor((Number(store.canvasStyle.width) || 1920) / pxPerUnit)),
    height: Math.max(1, Math.floor((Number(store.canvasStyle.height) || 1080) / pxPerUnit)),
  };
}

function clampDashboardComponentRect(rect: { x?: number; y?: number; sizeX?: number; sizeY?: number }) {
  const bounds = canvasUnitBounds();
  const minSize = 4;
  const sizeX = Math.min(Math.max(minSize, Math.round(rect.sizeX ?? props.element.sizeX)), bounds.width);
  const sizeY = Math.min(Math.max(minSize, Math.round(rect.sizeY ?? props.element.sizeY)), bounds.height);
  const maxX = Math.max(0, bounds.width - sizeX);
  const maxY = Math.max(0, bounds.height - sizeY);
  const x = Math.min(Math.max(0, Math.round(rect.x ?? props.element.x)), maxX);
  const y = Math.min(Math.max(0, Math.round(rect.y ?? props.element.y)), maxY);
  return { x, y, sizeX, sizeY };
}

function listenForPointerTransform(onMove: (event: MouseEvent) => void, onUp: () => void) {
  removePointerListeners?.();
  const release = bindPointerTransformListeners({
    addEventListener: (type, listener) => window.addEventListener(type, listener),
    removeEventListener: (type, listener) => window.removeEventListener(type, listener),
  }, onMove, onUp);
  const cleanup = () => {
    release();
    if (removePointerListeners === cleanup) removePointerListeners = null;
  };
  removePointerListeners = cleanup;
}

function handleMouseDown(e: MouseEvent) {
  if (isEditorInteractiveTarget(e.target)) return;

  selectComponent();

  if (props.element.attr?.isLock) return;

  finishActiveTransform();

  isDragging.value = true;
  dragStartX = e.clientX;
  dragStartY = e.clientY;
  dragOrigX = props.element.x;
  dragOrigY = props.element.y;
  const startRect = componentRect();
  let finalRect = startRect;
  emit("transformStart", { kind: "move", rect: startRect });

  const onMove = (ev: MouseEvent) => {
    const scale = props.scale || 1;
    const dx = ev.clientX - dragStartX;
    const dy = ev.clientY - dragStartY;
    const scaledDx = dx / scale;
    const scaledDy = dy / scale;
    const pxPerUnit = props.gridSize * 2;
    const newX = Math.round((dragOrigX * pxPerUnit + scaledDx) / pxPerUnit);
    const newY = Math.round((dragOrigY * pxPerUnit + scaledDy) / pxPerUnit);
    const nextRect = clampDashboardComponentRect({ x: newX, y: newY });
    finalRect = nextRect;
    emit("updatePosition", { x: nextRect.x, y: nextRect.y });
    emit("updateGuide", { x: nextRect.x * pxPerUnit, y: nextRect.y * pxPerUnit });
  };

  activeTransformFinish = createTransformFinisher({
    clearGuide: () => emit("updateGuide", null),
    cleanup: () => removePointerListeners?.(),
    finish: () => {
      isDragging.value = false;
      emit("transformEnd", { kind: "move", rect: finalRect });
    },
  });

  listenForPointerTransform(onMove, finishActiveTransform);
}

// ---- 缩放 ----
const MINIMUM_COMPONENT_PIXELS = 100;
let resizeStartX = 0;
let resizeStartY = 0;
let resizeStartRect: ComponentRect = { x: 0, y: 0, sizeX: 1, sizeY: 1 };
let finalResizeRect: ComponentRect = resizeStartRect;
const resizeCommitter = createAnimationFrameCommitter<ComponentRect>({
  requestFrame: (callback) => requestAnimationFrame(callback),
  cancelFrame: (id) => cancelAnimationFrame(id),
  commit: (nextRect) => {
    finalResizeRect = nextRect;
    emit("updatePosition", nextRect);
    const pixelsPerUnit = props.gridSize * 2;
    emit("updateGuide", { x: nextRect.x * pixelsPerUnit, y: nextRect.y * pixelsPerUnit });
  },
});

function scheduleResize(rect: ComponentRect) {
  resizePreviewRect.value = rect;
  resizeCommitter.schedule(rect);
}

function startResize(e: MouseEvent, dir: ResizeDirection) {
  e.preventDefault();
  e.stopPropagation();

  finishActiveTransform();

  resizeDirection.value = dir;
  resizeStartX = e.clientX;
  resizeStartY = e.clientY;
  resizeStartRect = componentRect();
  measureComponentScreenRect();
  finalResizeRect = resizeStartRect;
  resizePreviewRect.value = resizeStartRect;
  isResizing.value = true;
  emit("transformStart", { kind: "resize", rect: resizeStartRect });

  const onMove = (ev: MouseEvent) => {
    scheduleResize(resizeComponentRect({
      start: resizeStartRect,
      direction: resizeDirection.value,
      deltaPixels: { x: ev.clientX - resizeStartX, y: ev.clientY - resizeStartY },
      gridSize: props.gridSize,
      canvasPixels: {
        width: Number(store.canvasStyle.width) || 1920,
        height: Number(store.canvasStyle.height) || 1080,
      },
      minimumPixels: MINIMUM_COMPONENT_PIXELS,
      scale: props.scale || 1,
    }));
  };

  activeTransformFinish = createTransformFinisher({
    flush: () => resizeCommitter.flush(),
    clearGuide: () => emit("updateGuide", null),
    cleanup: () => removePointerListeners?.(),
    finish: () => {
      componentScreenRect.value = activeComponentScreenRect.value;
      measuredComponentRect.value = finalResizeRect;
      measuredScreenUnitPixels.value = props.gridSize * 2 * Math.max(0.1, Number(props.scale) || 1);
      isResizing.value = false;
      resizePreviewRect.value = null;
      emit("transformEnd", { kind: "resize", rect: finalResizeRect });
    },
  });

  listenForPointerTransform(onMove, finishActiveTransform);
}

function handleResizeKeydown(event: KeyboardEvent, direction: ResizeDirection) {
  if (props.element.attr?.isLock) return;
  const unitPixels = props.gridSize * 2 * Math.max(0.1, Number(props.scale) || 1);
  const deltaPixels = {
    x: direction.includes('e') || direction.includes('w')
      ? event.key === 'ArrowLeft' ? -unitPixels : event.key === 'ArrowRight' ? unitPixels : 0
      : 0,
    y: direction.includes('n') || direction.includes('s')
      ? event.key === 'ArrowUp' ? -unitPixels : event.key === 'ArrowDown' ? unitPixels : 0
      : 0,
  };
  if (deltaPixels.x === 0 && deltaPixels.y === 0) return;
  event.preventDefault();
  event.stopPropagation();
  const start = componentRect();
  const next = resizeComponentRect({
    start,
    direction,
    deltaPixels,
    gridSize: props.gridSize,
    canvasPixels: {
      width: Number(store.canvasStyle.width) || 1920,
      height: Number(store.canvasStyle.height) || 1080,
    },
    minimumPixels: MINIMUM_COMPONENT_PIXELS,
    scale: props.scale || 1,
  });
  if (next.x === start.x && next.y === start.y && next.sizeX === start.sizeX && next.sizeY === start.sizeY) return;
  emit("transformStart", { kind: "resize", rect: start });
  emit("updatePosition", next);
  emit("updateGuide", null);
  emit("transformEnd", { kind: "resize", rect: next });
}

onBeforeUnmount(() => {
  finishActiveTransform();
  stopScreenGeometryTracking();
  resizeCommitter.dispose();
});
</script>

<style scoped>
.editor-component {
  position: absolute;
  cursor: move;
  transition: box-shadow 0.15s, border-color 0.15s;
  user-select: none;
  overflow: hidden;
}
.editor-component:hover {
  box-shadow: 0 0 0 1px rgba(19, 168, 168, 0.32);
}
.editor-component:focus-visible {
  outline: 2px solid var(--dashboard-focus-ring);
  outline-offset: 2px;
}
.editor-component.is-active {
  box-shadow: none;
}
.editor-component.is-dragging {
  transition: none;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.12);
}
.editor-component.is-resizing {
  transition: none;
}

.comp-content {
  width: 100%;
  height: 100%;
  pointer-events: auto;
  overflow: hidden;
  border-radius: inherit;
}

.comp-selection-border {
  position: fixed;
  z-index: 2998;
  box-sizing: border-box;
  border: 1px solid #13a8a8;
  pointer-events: none;
}

.transform-interaction-overlay {
  position: fixed;
  z-index: 2999;
  pointer-events: none;
}

.resize-size-preview {
  position: fixed;
  z-index: 3000;
  width: 90px;
  height: 26px;
  box-sizing: border-box;
  padding: 3px 7px;
  border: 1px solid rgba(15, 118, 110, 0.34);
  border-radius: 3px;
  background: #ffffff;
  color: #134e4a;
  box-shadow: 0 2px 8px rgba(15, 23, 42, 0.14);
  font-size: 11px;
  line-height: 18px;
  text-align: center;
  white-space: nowrap;
  pointer-events: none;
}

/* Resize handles */
.resize-handle {
  position: absolute;
  box-sizing: border-box;
  background: #fff;
  border: 1px solid #13a8a8;
  border-radius: 1px;
  padding: 0;
  pointer-events: auto;
}
.resize-handle:focus-visible {
  outline: 2px solid var(--dashboard-focus-ring);
  outline-offset: 2px;
}
.resize-handle--nw { cursor: nw-resize; }
.resize-handle--n { cursor: n-resize; }
.resize-handle--ne { cursor: ne-resize; }
.resize-handle--w { cursor: w-resize; }
.resize-handle--e { cursor: e-resize; }
.resize-handle--sw { cursor: sw-resize; }
.resize-handle--s { cursor: s-resize; }
.resize-handle--se { cursor: se-resize; }
</style>
