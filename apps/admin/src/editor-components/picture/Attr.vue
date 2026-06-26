<template>
  <div class="picture-attr">
    <a-form layout="vertical" size="small">
      <a-form-item label="图片地址"><a-input v-model:value="element.pictureConfig!.src" placeholder="https://..." @change="onChange" /></a-form-item>
      <a-form-item label="填充模式">
        <a-select v-model:value="element.pictureConfig!.fit" @change="onChange">
          <a-select-option value="cover">覆盖</a-select-option>
          <a-select-option value="contain">包含</a-select-option>
          <a-select-option value="fill">拉伸</a-select-option>
          <a-select-option value="none">原始</a-select-option>
        </a-select>
      </a-form-item>
    </a-form>
  </div>
</template>

<script setup lang="ts">
import { useDashboardEditorStore } from '@/stores/dashboardEditor';
import type { EditorComponent } from '@/types/dashboard-center';
const props = defineProps<{ element: EditorComponent }>();
const store = useDashboardEditorStore();
function onChange() { store.recordSnapshot(); }
</script>
