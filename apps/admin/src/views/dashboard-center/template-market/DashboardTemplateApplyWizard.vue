<template>
  <a-modal
    :open="open"
    :footer="null"
    :width="1080"
    :closable="false"
    wrap-class-name="dashboard-template-apply-modal"
    @cancel="closeWizard"
  >
    <div class="template-apply-wizard">
      <header class="template-apply-wizard__header">
        <div>
          <span>{{ template?.name || '模板' }}</span>
          <h2>应用模板</h2>
        </div>
        <a-button type="text" aria-label="关闭" @click="closeWizard"><CloseOutlined /></a-button>
      </header>

      <a-steps class="template-apply-wizard__steps" size="small" :current="currentStep" :items="steps" />

      <main class="template-apply-wizard__content">
        <section v-show="currentStep === 0" class="wizard-section">
          <h3>目标</h3>
          <a-segmented v-model:value="applyMode" :options="modeOptions" />
          <div class="target-dashboard-summary">
            <template v-if="applyMode === 'create'">
              <strong>创建新看板</strong>
              <span>以“{{ template?.name }}”为基础创建独立看板</span>
            </template>
            <template v-else-if="targetDashboard">
              <strong>{{ targetDashboard.dashboardName }}</strong>
              <span>{{ targetDashboard.dashboardCode }} · {{ targetDashboard.dashboardId }}</span>
            </template>
            <template v-else>
              <strong>尚未选择替换目标</strong>
              <span>请从看板列表的“应用模板”入口打开向导</span>
            </template>
          </div>
        </section>

        <section v-show="currentStep === 1" class="wizard-section">
          <div class="wizard-section__heading">
            <div>
              <h3>分析表</h3>
              <span>每个分析槽绑定一张正式分析表</span>
            </div>
            <a-button size="small" :loading="analysisTablesLoading" @click="loadAnalysisTables">刷新</a-button>
          </div>
          <a-alert v-if="analysisTablesError" type="error" show-icon :message="analysisTablesError" />
          <div class="analysis-slot-list">
            <div v-for="slot in template?.analysisSlots || []" :key="slot.id" class="analysis-slot-row">
              <div>
                <strong>{{ slot.label }}</strong>
                <span>{{ slot.required ? '必选' : '可选' }}</span>
              </div>
              <a-select
                :value="analysisSlotSelections[slot.id]"
                :options="analysisTableOptions"
                :loading="analysisTablesLoading || Boolean(slotFieldLoading[slot.id])"
                allow-clear
                show-search
                option-filter-prop="label"
                placeholder="选择分析表"
                @change="(value: string | undefined) => selectAnalysisTable(slot.id, value)"
              />
              <span class="analysis-slot-row__status">
                {{ sourceFieldsBySlot[slot.id]?.length ? `${sourceFieldsBySlot[slot.id].length} 个字段` : '未载入字段' }}
              </span>
            </div>
          </div>
        </section>

        <section v-show="currentStep === 2" class="wizard-section">
          <div class="wizard-section__heading">
            <div>
              <h3>字段映射</h3>
              <span>每个语义角色独立映射，保证 ratio 与 gauge 契约完整</span>
            </div>
          </div>
          <div class="field-mapping-table">
            <div class="field-mapping-table__head">
              <span>模板角色</span>
              <span>分析字段</span>
              <span>字段类型</span>
              <span>候选置信度</span>
            </div>
            <div v-for="role in template?.fieldRoles || []" :key="role.id" class="field-mapping-row">
              <div class="field-role-cell">
                <strong>{{ role.label }}</strong>
                <span>{{ role.id }} · {{ role.required ? '必填' : '可选' }}</span>
                <div class="field-role-cell__badges">
                  <a-tag v-for="label in semanticRoleLabels(role)" :key="label" color="cyan">{{ label }}</a-tag>
                </div>
              </div>
              <a-select
                :value="selectedFields[role.id]?.field"
                :options="candidateOptions(role)"
                allow-clear
                show-search
                option-filter-prop="label"
                placeholder="选择字段"
                @change="(value: string | undefined) => selectRoleField(role, value)"
              />
              <span class="field-type">
                {{ selectedFields[role.id]?.type || role.expectedTypes.join(' / ') }}
              </span>
              <div class="confidence-cell">
                <a-tag v-if="selectedCandidate(role)" :color="confidenceColor(selectedCandidate(role)?.confidence)">
                  {{ confidenceLabel(selectedCandidate(role)?.confidence) }}
                </a-tag>
                <span v-else>待选择</span>
              </div>
              <p v-if="roleError(role)" class="field-mapping-row__error">{{ roleError(role) }}</p>
            </div>
          </div>
        </section>

        <section v-show="currentStep === 3" class="wizard-section">
          <h3>校验</h3>
          <a-result
            v-if="validationDiagnostics.length === 0"
            status="success"
            title="映射校验通过"
            sub-title="模板可以生成标准 ChartSpec、QueryPlan 和 ChartDataResult 运行配置"
          />
          <div v-else class="validation-list">
            <a-alert
              v-for="diagnostic in validationDiagnostics"
              :key="diagnostic"
              type="error"
              show-icon
              :message="diagnostic"
            />
          </div>
        </section>

        <section v-show="currentStep === 4" class="wizard-section">
          <h3>应用摘要</h3>
          <dl class="application-summary">
            <div><dt>模板</dt><dd>{{ template?.name }}</dd></div>
            <div><dt>模式</dt><dd>{{ applyMode === 'create' ? '创建新看板' : '替换已有看板' }}</dd></div>
            <div><dt>分析槽</dt><dd>{{ selectedAnalysisSlotCount }}/{{ template?.analysisSlots.length || 0 }}</dd></div>
            <div><dt>已映射字段</dt><dd>{{ Object.keys(selectedFields).length }}/{{ template?.fieldRoles.length || 0 }}</dd></div>
          </dl>
          <div class="optional-removal-summary">
            <strong>可选组件处理</strong>
            <ul v-if="removedOptionalComponents.length > 0">
              <li v-for="component in removedOptionalComponents" :key="component.id">
                {{ component.label }}（缺少可选字段，将不创建）
              </li>
            </ul>
            <span v-else>保留模板中的全部组件</span>
          </div>
          <a-alert
            v-if="validationDiagnostics.length > 0"
            type="error"
            show-icon
            message="仍有阻断项，无法应用模板"
          />
        </section>
      </main>

      <footer class="template-apply-wizard__footer">
        <a-button :disabled="currentStep === 0" @click="currentStep -= 1">
          <template #icon><LeftOutlined /></template>
          上一步
        </a-button>
        <div>
          <a-button @click="closeWizard">取消</a-button>
          <a-button v-if="currentStep < steps.length - 1" type="primary" @click="currentStep += 1">
            下一步
            <template #icon><RightOutlined /></template>
          </a-button>
          <a-button v-else type="primary" :disabled="!canApply" @click="submitApplication">
            <template #icon><CheckOutlined /></template>
            应用模板
          </a-button>
        </div>
      </footer>
    </div>
  </a-modal>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { CheckOutlined, CloseOutlined, LeftOutlined, RightOutlined } from '@ant-design/icons-vue';
import type {
  DashboardTemplateDefinition,
  DashboardTemplateMapping,
  TemplateFieldRole,
  TemplateMappedField,
} from '@sanqingqi/schemas';
import type { DashboardSummary } from '@/types/dashboard-center';
import { getAnalysisFields, listTemplateAnalysisTables } from '@/services/dashboardCenter';
import {
  rankTemplateFieldCandidates,
  suggestTemplateFieldMapping,
  templateFieldTypeFamily,
  validateDashboardTemplateMapping,
  type TemplateFieldCandidate,
  type TemplateSourceField,
} from '@shared/dashboard-templates';

type ApplyMode = 'create' | 'replace';
type AnalysisTableOption = { id: string; tableCode: string; tableName: string; datasetId?: string };
type TargetDashboard = Pick<DashboardSummary, 'dashboardId' | 'dashboardCode' | 'dashboardName'>;

const props = withDefaults(defineProps<{
  open: boolean;
  template?: DashboardTemplateDefinition;
  mode?: ApplyMode;
  targetDashboard?: TargetDashboard;
}>(), {
  mode: 'create',
});

const emit = defineEmits<{
  close: [];
  apply: [payload: {
    template: DashboardTemplateDefinition;
    mode: ApplyMode;
    targetDashboard?: TargetDashboard;
    mapping: DashboardTemplateMapping;
    removedOptionalComponentIds: string[];
  }];
}>();

const steps = [
  { title: '目标' },
  { title: '分析表' },
  { title: '字段映射' },
  { title: '校验' },
  { title: '应用摘要' },
];
const modeOptions = [
  { label: '创建新看板', value: 'create' },
  { label: '替换已有看板', value: 'replace' },
];

const currentStep = ref(0);
const applyMode = ref<ApplyMode>(props.mode);
const analysisTables = ref<AnalysisTableOption[]>([]);
const analysisTablesLoading = ref(false);
const analysisTablesError = ref('');
const analysisSlotSelections = ref<Record<string, string | undefined>>({});
const sourceFieldsBySlot = ref<Record<string, TemplateSourceField[]>>({});
const slotFieldLoading = ref<Record<string, boolean>>({});
const selectedFields = ref<Record<string, TemplateMappedField>>({});
const roleCandidates = ref<Record<string, TemplateFieldCandidate[]>>({});
const confirmedRoleIds = ref<string[]>([]);
const fieldLoadVersions = new Map<string, number>();

const analysisTableOptions = computed(() => analysisTables.value.map((table) => ({
  label: `${table.tableName}（${table.tableCode}）`,
  value: table.id,
})));
const selectedAnalysisSlotCount = computed(() => Object.values(analysisSlotSelections.value).filter(Boolean).length);
const mapping = computed<DashboardTemplateMapping>(() => ({
  analysisSlots: Object.fromEntries((props.template?.analysisSlots || []).map((slot) => {
    const analysisTableId = analysisSlotSelections.value[slot.id] || '';
    const table = analysisTables.value.find((item) => item.id === analysisTableId);
    return [slot.id, {
      analysisTableId,
      ...(table?.datasetId ? { datasetId: table.datasetId } : {}),
    }];
  })),
  fields: { ...selectedFields.value },
  confirmedRoleIds: [...confirmedRoleIds.value],
}));
const validationDiagnostics = computed(() => {
  if (!props.template) return ['模板信息缺失'];
  const diagnostics = [...validateDashboardTemplateMapping(props.template, mapping.value).diagnostics];
  if (applyMode.value === 'replace' && !props.targetDashboard) diagnostics.unshift('替换模式必须指定目标看板');
  if (analysisTablesError.value) diagnostics.unshift(analysisTablesError.value);
  return [...new Set(diagnostics)];
});
const canApply = computed(() => Boolean(props.template) && validationDiagnostics.value.length === 0 && !analysisTablesLoading.value);
const removedOptionalComponents = computed(() => (props.template?.components || []).filter((component) => {
  if (!component.optional) return false;
  const missingRoleIds = component.requiredRoleIds.filter((roleId) => !mapping.value.fields[roleId]?.field);
  return missingRoleIds.length > 0 && missingRoleIds.every((roleId) => (
    props.template?.fieldRoles.find((role) => role.id === roleId)?.required === false
  ));
}));

function compatibleCandidates(role: TemplateFieldRole, fields: TemplateSourceField[]) {
  const ranked = rankTemplateFieldCandidates(role, fields);
  const rankedFields = new Set(ranked.map((candidate) => candidate.field.field));
  const remaining: TemplateFieldCandidate[] = fields.flatMap((field) => {
    const type = templateFieldTypeFamily(field.type);
    if (!role.expectedTypes.includes(type) || rankedFields.has(field.field)) return [];
    return [{
      field: { field: field.field, displayName: field.displayName, type },
      score: 0,
      confidence: 'low',
    }];
  });
  return [...ranked, ...remaining];
}

function refreshRoleCandidates(slotId: string) {
  if (!props.template) return;
  const fields = sourceFieldsBySlot.value[slotId] || [];
  for (const role of props.template.fieldRoles.filter((item) => item.analysisSlotId === slotId)) {
    const suggestion = suggestTemplateFieldMapping(role, fields, confirmedRoleIds.value);
    roleCandidates.value = {
      ...roleCandidates.value,
      [role.id]: compatibleCandidates(role, fields),
    };
    if (suggestion.autoSelected && suggestion.selected) {
      selectedFields.value = { ...selectedFields.value, [role.id]: suggestion.selected };
      continue;
    }
    const current = selectedFields.value[role.id];
    if (current && !fields.some((field) => field.field === current.field)) {
      const next = { ...selectedFields.value };
      delete next[role.id];
      selectedFields.value = next;
    }
  }
}

async function loadAnalysisTables() {
  analysisTablesLoading.value = true;
  analysisTablesError.value = '';
  try {
    const result = await listTemplateAnalysisTables();
    analysisTables.value = result.list || [];
  } catch (error) {
    analysisTables.value = [];
    analysisTablesError.value = error instanceof Error ? error.message : '分析表列表加载失败';
  } finally {
    analysisTablesLoading.value = false;
  }
}

async function selectAnalysisTable(slotId: string, analysisTableId?: string) {
  analysisSlotSelections.value = { ...analysisSlotSelections.value, [slotId]: analysisTableId };
  sourceFieldsBySlot.value = { ...sourceFieldsBySlot.value, [slotId]: [] };
  refreshRoleCandidates(slotId);
  if (!analysisTableId) return;
  const version = (fieldLoadVersions.get(slotId) || 0) + 1;
  fieldLoadVersions.set(slotId, version);
  slotFieldLoading.value = { ...slotFieldLoading.value, [slotId]: true };
  try {
    const result = await getAnalysisFields(analysisTableId);
    if (fieldLoadVersions.get(slotId) !== version) return;
    sourceFieldsBySlot.value = {
      ...sourceFieldsBySlot.value,
      [slotId]: (result.fields || []).map((field) => ({
        field: field.code,
        displayName: field.name || field.code,
        type: field.type,
      })),
    };
    refreshRoleCandidates(slotId);
  } catch (error) {
    if (fieldLoadVersions.get(slotId) !== version) return;
    analysisTablesError.value = error instanceof Error ? error.message : '分析字段加载失败';
  } finally {
    if (fieldLoadVersions.get(slotId) === version) {
      slotFieldLoading.value = { ...slotFieldLoading.value, [slotId]: false };
    }
  }
}

function candidateOptions(role: TemplateFieldRole) {
  return (roleCandidates.value[role.id] || []).map((candidate) => ({
    value: candidate.field.field,
    label: `${candidate.field.displayName} · ${candidate.field.type} · ${confidenceLabel(candidate.confidence)}`,
  }));
}

function selectRoleField(role: TemplateFieldRole, fieldCode?: string) {
  const next = { ...selectedFields.value };
  if (!fieldCode) {
    delete next[role.id];
    selectedFields.value = next;
    confirmedRoleIds.value = confirmedRoleIds.value.filter((roleId) => roleId !== role.id);
    return;
  }
  const candidate = (roleCandidates.value[role.id] || []).find((item) => item.field.field === fieldCode);
  if (!candidate) return;
  selectedFields.value = { ...next, [role.id]: candidate.field };
  if (candidate.confidence !== 'high' && !confirmedRoleIds.value.includes(role.id)) {
    confirmedRoleIds.value = [...confirmedRoleIds.value, role.id];
  }
}

function selectedCandidate(role: TemplateFieldRole) {
  const field = selectedFields.value[role.id]?.field;
  return (roleCandidates.value[role.id] || []).find((candidate) => candidate.field.field === field);
}

function confidenceLabel(confidence?: TemplateFieldCandidate['confidence']) {
  if (confidence === 'high') return '高';
  if (confidence === 'medium') return '中';
  if (confidence === 'low') return '低';
  return '未知';
}

function confidenceColor(confidence?: TemplateFieldCandidate['confidence']) {
  if (confidence === 'high') return 'green';
  if (confidence === 'medium') return 'gold';
  return 'default';
}

function semanticRoleLabels(role: TemplateFieldRole) {
  const labels: string[] = [];
  if (role.role === 'ratio-numerator') labels.push('Ratio 分子');
  if (role.role === 'ratio-denominator') labels.push('Ratio 分母');
  for (const component of props.template?.components || []) {
    if (component.chart?.chartType !== 'gauge') continue;
    component.chart.measures.forEach((measure, index) => {
      if (measure.kind !== 'value' || measure.fieldRoleId !== role.id) return;
      labels.push(index === 0 ? '仪表盘当前值' : '仪表盘目标值');
    });
  }
  return [...new Set(labels)];
}

function roleError(role: TemplateFieldRole) {
  if (role.required && !selectedFields.value[role.id]?.field) return `必填角色“${role.label}”尚未映射`;
  return validationDiagnostics.value.find((diagnostic) => diagnostic.includes(`字段角色 ${role.id}`)) || '';
}

function resetWizard() {
  currentStep.value = 0;
  applyMode.value = props.mode;
  analysisTablesError.value = '';
  analysisSlotSelections.value = {};
  sourceFieldsBySlot.value = {};
  slotFieldLoading.value = {};
  selectedFields.value = {};
  roleCandidates.value = {};
  confirmedRoleIds.value = [];
  fieldLoadVersions.clear();
}

function closeWizard() {
  emit('close');
}

function submitApplication() {
  if (!canApply.value || !props.template) return;
  emit('apply', {
    template: props.template,
    mode: applyMode.value,
    targetDashboard: props.targetDashboard,
    mapping: mapping.value,
    removedOptionalComponentIds: removedOptionalComponents.value.map((component) => component.id),
  });
}

watch(
  () => [props.open, props.template?.id, props.mode] as const,
  ([open]) => {
    if (!open) return;
    resetWizard();
    loadAnalysisTables();
  },
  { immediate: true },
);
</script>

<style scoped>
.template-apply-wizard {
  display: grid;
  grid-template-rows: 58px auto minmax(420px, 1fr) 62px;
  max-height: calc(100dvh - 80px);
  overflow: hidden;
  background: var(--product-glass-panel-background);
  color: #233b44;
}

.template-apply-wizard__header,
.template-apply-wizard__footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 0 18px;
  border-bottom: 1px solid var(--product-glass-border);
  background: var(--product-glass-control-background);
}

.template-apply-wizard__header span { color: #71858e; font-size: 11px; }
.template-apply-wizard__header h2 { margin: 0; font-size: 18px; line-height: 24px; letter-spacing: 0; }
.template-apply-wizard__steps { padding: 18px 28px 12px; border-bottom: 1px solid var(--product-glass-border); background: var(--product-glass-panel-background); }
.template-apply-wizard__content { min-height: 0; overflow: auto; padding: 22px 28px; }
.wizard-section { max-width: 920px; margin: 0 auto; }
.wizard-section h3 { margin: 0 0 16px; font-size: 16px; letter-spacing: 0; }
.wizard-section__heading { display: flex; align-items: center; justify-content: space-between; margin-bottom: 16px; }
.wizard-section__heading h3 { margin-bottom: 2px; }
.wizard-section__heading span { color: #74878f; font-size: 12px; }

.target-dashboard-summary {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin-top: 22px;
  padding: 16px 0;
  border-top: 1px solid var(--product-glass-border);
  border-bottom: 1px solid var(--product-glass-border);
}
.target-dashboard-summary strong { font-size: 15px; }
.target-dashboard-summary span { color: #6c8088; font-size: 12px; }

.analysis-slot-list { border-top: 1px solid var(--product-glass-border); }
.analysis-slot-row {
  display: grid;
  grid-template-columns: minmax(180px, 0.8fr) minmax(320px, 1.5fr) 100px;
  align-items: center;
  gap: 16px;
  padding: 14px 0;
  border-bottom: 1px solid var(--product-glass-border);
}
.analysis-slot-row > div { display: flex; flex-direction: column; }
.analysis-slot-row > div span,
.analysis-slot-row__status { color: #758890; font-size: 11px; }

.field-mapping-table { min-width: 760px; border-top: 1px solid var(--product-glass-border); }
.field-mapping-table__head,
.field-mapping-row {
  display: grid;
  grid-template-columns: minmax(190px, 0.9fr) minmax(300px, 1.4fr) 120px 120px;
  align-items: center;
  gap: 14px;
}
.field-mapping-table__head { padding: 9px 10px; background: var(--product-glass-control-background); color: #70838b; font-size: 11px; }
.field-mapping-row { position: relative; min-height: 86px; padding: 12px 10px 24px; border-bottom: 1px solid var(--product-glass-border); }
.field-role-cell { min-width: 0; }
.field-role-cell > strong,
.field-role-cell > span { display: block; }
.field-role-cell > span { color: #7a8c93; font-size: 11px; }
.field-role-cell__badges { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 4px; }
.field-type { color: #4e6872; font-size: 12px; }
.confidence-cell { min-height: 24px; color: #84949a; font-size: 12px; }
.field-mapping-row__error { position: absolute; right: 10px; bottom: 3px; left: 214px; margin: 0; color: #b42318; font-size: 11px; }

.validation-list { display: grid; gap: 8px; }
.application-summary { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 1px; margin: 0 0 18px; background: var(--product-glass-border); }
.application-summary div { display: flex; justify-content: space-between; gap: 12px; padding: 12px 14px; background: var(--product-glass-control-background); }
.application-summary dt { color: #74878f; }
.application-summary dd { margin: 0; font-weight: 600; }
.optional-removal-summary { padding: 14px 0; border-top: 1px solid var(--product-glass-border); border-bottom: 1px solid var(--product-glass-border); }
.optional-removal-summary strong,
.optional-removal-summary span { display: block; }
.optional-removal-summary span { margin-top: 6px; color: #6f828a; }
.optional-removal-summary ul { margin: 8px 0 0; padding-left: 20px; }

.template-apply-wizard__footer { border-top: 1px solid var(--product-glass-border); border-bottom: 0; }
.template-apply-wizard__footer > div { display: flex; gap: 8px; }

:global(.dashboard-template-apply-modal .ant-modal) { top: 28px; padding-bottom: 0; }
:global(.dashboard-template-apply-modal .ant-modal-content) { overflow: hidden; padding: 0; border-radius: 6px; border: 1px solid var(--product-glass-border); background: var(--product-glass-overlay-background); box-shadow: var(--product-glass-shadow-panel); backdrop-filter: blur(18px) saturate(140%); -webkit-backdrop-filter: blur(18px) saturate(140%); }

@media (max-width: 780px) {
  .template-apply-wizard { grid-template-rows: 58px auto minmax(480px, 1fr) 62px; }
  .template-apply-wizard__content { padding: 18px 16px; }
  .analysis-slot-row { grid-template-columns: 1fr; gap: 8px; }
  .field-mapping-table { min-width: 720px; }
}
</style>
