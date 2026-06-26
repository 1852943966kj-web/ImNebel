<template>
  <div
    class="editor-component"
    :class="{ 'is-active': isActive, 'is-dragging': isDragging }"
    :style="componentStyle"
    @mousedown.stop="handleMouseDown"
  >
    <!-- 内部组件内容 -->
    <div class="comp-content">
      <component :is="innerComp" :element="element" />
    </div>

    <!-- 选中态边框 -->
    <div v-if="isActive" class="comp-selection-border" />

    <!-- 8 方向 resize handles -->
    <template v-if="isActive && !element.attr?.isLock">
      <div class="resize-handle top-left" @mousedown.stop="startResize($event, 'nw')" />
      <div class="resize-handle top-center" @mousedown.stop="startResize($event, 'n')" />
      <div class="resize-handle top-right" @mousedown.stop="startResize($event, 'ne')" />
      <div class="resize-handle middle-left" @mousedown.stop="startResize($event, 'w')" />
      <div class="resize-handle middle-right" @mousedown.stop="startResize($event, 'e')" />
      <div class="resize-handle bottom-left" @mousedown.stop="startResize($event, 'sw')" />
      <div class="resize-handle bottom-center" @mousedown.stop="startResize($event, 's')" />
      <div class="resize-handle bottom-right" @mousedown.stop="startResize($event, 'se')" />
    </template>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, markRaw, shallowRef, watch } from "vue";
import type { Component, VNode } from "vue";
import type { EditorComponent as EditorComponentType } from "@/types/dashboard-center";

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
}>();

const emit = defineEmits<{
  select: [el: EditorComponentType];
  updatePosition: [pos: { x?: number; y?: number; sizeX?: number; sizeY?: number }];
}>();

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
  return {
    left: `${el.x * pxPerUnit}px`,
    top: `${el.y * pxPerUnit}px`,
    width: `${el.sizeX * pxPerUnit}px`,
    height: `${el.sizeY * pxPerUnit}px`,
    opacity: el.style.opacity,
    borderRadius: `${el.style.borderRadius}px`,
    border: `${el.style.borderWidth}px ${el.style.borderStyle} ${el.style.borderColor}`,
    backgroundColor: el.style.backgroundColor,
    boxShadow: el.style.boxShadow,
    zIndex: isDragging.value ? 1000 : 1,
  };
});

// ---- 拖拽移动 ----
let dragStartX = 0;
let dragStartY = 0;
let dragOrigX = 0;
let dragOrigY = 0;

function handleMouseDown(e: MouseEvent) {
  emit("select", props.element);

  if (props.element.attr?.isLock) return;

  isDragging.value = true;
  dragStartX = e.clientX;
  dragStartY = e.clientY;
  dragOrigX = props.element.x;
  dragOrigY = props.element.y;

  const onMove = (ev: MouseEvent) => {
    const dx = ev.clientX - dragStartX;
    const dy = ev.clientY - dragStartY;
    const pxPerUnit = props.gridSize * 2;
    const newX = Math.max(0, Math.round((dragOrigX * pxPerUnit + dx) / pxPerUnit));
    const newY = Math.max(0, Math.round((dragOrigY * pxPerUnit + dy) / pxPerUnit));
    emit("updatePosition", { x: newX, y: newY });
  };

  const onUp = () => {
    isDragging.value = false;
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
    const dx = ev.clientX - resizeStartX;
    const dy = ev.clientY - resizeStartY;
    const pxPerUnit = props.gridSize * 2;

    let newX = resizeOrigX;
    let newY = resizeOrigY;
    let newW = resizeOrigW;
    let newH = resizeOrigH;

    if (resizeDir.includes("e")) {
      newW = Math.max(4, Math.round((resizeOrigW * pxPerUnit + dx) / pxPerUnit));
    }
    if (resizeDir.includes("w")) {
      newW = Math.max(4, Math.round((resizeOrigW * pxPerUnit - dx) / pxPerUnit));
      newX = Math.max(0, Math.round((resizeOrigX * pxPerUnit + dx) / pxPerUnit));
    }
    if (resizeDir.includes("s")) {
      newH = Math.max(4, Math.round((resizeOrigH * pxPerUnit + dy) / pxPerUnit));
    }
    if (resizeDir.includes("n")) {
      newH = Math.max(4, Math.round((resizeOrigH * pxPerUnit - dy) / pxPerUnit));
      newY = Math.max(0, Math.round((resizeOrigY * pxPerUnit + dy) / pxPerUnit));
    }

    emit("updatePosition", { x: newX, y: newY, sizeX: newW, sizeY: newH });
  };

  const onUp = () => {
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
  transition: box-shadow 0.15s;
  user-select: none;
  overflow: hidden;
}
.editor-component:hover {
  box-shadow: 0 0 0 1px #91caff;
}
.editor-component.is-active {
  box-shadow: 0 0 0 2px #1677ff;
}
.editor-component.is-dragging {
  transition: none;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.12);
}

.comp-content {
  width: 100%;
  height: 100%;
  pointer-events: auto;
}

.comp-selection-border {
  position: absolute;
  inset: 0;
  border: 2px solid #1677ff;
  pointer-events: none;
}

/* Resize handles */
.resize-handle {
  position: absolute;
  width: 10px;
  height: 10px;
  background: #fff;
  border: 2px solid #1677ff;
  border-radius: 2px;
  z-index: 10;
}
.top-left     { top: -5px;  left: -5px;   cursor: nw-resize; }
.top-center   { top: -5px;  left: 50%;    transform: translateX(-50%); cursor: n-resize; }
.top-right    { top: -5px;  right: -5px;  cursor: ne-resize; }
.middle-left  { top: 50%;   left: -5px;   transform: translateY(-50%); cursor: w-resize; }
.middle-right { top: 50%;   right: -5px;  transform: translateY(-50%); cursor: e-resize; }
.bottom-left  { bottom: -5px; left: -5px;  cursor: sw-resize; }
.bottom-center{ bottom: -5px; left: 50%;   transform: translateX(-50%); cursor: s-resize; }
.bottom-right { bottom: -5px; right: -5px; cursor: se-resize; }
</style>
