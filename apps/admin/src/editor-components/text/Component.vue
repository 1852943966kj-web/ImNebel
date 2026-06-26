<template>
  <div class="text-component" v-html="element.richTextConfig?.content || '文本'"></div>
</template>

<script setup lang="ts">
import type { EditorComponent } from '@/types/dashboard-center';
defineProps<{ element: EditorComponent }>();
</script>

<style scoped>
.text-component {
  width: 100%;
  height: 100%;
  padding: 14px;
  overflow: auto;
  font-size: 14px;
  line-height: 1.6;
  color: #262626;
}
</style>
