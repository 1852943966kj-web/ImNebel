<template>
  <div
    class="dashboard-component-state"
    :data-phase="renderState.phase"
    :data-freshness="renderState.freshness"
    :data-runtime-state="runtimeState"
    :style="stateStyle"
  >
    <slot v-if="renderState.content === 'data'" />
    <div v-if="renderState.freshness === 'refreshing'" class="component-refresh-line" aria-label="正在刷新" />
    <div v-if="runtimeState === 'loading'" class="component-state-panel" role="status" aria-live="polite">
      <slot name="loading"><span>正在加载数据</span></slot>
    </div>
    <div v-else-if="runtimeState === 'empty'" class="component-state-panel" role="status">
      <span>暂无数据</span>
    </div>
    <div v-else-if="runtimeState === 'invalid-config'" class="component-state-panel component-state-panel--error" role="alert">
      <span>{{ renderState.issue?.message || '图表定义已失效' }}</span>
      <button type="button" @click="$emit('repair')">返回分析表修复</button>
    </div>
    <div v-else-if="runtimeState === 'query-error'" class="component-state-panel component-state-panel--error" role="alert">
      <span>{{ renderState.issue?.message || '图表数据加载失败' }}</span>
      <button v-if="renderState.issue?.retryable" type="button" @click="$emit('retry')">重试</button>
    </div>
    <div v-else-if="runtimeState === 'stale-data'" class="component-state-panel component-state-panel--stale" role="status">
      <span class="component-state-panel__note">数据源暂不可用，显示上次成功结果</span>
    </div>
    <div v-else-if="runtimeState === 'unconfigured'" class="component-state-panel">
      <span>选择指标/配置数据源</span>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import type { DashboardRenderTokens } from '@sanqingqi/schemas';
import type { ComponentRenderState } from '../dashboardVisualState';

const props = defineProps<{ renderState: ComponentRenderState; tokens: DashboardRenderTokens; kind?: string }>();
defineEmits<{ retry: []; repair: [] }>();

const runtimeState = computed(() => {
  const state = props.renderState;
  if (state.issue?.kind === 'invalidDefinition') return 'invalid-config';
  if (state.issue?.kind === 'query') return 'query-error';
  if (state.phase === 'loading') return 'loading';
  if (state.content === 'empty') return 'empty';
  if (state.freshness === 'stale' && state.content === 'data') return 'stale-data';
  if (state.content === 'data') return 'ready';
  return 'unconfigured';
});

const stateStyle = computed(() => ({
  '--component-state-surface': props.kind === 'chart' ? props.tokens.surface.plot : props.tokens.surface.component,
  '--component-state-muted': props.tokens.text.secondary,
  '--component-state-refresh-line': props.tokens.state.accent,
  '--component-state-stale-bg': props.tokens.state.staleSurface,
  '--component-state-error-bg': props.tokens.state.invalidSurface,
  '--component-state-error-text': props.tokens.state.negative,
}));
</script>

<style scoped>
.dashboard-component-state { position: relative; width: 100%; height: 100%; min-height: 0; display: flex; flex-direction: column; color: inherit; overflow: hidden; background: var(--component-state-surface); }
.dashboard-component-state > :slotted(*) { flex: 1 1 auto; min-height: 0; min-width: 0; }
.component-refresh-line { position: absolute; inset: 0 0 auto; height: 2px; background: var(--component-state-refresh-line); }
.component-state-panel {
  position: absolute;
  inset: 0;
  z-index: 3;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 12px;
  color: var(--component-state-muted);
  background: var(--component-state-surface);
  text-align: center;
}
.component-state-panel--error { color: var(--component-state-error-text); background: var(--component-state-error-bg); }
.component-state-panel--stale { align-items: flex-end; justify-content: flex-end; background: transparent; pointer-events: none; }
.component-state-panel__note { padding: 4px 8px; color: var(--component-state-muted); background: var(--component-state-stale-bg); border-radius: 4px; }
.component-state-panel button { border: 0; color: inherit; background: transparent; cursor: pointer; text-decoration: underline; }
</style>
