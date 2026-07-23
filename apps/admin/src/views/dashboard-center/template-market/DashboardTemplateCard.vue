<template>
  <article class="template-card" :data-template-id="template.id">
    <div class="template-card__media" :style="fallbackStyle">
      <img
        v-if="template.assets.thumbnail && !thumbnailFailed"
        class="template-card__thumbnail"
        :src="template.assets.thumbnail"
        :alt="`${template.name} 模板预览`"
        loading="lazy"
        @error="thumbnailFailed = true"
      />
      <div v-else class="template-card__fallback">
        <span>{{ industryLabel }}</span>
        <strong>{{ template.name }}</strong>
      </div>
    </div>

    <div class="template-card__body">
      <div class="template-card__heading">
        <h3>{{ template.name }}</h3>
        <span>{{ styleLabel }}</span>
      </div>
      <p>{{ template.description }}</p>
      <dl class="template-card__metadata">
        <div>
          <dt>行业</dt>
          <dd>{{ industryLabel }}</dd>
        </div>
        <div>
          <dt>形态</dt>
          <dd>{{ formLabel }}</dd>
        </div>
        <div>
          <dt>分页</dt>
          <dd>{{ template.pages.length }}</dd>
        </div>
        <div>
          <dt>组件</dt>
          <dd>{{ template.components.length }}</dd>
        </div>
      </dl>
    </div>

    <footer class="template-card__actions">
      <a-tooltip title="预览模板">
        <a-button class="template-card__action" @click="emit('preview', template)">
          <template #icon><EyeOutlined /></template>
          预览
        </a-button>
      </a-tooltip>
      <a-tooltip title="使用此模板创建或替换看板">
        <a-button class="template-card__action" type="primary" @click="emit('use', template)">
          <template #icon><PlusSquareOutlined /></template>
          使用模板
        </a-button>
      </a-tooltip>
    </footer>
  </article>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { EyeOutlined, PlusSquareOutlined } from '@ant-design/icons-vue';
import type { DashboardTemplateDefinition } from '@sanqingqi/schemas';

const props = defineProps<{ template: DashboardTemplateDefinition }>();
const emit = defineEmits<{
  preview: [template: DashboardTemplateDefinition];
  use: [template: DashboardTemplateDefinition];
}>();

const thumbnailFailed = ref(false);

const industryLabels = {
  ecommerce: '电子商务',
  'company-management': '公司管理',
  media: '媒体行业',
} as const;

const styleLabels = {
  'clear-operations': '清透运营',
  'business-management': '商务管理',
  'vibrant-commerce': '活力电商',
  'immersive-dark': '深色指挥舱',
} as const;

const fallbackPalettes = {
  'clear-operations': { backgroundColor: '#eaf4f8', color: '#123f4b' },
  'business-management': { backgroundColor: '#f4f6fa', color: '#172033' },
  'vibrant-commerce': { backgroundColor: '#1a1018', color: '#fff7ee' },
  'immersive-dark': { backgroundColor: '#082337', color: '#eaf8ff' },
} as const;

const formLabels = {
  'single-page': '单页看板',
  'multi-page-report': '多页报告',
  'fixed-screen': '固定大屏',
} as const;

const industryLabel = computed(() => industryLabels[props.template.industry]);
const styleLabel = computed(() => styleLabels[props.template.style]);
const formLabel = computed(() => formLabels[props.template.form]);
const fallbackStyle = computed(() => fallbackPalettes[props.template.style]);

watch(() => props.template.assets.thumbnail, () => {
  thumbnailFailed.value = false;
});
</script>

<style scoped>
.template-card {
  display: grid;
  grid-template-rows: auto minmax(212px, 1fr) 54px;
  min-width: 0;
  overflow: hidden;
  border: 1px solid var(--product-glass-border);
  border-radius: 6px;
  background: var(--product-glass-panel-background);
  box-shadow: var(--product-glass-shadow-panel);
  backdrop-filter: blur(18px) saturate(140%);
  -webkit-backdrop-filter: blur(18px) saturate(140%);
  transition: border-color 0.18s ease, box-shadow 0.18s ease, transform 0.18s ease;
}

.template-card:hover {
  border-color: var(--product-color-primary);
  box-shadow: var(--product-shadow-floating);
  transform: translateY(-2px);
}

.template-card__media {
  position: relative;
  aspect-ratio: 16 / 9;
  overflow: hidden;
  border-bottom: 1px solid #e4ebef;
}

.template-card__thumbnail {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
  object-position: center;
}

.template-card__fallback {
  display: flex;
  flex-direction: column;
  justify-content: flex-end;
  width: 100%;
  height: 100%;
  gap: 4px;
  padding: 18px;
  background: rgba(255, 255, 255, 0.05);
}

.template-card__fallback span { font-size: 12px; }
.template-card__fallback strong { font-size: 18px; line-height: 1.35; }

.template-card__body {
  min-width: 0;
  padding: 14px 15px 12px;
}

.template-card__heading {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
}

.template-card__heading h3 {
  min-width: 0;
  margin: 0;
  color: #18333c;
  font-size: 16px;
  font-weight: 650;
  line-height: 24px;
  letter-spacing: 0;
  overflow-wrap: anywhere;
}

.template-card__heading span {
  flex: none;
  padding: 2px 7px;
  border: 1px solid var(--product-glass-border);
  border-radius: 4px;
  background: var(--product-glass-control-background);
  color: #245f64;
  font-size: 12px;
  line-height: 18px;
  white-space: nowrap;
}

.template-card__body > p {
  display: -webkit-box;
  min-height: 44px;
  margin: 10px 0 14px;
  overflow: hidden;
  color: #4f626b;
  font-size: 14px;
  line-height: 22px;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
}

.template-card__metadata {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 8px;
  margin: 0;
}

.template-card__metadata div { min-width: 0; }
.template-card__metadata dt { color: #53666f; font-size: 12px; line-height: 18px; }
.template-card__metadata dd {
  margin: 0;
  overflow: hidden;
  color: #29454e;
  font-size: 12px;
  line-height: 20px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.template-card__actions {
  display: grid;
  grid-template-columns: 1fr 1fr;
  align-items: center;
  gap: 8px;
  height: 54px;
  padding: 9px 12px;
  border-top: 1px solid var(--product-glass-border);
  background: var(--product-glass-control-background);
}

.template-card__actions :deep(.ant-tooltip-open),
.template-card__action { width: 100%; }
.template-card__action:focus-visible { outline: 2px solid #13a8a8; outline-offset: 2px; }
</style>
