<template>
  <div class="page-state-panel" :data-page-phase="state.phase">
    <div v-if="state.phase === 'loading'" class="page-state-panel__feedback" role="status" aria-live="polite">
      <a-spin size="large" :tip="state.message" />
    </div>

    <slot v-else-if="state.phase === 'ready'" />

    <div
      v-else-if="state.phase === 'empty'"
      class="page-state-panel__feedback"
      :data-empty-kind="state.kind"
      role="status"
    >
      <a-empty>
        <template #description>
          <div class="page-state-panel__copy">
            <strong>{{ state.title }}</strong>
            <span>{{ state.description }}</span>
          </div>
        </template>
        <a-button v-if="state.actionLabel" type="primary" @click="$emit('action')">
          {{ state.actionLabel }}
        </a-button>
      </a-empty>
    </div>

    <div v-else-if="state.phase === 'error'" class="page-state-panel__feedback" role="alert">
      <a-result status="error" :title="state.title" :sub-title="state.description">
        <template v-if="state.retryable || secondaryActionLabel" #extra>
          <a-space>
            <a-button v-if="secondaryActionLabel" @click="$emit('secondaryAction')">
              <template #icon><ArrowLeftOutlined aria-hidden="true" /></template>
              {{ secondaryActionLabel }}
            </a-button>
            <a-button v-if="state.retryable" type="primary" @click="$emit('retry')">
              <template #icon><ReloadOutlined aria-hidden="true" /></template>
              重试
            </a-button>
          </a-space>
        </template>
      </a-result>
    </div>

    <div v-else-if="state.phase === 'unauthorized'" class="page-state-panel__feedback" role="alert">
      <a-result status="403" :title="state.title" :sub-title="state.description">
        <template #extra>
          <a-button type="primary" @click="$emit('login')">
            <template #icon><LoginOutlined aria-hidden="true" /></template>
            {{ state.loginLabel }}
          </a-button>
        </template>
      </a-result>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ArrowLeftOutlined, LoginOutlined, ReloadOutlined } from '@ant-design/icons-vue';
import type { PageState } from '../pageState';

withDefaults(defineProps<{
  state: PageState;
  secondaryActionLabel?: string;
}>(), {
  secondaryActionLabel: '',
});
defineEmits<{ action: []; retry: []; login: []; secondaryAction: [] }>();
</script>

<style scoped>
.page-state-panel {
  width: 100%;
  min-width: 0;
}

.page-state-panel__feedback {
  display: flex;
  min-height: 280px;
  align-items: center;
  justify-content: center;
  padding: 32px 20px;
}

.page-state-panel__copy {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.page-state-panel__copy strong {
  color: var(--product-text-primary);
  font-size: 16px;
  font-weight: 600;
}

.page-state-panel__copy span {
  color: var(--product-text-secondary);
}

.page-state-panel__feedback :deep(.ant-result-subtitle) {
  color: var(--product-text-secondary);
}

.page-state-panel__feedback :deep(.ant-spin-text) {
  color: var(--product-text-secondary);
}
</style>
