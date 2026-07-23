<template>
  <div class="common-attr">
    <section v-if="section === 'properties'" class="attr-section">
      <div class="attr-section-title">位置与尺寸</div>
      <div class="attr-grid">
        <div class="attr-item"><label>X</label><a-input-number v-model:value="element.x" :min="0" :max="72" size="small" @change="onPosChange" /></div>
        <div class="attr-item"><label>Y</label><a-input-number v-model:value="element.y" :min="0" :max="36" size="small" @change="onPosChange" /></div>
        <div class="attr-item"><label>宽</label><a-input-number v-model:value="element.sizeX" :min="2" :max="72" size="small" @change="onPosChange" /></div>
        <div class="attr-item"><label>高</label><a-input-number v-model:value="element.sizeY" :min="2" :max="36" size="small" @change="onPosChange" /></div>
      </div>
    </section>

    <section v-if="section === 'appearance'" class="attr-section">
      <div class="attr-section-title">容器外观</div>
      <div class="attr-row"><label>透明度</label><a-slider v-model:value="element.style.opacity" :min="0" :max="1" :step="0.1" @change="onStyleChange" /></div>
      <div class="attr-row"><label>背景色</label><a-input type="color" v-model:value="element.style.backgroundColor" @change="onStyleChange" size="small" /></div>
      <div class="attr-row"><label>边框色</label><a-input type="color" v-model:value="element.style.borderColor" @change="onStyleChange" size="small" /></div>
      <div class="attr-row"><label>边框宽度</label><a-input-number v-model:value="element.style.borderWidth" :min="0" :max="10" @change="onStyleChange" size="small" /></div>
      <div class="attr-row"><label>圆角</label><a-input-number v-model:value="element.style.borderRadius" :min="0" :max="50" @change="onStyleChange" size="small" /></div>
      <div class="attr-row"><label>阴影</label><a-input v-model:value="element.style.boxShadow" @change="onStyleChange" size="small" placeholder="none" /></div>
    </section>
  </div>
</template>

<script setup lang="ts">
import { useDashboardEditorStore } from '@/stores/dashboardEditor';
import type { EditorComponent } from '@/types/dashboard-center';

const props = withDefaults(defineProps<{
  element: EditorComponent;
  section?: 'properties' | 'appearance' | 'interaction' | 'animation';
}>(), { section: 'properties' });
const store = useDashboardEditorStore();

function onPosChange() {
  store.updateComponentPosition(props.element.id, {
    x: props.element.x,
    y: props.element.y,
    sizeX: props.element.sizeX,
    sizeY: props.element.sizeY,
  });
}
function onStyleChange() { store.recordSnapshot(); }
</script>

<style scoped>
.attr-section { padding: 12px 14px; border-bottom: 1px solid #eef1f4; }
.attr-section-title { margin-bottom: 10px; color: #334155; font-size: 12px; font-weight: 600; }
.attr-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px 10px; }
.attr-item { display: flex; flex-direction: column; gap: 4px; }
.attr-item label,
.attr-row label { color: #64748b; font-size: 12px; }
.attr-item :deep(.ant-input-number) { width: 100%; }
.attr-row { display: grid; grid-template-columns: 82px minmax(0, 1fr); gap: 10px; align-items: center; min-height: 34px; }
.attr-row :deep(.ant-input-number),
.attr-row :deep(.ant-input) { width: 100%; }
</style>
