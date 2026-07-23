<template>
  <div class="external-session-state" :data-external-session-status="status">
    <div v-if="status === 'verifying'" class="external-session-state__feedback" role="status" aria-live="polite">
      <a-spin size="large" tip="正在验证新的登录状态..." />
    </div>
    <div v-else class="external-session-state__feedback" role="alert">
      <a-result
        status="error"
        title="暂时无法验证当前账号，请重试"
        sub-title="当前登录凭据已保留，重新验证成功后将继续进入页面。"
      >
        <template #extra>
          <a-button type="primary" @click="$emit('retry')">
            <template #icon><ReloadOutlined aria-hidden="true" /></template>
            重试
          </a-button>
        </template>
      </a-result>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ReloadOutlined } from '@ant-design/icons-vue';
import type { ExternalSessionStatus } from '../authStorageSync';

defineProps<{ status: Exclude<ExternalSessionStatus, 'ready'> }>();
defineEmits<{ retry: [] }>();
</script>

<style scoped>
.external-session-state {
  display: flex;
  width: 100%;
  min-height: 100dvh;
  align-items: center;
  justify-content: center;
  background: #f5f5f5;
}

.external-session-state__feedback {
  display: flex;
  width: 100%;
  min-height: 280px;
  align-items: center;
  justify-content: center;
  padding: 32px 20px;
}
</style>
