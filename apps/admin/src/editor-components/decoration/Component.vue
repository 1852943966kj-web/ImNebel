<template>
  <div class="decoration-component" :style="{ borderColor: element.style.borderColor, borderStyle: element.style.borderStyle }">
    <div class="decoration-label">{{ element.label }}</div>
  </div>
</template>

<script setup lang="ts">
import type { EditorComponent } from '@/types/dashboard-center';
defineProps<{ element: EditorComponent }>();
</script>

<style scoped>
.decoration-component { width: 100%; height: 100%; border: 1px dashed #d9d9d9; border-radius: 8px; display: flex; align-items: center; justify-content: center; }
.decoration-label { color: #bfbfbf; font-size: 13px; }
</style>
