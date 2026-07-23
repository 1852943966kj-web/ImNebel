<template>
  <a-modal
    :open="open"
    title="跨数据源字段映射"
    width="680px"
    ok-text="保存映射"
    cancel-text="取消"
    :ok-button-props="{ disabled: targets.length === 0 }"
    @ok="saveMappings"
    @cancel="close"
  >
    <div class="mapping-intro">为无共同父表或字段血缘的目标图表指定接收字段。</div>

    <div class="mapping-source-row">
      <label>来源字段</label>
      <div class="mapping-source-field">
        <a-select v-model:value="draftSourceField" placeholder="选择点击来源字段" show-search option-filter-prop="label">
          <a-select-option v-for="field in sourceFields" :key="field.value" :value="field.value" :label="field.label">
            <span>{{ field.label }}</span>
            <span class="field-type">{{ field.type || 'unknown' }}</span>
          </a-select-option>
        </a-select>
        <div v-if="sourceIdentity" class="mapping-meta">{{ sourceIdentity }}</div>
      </div>
    </div>

    <div class="mapping-table-head">
      <span>目标图表</span>
      <span>目标字段</span>
    </div>
    <div v-for="target in targets" :key="target.componentId" class="mapping-row">
      <div class="target-name" :title="target.title">
        <span>{{ target.title }}</span>
        <small v-if="targetIdentity(target)">{{ targetIdentity(target) }}</small>
      </div>
      <div>
        <a-select
          v-model:value="draftTargets[target.componentId]"
          class="target-field-select"
          placeholder="选择接收字段"
          show-search
          option-filter-prop="label"
          :loading="target.loading"
          :not-found-content="target.loading ? '字段加载中...' : '暂无可用字段'"
          @change="clearTargetError(target.componentId)"
        >
          <a-select-option v-for="field in target.fields" :key="field.value" :value="field.value" :label="field.label">
            <span>{{ field.label }}</span>
            <span class="field-type">{{ field.type || 'unknown' }}</span>
          </a-select-option>
        </a-select>
        <div v-if="errors[target.componentId]" class="mapping-error">{{ errors[target.componentId] }}</div>
      </div>
    </div>
    <div v-if="sourceError" class="mapping-error source-error">{{ sourceError }}</div>
  </a-modal>
</template>

<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue';
import { validateDashboardFieldMapping } from '@shared/dashboardFilterLinkage';

export type DashboardMappingFieldOption = {
  label: string;
  value: string;
  type?: string;
};

export type DashboardMappingTarget = {
  componentId: string;
  title: string;
  analysisTableId?: string;
  inputNodeId?: string;
  fields: DashboardMappingFieldOption[];
  loading?: boolean;
};

const props = defineProps<{
  open: boolean;
  sourceComponentId?: string;
  sourceAnalysisTableId?: string;
  sourceInputNodeId?: string;
  sourceField?: string;
  sourceFields: DashboardMappingFieldOption[];
  targets: DashboardMappingTarget[];
  initialMappings: Array<{ componentId: string; targetField?: string; targetAnalysisTableId?: string; targetInputNodeId?: string }>;
}>();

const emit = defineEmits<{
  (event: 'update:open', value: boolean): void;
  (event: 'save', value: {
    sourceField: string;
    sourceComponentId: string;
    sourceAnalysisTableId: string;
    sourceInputNodeId: string;
    targets: Array<{
      componentId: string;
      targetField: string;
      targetComponentId: string;
      targetAnalysisTableId: string;
      targetInputNodeId: string;
      compatibilityStatus: 'compatible' | 'invalid';
      invalidReason?: string;
      explicit: true;
    }>;
  }): void;
}>();

const draftSourceField = ref('');
const draftTargets = reactive<Record<string, string>>({});
const errors = reactive<Record<string, string>>({});
const sourceError = ref('');
const sourceIdentity = computed(() => [
  props.sourceAnalysisTableId ? `分析表 ${props.sourceAnalysisTableId}` : '',
  props.sourceInputNodeId ? `输入 ${props.sourceInputNodeId}` : '',
].filter(Boolean).join(' / '));

watch(
  () => props.open,
  (open) => {
    if (!open) return;
    draftSourceField.value = props.sourceField || '';
    sourceError.value = '';
    Object.keys(draftTargets).forEach((key) => delete draftTargets[key]);
    Object.keys(errors).forEach((key) => delete errors[key]);
    props.targets.forEach((target) => {
      draftTargets[target.componentId] = props.initialMappings.find((item) => item.componentId === target.componentId)?.targetField || '';
    });
  },
);

function clearTargetError(componentId: string) {
  delete errors[componentId];
}

function targetIdentity(target: DashboardMappingTarget) {
  return [
    target.analysisTableId ? `分析表 ${target.analysisTableId}` : '',
    target.inputNodeId ? `输入 ${target.inputNodeId}` : '',
  ].filter(Boolean).join(' / ');
}

function close() {
  emit('update:open', false);
}

function saveMappings() {
  const source = props.sourceFields.find((field) => field.value === draftSourceField.value);
  sourceError.value = source ? '' : '请选择有效的来源字段';
  Object.keys(errors).forEach((key) => delete errors[key]);

  for (const target of props.targets) {
    const targetField = target.fields.find((field) => field.value === draftTargets[target.componentId]);
    const validation = validateDashboardFieldMapping(
      {
        sourceComponentId: props.sourceComponentId || '',
        targetComponentId: target.componentId,
        sourceAnalysisTableId: props.sourceAnalysisTableId || '',
        targetAnalysisTableId: target.analysisTableId || '',
        sourceInputNodeId: props.sourceInputNodeId || '',
        targetInputNodeId: target.inputNodeId || '',
        sourceField: { field: source?.value, type: source?.type },
        targetField: { field: targetField?.value, type: targetField?.type },
        explicit: true,
      },
    );
    if (!validation.valid) errors[target.componentId] = validation.reason || '字段映射无效';
  }
  if (sourceError.value || Object.keys(errors).length > 0) return;

  emit('save', {
    sourceField: source!.value,
    sourceComponentId: props.sourceComponentId || '',
    sourceAnalysisTableId: props.sourceAnalysisTableId || '',
    sourceInputNodeId: props.sourceInputNodeId || '',
    targets: props.targets.map((target) => ({
      componentId: target.componentId,
      targetComponentId: target.componentId,
      targetField: draftTargets[target.componentId],
      targetAnalysisTableId: target.analysisTableId || '',
      targetInputNodeId: target.inputNodeId || '',
      compatibilityStatus: 'compatible',
      explicit: true,
    })),
  });
  close();
}
</script>

<style scoped>
.mapping-intro {
  margin-bottom: 16px;
  color: #64748b;
  font-size: 12px;
}
.mapping-source-row,
.mapping-table-head,
.mapping-row {
  display: grid;
  grid-template-columns: minmax(150px, 0.8fr) minmax(240px, 1.2fr);
  gap: 16px;
  align-items: start;
}
.mapping-source-row {
  align-items: center;
  padding-bottom: 16px;
  border-bottom: 1px solid #e5e7eb;
}
.mapping-source-field {
  min-width: 0;
}
.mapping-source-row label,
.mapping-table-head {
  color: #334155;
  font-size: 12px;
  font-weight: 600;
}
.mapping-table-head {
  margin-top: 14px;
  padding: 0 0 8px;
}
.mapping-row {
  min-height: 48px;
  padding: 8px 0;
  border-top: 1px solid #f1f5f9;
}
.target-name {
  min-width: 0;
  padding-top: 6px;
  overflow: hidden;
  color: #475569;
  text-overflow: ellipsis;
}
.target-name span {
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.target-name small,
.mapping-meta {
  display: block;
  margin-top: 3px;
  overflow: hidden;
  color: #0f766e;
  font-size: 11px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.target-field-select { width: 100%; }
.field-type {
  float: right;
  color: #94a3b8;
  font-size: 11px;
}
.mapping-error {
  margin-top: 4px;
  color: #dc2626;
  font-size: 11px;
}
.source-error { margin-left: calc(40% + 16px); }
</style>
