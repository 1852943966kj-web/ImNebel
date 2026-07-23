<template>
  <div class="group-component" :style="groupTokenStyle">
    <div class="group-header">{{ element.label }}</div>
    <div class="group-body"><slot /></div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import type { EditorComponent } from '@/types/dashboard-center';
import type { DashboardThemeRuntime } from '@shared/dashboardThemes';

const props = defineProps<{ element: EditorComponent; themeRuntime: DashboardThemeRuntime }>();
const renderTokens = computed(() => props.themeRuntime.tokens);
const groupTokenStyle = computed(() => ({
  background: renderTokens.value.surface.component,
  color: renderTokens.value.text.secondary,
  borderColor: renderTokens.value.border.subtle,
  '--group-surface-component': renderTokens.value.surface.component,
  '--group-surface-tint': renderTokens.value.surface.tint,
  '--group-text-secondary': renderTokens.value.text.secondary,
  '--group-border-subtle': renderTokens.value.border.subtle,
}));
</script>

<style scoped>
.group-component { width: 100%; height: 100%; border: 2px dashed var(--group-border-subtle); border-radius: 8px; background: var(--group-surface-component); display: flex; flex-direction: column; }
.group-header { padding: 8px 14px; font-size: 13px; font-weight: 600; color: var(--group-text-secondary); border-bottom: 1px dashed var(--group-border-subtle); background: var(--group-surface-tint); }
.group-body { flex: 1; min-height: 0; }
</style>
