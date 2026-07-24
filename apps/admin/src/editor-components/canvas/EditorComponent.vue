<template>
  <div
    ref="editorComponentElement"
    class="editor-component"
    :class="{ 'is-active': isActive, 'is-dragging': isDragging, 'is-resizing': isResizing }"
    :data-component-id="element.id || element.componentCode"
    data-runtime-state="ready"
    tabindex="0"
    role="group"
    :aria-label="componentAriaLabel"
    :style="componentStyle"
    @mousedown.stop="handleMouseDown"
    @keydown.enter.space.prevent="selectComponent"
  >
    <!-- 内部组件内容 -->
    <div class="comp-content">
      <component :is="innerComp" :element="element" :render-scale="scale" v-bind="innerComponentThemeProps" />
    </div>

    <!-- 选中态边框 -->
    <div v-if="isActive" class="comp-selection-border" />

    <!-- 8 方向 resize handles -->
    <template v-if="isActive && !element.attr?.isLock">
      <div class="resize-handle top-left" aria-hidden="true" @mousedown.stop="startResize($event, 'nw')" />
      <div class="resize-handle top-center" aria-hidden="true" @mousedown.stop="startResize($event, 'n')" />
      <div class="resize-handle top-right" aria-hidden="true" @mousedown.stop="startResize($event, 'ne')" />
      <div class="resize-handle middle-left" aria-hidden="true" @mousedown.stop="startResize($event, 'w')" />
      <div class="resize-handle middle-right" aria-hidden="true" @mousedown.stop="startResize($event, 'e')" />
      <div class="resize-handle bottom-left" aria-hidden="true" @mousedown.stop="startResize($event, 'sw')" />
      <div class="resize-handle bottom-center" aria-hidden="true" @mousedown.stop="startResize($event, 's')" />
      <div class="resize-handle bottom-right" aria-hidden="true" @mousedown.stop="startResize($event, 'se')" />
    </template>
  </div>
  <Teleport to="body">
    <output
      v-if="isResizing"
      ref="resizePreviewElement"
      class="resize-size-preview"
      :data-placement="resizePreviewOverlay.placement"
      :style="resizePreviewOverlay.style"
      aria-live="polite"
      aria-atomic="true"
    >{{ resizePreviewLabel }}</output>
  </Teleport>
</template>

<script setup lang="ts">
import { ref, computed, markRaw, onBeforeUnmount, shallowRef, watch } from "vue";
import type { Component, VNode } from "vue";
import type { EditorComponent as EditorComponentType } from "@/types/dashboard-center";
import { useDashboardEditorStore } from "@/stores/dashboardEditor";
import {
  deriveDashboardComponentThemeRuntime,
  resolveDashboardComponentSurface,
  type DashboardThemeRuntime,
} from "@shared/dashboardThemes";
import { resolveDashboardChartType } from "@shared/dashboardComponentSemantics";
import {
  bindPointerTransformListeners,
  createAnimationFrameCommitter,
  resizeComponentRect,
  type ComponentRect,
  type ResizeDirection,
} from "./componentResize";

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
const innerComponentThemeProps = computed(() =>
  ['chart', 'metricCard', 'filter', 'text', 'group'].includes(props.element.innerType)
    ? { themeRuntime: componentThemeRuntime.value }
    : {},
);
const componentAriaLabel = computed(() =>
  `选择看板组件：${props.element.label || props.element.name || props.element.componentCode || '未命名组件'}`,
);

function selectComponent() {
  emit("select", props.element);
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
const resizePreviewElement = ref<HTMLElement | null>(null);
const resizePreviewRect = ref<ComponentRect | null>(null);
const resizePointer = ref({ x: 0, y: 0 });
const resizeDirection = ref<ResizeDirection>("se");
const resizePreviewLabel = computed(() => {
  const rect = resizePreviewRect.value || componentRect();
  const pixelsPerUnit = props.gridSize * 2;
  return `${rect.sizeX * pixelsPerUnit} x ${rect.sizeY * pixelsPerUnit}`;
});
const resizePreviewOverlay = computed(() => {
  resizePreviewRect.value;
  const host = editorComponentElement.value?.getBoundingClientRect();
  const preview = resizePreviewElement.value?.getBoundingClientRect();
  const pointer = resizePointer.value;
  const width = Math.max(90, preview?.width || 0);
  const height = Math.max(26, preview?.height || 0);
  const viewportWidth = typeof window === "undefined" ? 1920 : window.innerWidth;
  const viewportHeight = typeof window === "undefined" ? 1080 : window.innerHeight;
  const margin = 8;
  const gap = 8;
  if (!host) {
    return {
      placement: "right",
      style: { left: `${pointer.x + gap}px`, top: `${pointer.y - height / 2}px` },
    };
  }

  const spaces = {
    top: host.top - margin,
    bottom: viewportHeight - host.bottom - margin,
    left: host.left - margin,
    right: viewportWidth - host.right - margin,
  };
  const required = { top: height + gap, bottom: height + gap, left: width + gap, right: width + gap };
  const preferred = resizeDirection.value.includes("n")
    ? "top"
    : resizeDirection.value.includes("s")
      ? "bottom"
      : resizeDirection.value.includes("w")
        ? "left"
        : "right";
  const sides = ([preferred, "top", "bottom", "right", "left"] as const)
    .filter((side, index, values) => values.indexOf(side) === index);
  const placement = sides.find((side) => spaces[side] >= required[side])
    || sides.reduce((best, side) => spaces[side] > spaces[best] ? side : best, preferred);

  let left = host.left + (host.width - width) / 2;
  let top = host.top + (host.height - height) / 2;
  if (placement === "top") top = host.top - gap - height;
  if (placement === "bottom") top = host.bottom + gap;
  if (placement === "left") left = host.left - gap - width;
  if (placement === "right") left = host.right + gap;
  left = Math.min(Math.max(margin, left), Math.max(margin, viewportWidth - width - margin));
  top = Math.min(Math.max(margin, top), Math.max(margin, viewportHeight - height - margin));
  return {
    placement,
    style: { left: `${left}px`, top: `${top}px` },
  };
});

const componentStyle = computed(() => {
  const el = props.element;
  const gs = props.gridSize;
  const pxPerUnit = gs * 2;
  const theme = componentThemeRuntime.value;
  const tokens = theme.tokens;
  const interactionScale = Math.max(0.1, Number(props.scale) || 1);
  const surface = resolveDashboardComponentSurface({
    componentKind: el.innerType,
    chartType: resolveDashboardChartType({ innerType: el.innerType, viewConfig: el.viewConfig }),
    themeRuntime: theme,
    dashboardVisualOverrides: componentVisualOverrides.value,
    borderStyle: el.style.borderStyle || "solid",
  });
  return {
    left: `${el.x * pxPerUnit}px`,
    top: `${el.y * pxPerUnit}px`,
    width: `${el.sizeX * pxPerUnit}px`,
    height: `${el.sizeY * pxPerUnit}px`,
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
    "--editor-resize-handle-size": `${7 / interactionScale}px`,
    "--editor-resize-handle-border": `${1 / interactionScale}px`,
    "--editor-resize-handle-offset": `${1 / interactionScale}px`,
  };
});

// ---- 拖拽移动 ----
let dragStartX = 0;
let dragStartY = 0;
let dragOrigX = 0;
let dragOrigY = 0;
let removePointerListeners: (() => void) | null = null;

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
  selectComponent();

  if (props.element.attr?.isLock) return;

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

  const onUp = () => {
    isDragging.value = false;
    emit("updateGuide", null);
    removePointerListeners?.();
    emit("transformEnd", { kind: "move", rect: finalRect });
  };

  listenForPointerTransform(onMove, onUp);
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

  resizeDirection.value = dir;
  resizeStartX = e.clientX;
  resizeStartY = e.clientY;
  resizePointer.value = { x: e.clientX, y: e.clientY };
  resizeStartRect = componentRect();
  finalResizeRect = resizeStartRect;
  resizePreviewRect.value = resizeStartRect;
  isResizing.value = true;
  emit("transformStart", { kind: "resize", rect: resizeStartRect });

  const onMove = (ev: MouseEvent) => {
    resizePointer.value = { x: ev.clientX, y: ev.clientY };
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

  const onUp = () => {
    resizeCommitter.flush();
    isResizing.value = false;
    resizePreviewRect.value = null;
    emit("updateGuide", null);
    removePointerListeners?.();
    emit("transformEnd", { kind: "resize", rect: finalResizeRect });
  };

  listenForPointerTransform(onMove, onUp);
}

onBeforeUnmount(() => {
  removePointerListeners?.();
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
  position: absolute;
  inset: 0;
  border: 1px solid #13a8a8;
  pointer-events: none;
}

.resize-size-preview {
  position: fixed;
  z-index: 3000;
  min-width: 74px;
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
  width: var(--editor-resize-handle-size, 7px);
  height: var(--editor-resize-handle-size, 7px);
  background: #fff;
  border: var(--editor-resize-handle-border, 1px) solid #13a8a8;
  border-radius: 1px;
  z-index: 10;
}
.top-left     { top: var(--editor-resize-handle-offset, 1px); left: var(--editor-resize-handle-offset, 1px); cursor: nw-resize; }
.top-center   { top: var(--editor-resize-handle-offset, 1px); left: 50%; transform: translateX(-50%); cursor: n-resize; }
.top-right    { top: var(--editor-resize-handle-offset, 1px); right: var(--editor-resize-handle-offset, 1px); cursor: ne-resize; }
.middle-left  { top: 50%; left: var(--editor-resize-handle-offset, 1px); transform: translateY(-50%); cursor: w-resize; }
.middle-right { top: 50%; right: var(--editor-resize-handle-offset, 1px); transform: translateY(-50%); cursor: e-resize; }
.bottom-left  { bottom: var(--editor-resize-handle-offset, 1px); left: var(--editor-resize-handle-offset, 1px); cursor: sw-resize; }
.bottom-center{ bottom: var(--editor-resize-handle-offset, 1px); left: 50%; transform: translateX(-50%); cursor: s-resize; }
.bottom-right { bottom: var(--editor-resize-handle-offset, 1px); right: var(--editor-resize-handle-offset, 1px); cursor: se-resize; }
</style>
