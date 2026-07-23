<template>
  <header class="product-page-header">
    <div class="product-page-header__content">
      <nav v-if="breadcrumbs.length" class="product-page-header__breadcrumbs" aria-label="面包屑">
        <ol>
          <li v-for="(item, index) in breadcrumbs" :key="`${item.label}-${index}`">
            <a v-if="item.href" :href="item.href">{{ item.label }}</a>
            <span v-else :aria-current="index === breadcrumbs.length - 1 ? 'page' : undefined">{{ item.label }}</span>
          </li>
        </ol>
      </nav>
      <slot name="title">
        <h1>{{ title }}</h1>
      </slot>
      <p v-if="description" class="product-page-header__description">{{ description }}</p>
    </div>
    <div v-if="$slots.actions" class="product-page-header__actions">
      <slot name="actions" />
    </div>
  </header>
</template>

<script setup lang="ts">
withDefaults(defineProps<{
  title: string;
  description?: string;
  breadcrumbs?: Array<{ label: string; href?: string }>;
}>(), {
  description: '',
  breadcrumbs: () => [],
});
</script>

<style scoped>
.product-page-header {
  position: relative;
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
  margin-bottom: 20px;
  padding: 22px 24px;
  overflow: hidden;
  border: 1px solid var(--product-glass-border);
  border-radius: var(--product-glass-radius-panel);
  background: var(--product-glass-panel-background);
  box-shadow: var(--product-glass-shadow-panel);
  backdrop-filter: blur(18px) saturate(140%);
  -webkit-backdrop-filter: blur(18px) saturate(140%);
}

.product-page-header::after {
  position: absolute;
  top: -42px;
  right: 28px;
  width: 180px;
  height: 180px;
  border-radius: 999px;
  background: var(--product-page-header-glow);
  pointer-events: none;
  content: "";
}

.product-page-header::before {
  position: absolute;
  top: 22px;
  bottom: 22px;
  left: 0;
  width: 4px;
  border-radius: 0 999px 999px 0;
  background: var(--product-glass-accent);
  content: "";
}

.product-page-header__content {
  min-width: 0;
}

.product-page-header__breadcrumbs ol {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 0 0 6px;
  padding: 0;
  list-style: none;
}

.product-page-header__breadcrumbs li {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--product-text-muted);
  font-size: 12px;
}

.product-page-header__breadcrumbs li:not(:last-child)::after {
  content: "/";
  color: var(--product-border-strong);
}

.product-page-header__breadcrumbs a {
  color: var(--product-color-primary);
  text-decoration: none;
}

.product-page-header h1,
.product-page-header :slotted(h1) {
  margin: 0;
  color: var(--product-text-primary);
  font-size: 22px;
  line-height: 1.35;
  font-weight: 900;
}

.product-page-header__description {
  margin: 5px 0 0;
  color: var(--product-text-secondary);
  font-size: 13px;
  line-height: 1.55;
}

.product-page-header__actions {
  display: flex;
  flex: 0 0 auto;
  align-items: center;
  gap: 8px;
}

@media (max-width: 720px) {
  .product-page-header {
    flex-direction: column;
  }

  .product-page-header__actions {
    width: 100%;
    flex-wrap: wrap;
  }
}
</style>
