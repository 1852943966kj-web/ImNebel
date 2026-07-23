<template>
  <section class="template-market" aria-label="模板市场">
    <div class="template-market__toolbar">
      <a-input-search
        v-model:value="searchKeyword"
        class="template-market__search"
        placeholder="搜索模板名称或用途"
        allow-clear
      />
      <a-select v-model:value="industryFilter" class="template-market__filter" :options="industryOptions" />
      <a-select v-model:value="styleFilter" class="template-market__filter" :options="styleOptions" />
      <a-select v-model:value="formFilter" class="template-market__filter" :options="formOptions" />
    </div>

    <a-alert
      v-if="catalogError"
      type="error"
      show-icon
      message="模板目录加载失败"
      :description="catalogError"
    >
      <template #action>
        <a-button size="small" @click="loadCatalog">重试</a-button>
      </template>
    </a-alert>

    <div v-else-if="filteredTemplates.length > 0" class="template-market__grid" data-template-market-grid="true">
      <DashboardTemplateCard
        v-for="template in filteredTemplates"
        :key="template.id"
        :template="template"
        @preview="openPreview"
        @use="handleUseTemplate"
      />
    </div>

    <a-empty v-else class="template-market__empty" description="没有符合条件的模板">
      <a-button @click="resetFilters">重置筛选</a-button>
    </a-empty>

    <DashboardTemplatePreview
      :open="previewOpen"
      :template="selectedTemplate"
      @close="closePreview"
      @use="handleUseTemplate"
    />
  </section>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import type {
  DashboardTemplateDefinition,
  DashboardTemplateForm,
  DashboardTemplateIndustry,
  DashboardTemplateStyle,
} from '@sanqingqi/schemas';
import { DASHBOARD_TEMPLATE_CATALOG } from '@shared/dashboard-templates';
import DashboardTemplateCard from './DashboardTemplateCard.vue';
import DashboardTemplatePreview from './DashboardTemplatePreview.vue';

const emit = defineEmits<{
  use: [template: DashboardTemplateDefinition];
}>();

const route = useRoute();
const templates = ref<DashboardTemplateDefinition[]>([]);
const catalogError = ref('');
const searchKeyword = ref('');
const industryFilter = ref<DashboardTemplateIndustry | ''>('');
const styleFilter = ref<DashboardTemplateStyle | ''>('');
const formFilter = ref<DashboardTemplateForm | ''>('');
const selectedTemplate = ref<DashboardTemplateDefinition>();
const previewOpen = ref(false);

const industryOptions = [
  { label: '全部行业', value: '' },
  { label: '电子商务', value: 'ecommerce' },
  { label: '公司管理', value: 'company-management' },
  { label: '媒体行业', value: 'media' },
];

const styleOptions = [
  { label: '全部风格', value: '' },
  { label: '清透运营', value: 'clear-operations' },
  { label: '商务管理', value: 'business-management' },
  { label: '活力电商', value: 'vibrant-commerce' },
  { label: '深色指挥舱', value: 'immersive-dark' },
];

const formOptions = [
  { label: '全部形态', value: '' },
  { label: '单页看板', value: 'single-page' },
  { label: '多页报告', value: 'multi-page-report' },
  { label: '固定大屏', value: 'fixed-screen' },
];

const filteredTemplates = computed(() => {
  const search = searchKeyword.value.trim().toLocaleLowerCase();
  return templates.value.filter((template) => {
    if (industryFilter.value && template.industry !== industryFilter.value) return false;
    if (styleFilter.value && template.style !== styleFilter.value) return false;
    if (formFilter.value && template.form !== formFilter.value) return false;
    if (!search) return true;
    return [template.name, template.description, template.id]
      .some((value) => value.toLocaleLowerCase().includes(search));
  });
});

function loadCatalog() {
  try {
    templates.value = [...DASHBOARD_TEMPLATE_CATALOG];
    catalogError.value = '';
  } catch (error) {
    templates.value = [];
    catalogError.value = error instanceof Error ? error.message : '模板目录不可用';
  }
}

function resetFilters() {
  searchKeyword.value = '';
  industryFilter.value = '';
  styleFilter.value = '';
  formFilter.value = '';
}

function openPreview(template: DashboardTemplateDefinition) {
  selectedTemplate.value = template;
  previewOpen.value = true;
}

function closePreview() {
  previewOpen.value = false;
}

function handleUseTemplate(template: DashboardTemplateDefinition) {
  previewOpen.value = false;
  emit('use', template);
}

loadCatalog();

watch(
  () => route.query.template,
  (templateId) => {
    const id = Array.isArray(templateId) ? templateId[0] : templateId;
    if (!id) return;
    const template = templates.value.find((item) => item.id === id);
    if (template) openPreview(template);
  },
  { immediate: true },
);
</script>

<style scoped>
.template-market {
  width: 100%;
  min-width: 0;
  background: var(--product-glass-panel-background);
}

.template-market__toolbar {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 16px;
  padding: 12px;
  border: 1px solid var(--product-glass-border);
  border-radius: var(--product-radius-panel);
  background: var(--product-glass-control-background);
  box-shadow: var(--product-glass-shadow-panel);
  backdrop-filter: blur(18px) saturate(140%);
  -webkit-backdrop-filter: blur(18px) saturate(140%);
}

.template-market__search { width: min(360px, 100%); }
.template-market__filter { width: 148px; }

.template-market__grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 16px;
  align-items: stretch;
}

.template-market__empty { padding: 72px 0; }

@media (max-width: 1360px) {
  .template-market__grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@media (max-width: 720px) {
  .template-market__toolbar {
    align-items: stretch;
    flex-direction: column;
  }

  .template-market__search,
  .template-market__filter { width: 100%; }

  .template-market__grid {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
