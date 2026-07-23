<template>
  <div
    :class="['product-brand', { 'product-brand--compact': compact, 'product-brand--center': align === 'center' }]"
    aria-label="三青漆 BI"
  >
    <img class="product-brand__mark" src="/product-frame/brand-mark.png" alt="" />
    <component :is="as" class="product-brand__copy">
      <span class="product-brand__name">{{ compact ? 'BI' : '三青漆 BI' }}</span>
      <span v-if="subtitle && !compact" class="product-brand__subtitle">{{ subtitle }}</span>
    </component>
  </div>
</template>

<script setup lang="ts">
withDefaults(defineProps<{
  as?: string;
  subtitle?: string;
  compact?: boolean;
  align?: 'start' | 'center';
}>(), {
  as: 'span',
  subtitle: '',
  compact: false,
  align: 'start',
});
</script>

<style scoped>
.product-brand {
  min-width: 0;
  display: inline-flex;
  align-items: center;
  gap: 12px;
  margin: 0;
}

.product-brand--center {
  justify-content: center;
  text-align: center;
}

.product-brand__mark {
  width: 38px;
  height: 38px;
  flex: 0 0 auto;
  padding: 3px;
  border-radius: 13px;
  background: var(--product-glass-accent);
  box-shadow: var(--product-glass-shadow-control);
}

.product-brand__copy {
  margin: 0;
  min-width: 0;
  display: inline-flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 3px;
}

.product-brand__name {
  margin: 0;
  color: var(--product-text-primary);
  font-size: 19px;
  line-height: 1.2;
  font-weight: 860;
  white-space: nowrap;
}

.product-brand__name::before {
  content: none;
}

.product-brand__subtitle {
  color: var(--product-text-muted);
  font-size: 11px;
  line-height: 1.5;
  font-weight: 650;
}

.product-brand--compact {
  gap: 0;
}

.product-brand--compact .product-brand__mark {
  display: none;
}

.product-brand--compact .product-brand__copy {
  align-items: center;
}

.product-brand--compact .product-brand__name {
  font-size: 16px;
}
</style>
