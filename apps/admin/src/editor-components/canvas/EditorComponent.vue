<template>
  <div
    class="editor-component"
    :class="{ 'is-active': isActive, 'is-dragging': isDragging }"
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
</template>

<script setup lang="ts">
import { ref, computed, markRaw, shallowRef, watch } from "vue";
import type { Component, VNode } from "vue";
import type { EditorComponent as EditorComponentType } from "@/types/dashboard-center";
import { useDashboardEditorStore } from "@/stores/dashboardEditor";
import {
  deriveDashboardComponentThemeRuntime,
  resolveDashboardComponentSurface,
  type DashboardThemeRuntime,
} from "@shared/dashboardThemes";
import { resolveDashboardChartType } from "@shared/dashboardComponentSemantics";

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

const componentStyle = computed(() => {
  const el = props.element;
  const gs = props.gridSize;
  const pxPerUnit = gs * 2;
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
    zIndex: isDragging.value ? 1000 : 1,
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

// ---- 拖拽移动 ----
let dragStartX = 0;
let dragStartY = 0;
let dragOrigX = 0;
let dragOrigY = 0;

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

function handleMouseDown(e: MouseEvent) {
  selectComponent();

  if (props.element.attr?.isLock) return;

  isDragging.value = true;
  dragStartX = e.clientX;
  dragStartY = e.clientY;
  dragOrigX = props.element.x;
  dragOrigY = props.element.y;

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
    emit("updatePosition", { x: nextRect.x, y: nextRect.y });
    emit("updateGuide", { x: nextRect.x * pxPerUnit, y: nextRect.y * pxPerUnit });
  };

  const onUp = () => {
    isDragging.value = false;
    emit("updateGuide", null);
    window.removeEventListener("mousemove", onMove);
    window.removeEventListener("mouseup", onUp);
  };

  window.addEventListener("mousemove", onMove);
  window.addEventListener("mouseup", onUp);
}

// ---- 缩放 ----
let resizeDir = "";
let resizeStartX = 0;
let resizeStartY = 0;
let resizeOrigX = 0;
let resizeOrigY = 0;
let resizeOrigW = 0;
let resizeOrigH = 0;

function startResize(e: MouseEvent, dir: string) {
  e.preventDefault();
  e.stopPropagation();

  resizeDir = dir;
  resizeStartX = e.clientX;
  resizeStartY = e.clientY;
  resizeOrigX = props.element.x;
  resizeOrigY = props.element.y;
  resizeOrigW = props.element.sizeX;
  resizeOrigH = props.element.sizeY;

  const onMove = (ev: MouseEvent) => {
    const scale = props.scale || 1;
    const dx = ev.clientX - resizeStartX;
    const dy = ev.clientY - resizeStartY;
    const scaledDx = dx / scale;
    const scaledDy = dy / scale;
    const pxPerUnit = props.gridSize * 2;

    let newX = resizeOrigX;
    let newY = resizeOrigY;
    let newW = resizeOrigW;
    let newH = resizeOrigH;

    if (resizeDir.includes("e")) {
      newW = Math.max(4, Math.round((resizeOrigW * pxPerUnit + scaledDx) / pxPerUnit));
    }
    if (resizeDir.includes("w")) {
      newW = Math.max(4, Math.round((resizeOrigW * pxPerUnit - scaledDx) / pxPerUnit));
      newX = Math.max(0, Math.round((resizeOrigX * pxPerUnit + scaledDx) / pxPerUnit));
    }
    if (resizeDir.includes("s")) {
      newH = Math.max(4, Math.round((resizeOrigH * pxPerUnit + scaledDy) / pxPerUnit));
    }
    if (resizeDir.includes("n")) {
      newH = Math.max(4, Math.round((resizeOrigH * pxPerUnit - scaledDy) / pxPerUnit));
      newY = Math.max(0, Math.round((resizeOrigY * pxPerUnit + scaledDy) / pxPerUnit));
    }

    const nextRect = clampDashboardComponentRect({ x: newX, y: newY, sizeX: newW, sizeY: newH });
    emit("updatePosition", nextRect);
    emit("updateGuide", { x: nextRect.x * pxPerUnit, y: nextRect.y * pxPerUnit });
  };

  const onUp = () => {
    emit("updateGuide", null);
    window.removeEventListener("mousemove", onMove);
    window.removeEventListener("mouseup", onUp);
  };

  window.addEventListener("mousemove", onMove);
  window.addEventListener("mouseup", onUp);
}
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

/* Resize handles */
.resize-handle {
  position: absolute;
  width: 7px;
  height: 7px;
  background: #fff;
  border: 1px solid #13a8a8;
  border-radius: 1px;
  z-index: 10;
}
.top-left     { top: 1px;  left: 1px;   cursor: nw-resize; }
.top-center   { top: 1px;  left: 50%;    transform: translateX(-50%); cursor: n-resize; }
.top-right    { top: 1px;  right: 1px;  cursor: ne-resize; }
.middle-left  { top: 50%;   left: 1px;   transform: translateY(-50%); cursor: w-resize; }
.middle-right { top: 50%;   right: 1px;  transform: translateY(-50%); cursor: e-resize; }
.bottom-left  { bottom: 1px; left: 1px;  cursor: sw-resize; }
.bottom-center{ bottom: 1px; left: 50%;   transform: translateX(-50%); cursor: s-resize; }
.bottom-right { bottom: 1px; right: 1px; cursor: se-resize; }
</style>
