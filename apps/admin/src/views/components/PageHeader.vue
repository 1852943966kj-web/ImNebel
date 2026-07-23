<template>
  <ProductPageHeader class="page-header__content" :title="title" :description="description">
    <template v-if="$slots.actions" #actions>
      <div class="page-header__actions">
        <slot name="actions" />
      </div>
    </template>
  </ProductPageHeader>
</template>

<script setup lang="ts">
import ProductPageHeader from '@shared/components/ProductPageHeader.vue';

defineProps<{
  title: string;
  description?: string;
}>();
</script>
