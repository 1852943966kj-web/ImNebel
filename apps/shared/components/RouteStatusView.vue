<script setup lang="ts">
defineProps<{
  status: '403' | '404';
  title: string;
  description: string;
  actionLabel: string;
  actionTo: string;
}>();
</script>

<template>
  <main class="route-status" :aria-label="`${status} ${title}`">
    <a-result :status="status" :title="title" :sub-title="description">
      <template #extra>
        <router-link v-slot="{ navigate }" :to="actionTo" custom>
          <a-button type="primary" @click="navigate">{{ actionLabel }}</a-button>
        </router-link>
      </template>
    </a-result>
  </main>
</template>

<style scoped>
.route-status {
  display: grid;
  min-height: min(620px, calc(100vh - 112px));
  place-items: center;
  padding: 32px 16px;
}
</style>
