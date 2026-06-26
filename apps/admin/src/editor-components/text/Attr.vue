<template>
  <div class="text-attr">
    <a-form layout="vertical" size="small">
      <a-form-item label="文本内容">
        <a-textarea v-model:value="element.richTextConfig!.content" :rows="6" @change="onChange" placeholder="支持 HTML" />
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
