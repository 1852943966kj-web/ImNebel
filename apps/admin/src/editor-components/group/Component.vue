<template>
  <div class="group-component">
    <div class="group-header">{{ element.label }}</div>
    <div class="group-body"><slot /></div>
  </div>
</template>

<script setup lang="ts">
import type { EditorComponent } from '@/types/dashboard-center';
defineProps<{ element: EditorComponent }>();
</script>

<style scoped>
.group-component { width: 100%; height: 100%; border: 2px dashed #d9d9d9; border-radius: 8px; background: rgba(0,0,0,0.02); display: flex; flex-direction: column; }
.group-header { padding: 8px 14px; font-size: 13px; font-weight: 600; color: #8c8c8c; border-bottom: 1px dashed #f0f0f0; }
.group-body { flex: 1; min-height: 0; }
</style>
