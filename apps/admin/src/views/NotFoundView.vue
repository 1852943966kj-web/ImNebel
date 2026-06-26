<template>
  <div style="text-align: center; padding: 100px 0;">
    <a-result status="404" title="404" sub-title="抱歉，您访问的页面不存在">
      <template #extra>
        <a-button type="primary" @click="$router.push('/workspace')">返回工作台</a-button>
      </template>
    </a-result>
  </div>
</template>

<script setup lang="ts">
</script>
