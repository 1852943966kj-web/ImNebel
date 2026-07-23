<template>
  <div class="session-expired-state">
    <div class="session-expired-state__feedback" role="alert">
      <a-result
        status="403"
        title="登录状态已失效"
        sub-title="请重新登录后继续访问当前页面。"
      >
        <template #extra>
          <a-button type="primary" @click="$emit('login')">
            <template #icon><LoginOutlined aria-hidden="true" /></template>
            重新登录
          </a-button>
        </template>
      </a-result>
    </div>
  </div>
</template>

<script setup lang="ts">
import { LoginOutlined } from '@ant-design/icons-vue';

defineEmits<{ login: [] }>();
</script>

<style scoped>
.session-expired-state {
  display: flex;
  width: 100%;
  min-height: 100dvh;
  align-items: center;
  justify-content: center;
  background: #f5f5f5;
}

.session-expired-state__feedback {
  display: flex;
  width: 100%;
  min-height: 280px;
  align-items: center;
  justify-content: center;
  padding: 32px 20px;
}
</style>
