<template>
  <div class="common-attr">
    <a-collapse v-model:activeKey="activeKeys" :bordered="false">
      <!-- 位置 -->
      <a-collapse-panel key="position" header="位置">
        <div class="attr-grid">
          <div class="attr-item"><label>X</label><a-input-number v-model:value="element.x" :min="0" :max="72" size="small" @change="onPosChange" /></div>
          <div class="attr-item"><label>Y</label><a-input-number v-model:value="element.y" :min="0" :max="36" size="small" @change="onPosChange" /></div>
          <div class="attr-item"><label>宽</label><a-input-number v-model:value="element.sizeX" :min="2" :max="72" size="small" @change="onPosChange" /></div>
          <div class="attr-item"><label>高</label><a-input-number v-model:value="element.sizeY" :min="2" :max="36" size="small" @change="onPosChange" /></div>
        </div>
      </a-collapse-panel>

      <!-- 样式 -->
      <a-collapse-panel key="style" header="容器样式">
        <a-form layout="vertical" size="small">
          <a-form-item label="透明度">
            <a-slider v-model:value="element.style.opacity" :min="0" :max="1" :step="0.1" @change="onStyleChange" />
          </a-form-item>
          <a-form-item label="背景色">
            <a-input type="color" v-model:value="element.style.backgroundColor" @change="onStyleChange" size="small" />
          </a-form-item>
          <a-form-item label="边框色">
            <a-input type="color" v-model:value="element.style.borderColor" @change="onStyleChange" size="small" />
          </a-form-item>
          <a-form-item label="边框宽度">
            <a-input-number v-model:value="element.style.borderWidth" :min="0" :max="10" @change="onStyleChange" size="small" />
          </a-form-item>
          <a-form-item label="圆角">
            <a-input-number v-model:value="element.style.borderRadius" :min="0" :max="50" @change="onStyleChange" size="small" />
          </a-form-item>
          <a-form-item label="阴影">
            <a-input v-model:value="element.style.boxShadow" @change="onStyleChange" size="small" placeholder="0 1px 4px rgba(0,0,0,0.04)" />
          </a-form-item>
        </a-form>
      </a-collapse-panel>
    </a-collapse>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue';
import { useDashboardEditorStore } from '@/stores/dashboardEditor';
import type { EditorComponent } from '@/types/dashboard-center';

const props = defineProps<{ element: EditorComponent }>();
const store = useDashboardEditorStore();
const activeKeys = ref(['position', 'style']);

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
.attr-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
.attr-item { display: flex; flex-direction: column; gap: 4px; }
.attr-item label { font-size: 12px; color: #8c8c8c; }
.common-attr :deep(.ant-collapse-header) { font-weight: 600; padding: 8px 12px !important; }
</style>
