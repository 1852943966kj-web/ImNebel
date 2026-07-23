<template>
  <div class="text-component" :style="textTokenStyle" v-html="element.richTextConfig?.content || '文本'"></div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import type { EditorComponent } from '@/types/dashboard-center';
import type { DashboardThemeRuntime } from '@shared/dashboardThemes';

const props = defineProps<{ element: EditorComponent; themeRuntime: DashboardThemeRuntime }>();
const renderTokens = computed(() => props.themeRuntime.tokens);
const textTokenStyle = computed(() => ({
  background: renderTokens.value.surface.component,
  color: renderTokens.value.text.primary,
  '--text-surface-component': renderTokens.value.surface.component,
  '--text-primary': renderTokens.value.text.primary,
  '--text-secondary': renderTokens.value.text.secondary,
  '--text-focus-ring': renderTokens.value.focus.ring,
}));
</script>

<style scoped>
.text-component {
  width: 100%;
  height: 100%;
  padding: 14px;
  overflow: auto;
  font-size: 14px;
  line-height: 1.6;
  color: var(--text-primary);
  background: var(--text-surface-component);
}
.text-component:focus-within {
  outline: 2px solid var(--text-focus-ring);
  outline-offset: 2px;
}
</style>
