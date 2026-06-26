<template>
  <div class="decoration-attr">
    <a-form layout="vertical" size="small">
      <a-form-item label="标签"><a-input v-model:value="element.label" @change="onChange" /></a-form-item>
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
