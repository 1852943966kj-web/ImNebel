<template>
  <section class="local-patch" data-testid="ai-html-local-patch-panel">
    <header class="local-patch__header">
      <div>
        <span>AI PATCH</span>
        <h3>局部调整</h3>
      </div>
      <a-tag v-if="task" :color="taskStatus.color">
        {{ taskStatus.label }}
      </a-tag>
    </header>

    <a-alert
      v-if="!session.asset.isCurrentVersion"
      type="warning"
      show-icon
      message="历史版本只读"
      class="local-patch__alert"
    />

    <div class="local-patch__field">
      <label for="ai-html-local-provider">AI Provider</label>
      <a-select
        id="ai-html-local-provider"
        v-model:value="providerId"
        :loading="providersLoading"
        :disabled="busy"
        placeholder="选择可用 Provider"
        data-testid="ai-html-local-patch-provider"
      >
        <a-select-option
          v-for="provider in providers"
          :key="provider.id"
          :value="provider.id"
        >
          {{ provider.providerName }} · {{ provider.defaultModel }}
        </a-select-option>
      </a-select>
    </div>

    <div class="local-patch__field">
      <label for="ai-html-local-prompt">调整要求</label>
      <a-textarea
        id="ai-html-local-prompt"
        v-model:value="prompt"
        :maxlength="4000"
        :rows="4"
        :disabled="busy"
        show-count
        placeholder="例如：标题更简洁，背景改为浅灰色"
        data-testid="ai-html-local-patch-prompt"
        @keydown.ctrl.enter="createTask"
        @keydown.meta.enter="createTask"
      />
    </div>

    <a-alert
      v-if="errorText"
      type="error"
      show-icon
      :message="errorText"
      class="local-patch__alert"
      data-testid="ai-html-local-patch-error"
    />

    <div
      v-if="task"
      class="local-patch__task"
      data-testid="ai-html-local-patch-task"
    >
      <div class="local-patch__task-line">
        <span>任务 #{{ task.id }}</span>
        <span>{{ task.progressPercent }}%</span>
      </div>
      <a-progress
        :percent="task.progressPercent"
        :show-info="false"
        size="small"
        :status="task.status === 'failed' ? 'exception' : undefined"
      />

      <div v-if="task.error" class="local-patch__failure">
        {{ taskErrorLabel(task.error.code) }}
      </div>

      <div v-if="proposal" class="local-patch__proposal">
        <div class="local-patch__summary">
          <span>{{ proposal.patch.textChanges.length }} 项文本</span>
          <span>{{ proposal.patch.styleDeclarations.length }} 项样式</span>
        </div>

        <ul
          v-if="proposal.patch.textChanges.length"
          class="local-patch__changes"
        >
          <li
            v-for="change in proposal.patch.textChanges"
            :key="change.editKey"
          >
            <code>{{ change.editKey }}</code>
            <span>{{ change.text }}</span>
          </li>
        </ul>

        <ul
          v-if="proposal.patch.styleDeclarations.length"
          class="local-patch__styles"
        >
          <li
            v-for="declaration in proposal.patch.styleDeclarations"
            :key="declaration.property"
          >
            <code>{{ declaration.property }}</code>
            <span>{{ declaration.value }}</span>
          </li>
        </ul>

        <a-alert
          v-if="proposal.impact.requiresExplicitConfirmation"
          type="warning"
          show-icon
          message="查询绑定变更已阻断"
          class="local-patch__alert"
          data-testid="ai-html-local-patch-protected"
        >
          <template #description>
            <div
              v-for="change in proposal.patch.protectedChanges"
              :key="`${change.queryId}:${change.operation}`"
            >
              {{ protectedChangeLabel(change) }}
            </div>
          </template>
        </a-alert>
      </div>
    </div>

    <div class="local-patch__actions">
      <a-button
        v-if="busy"
        danger
        :loading="cancelling"
        data-testid="ai-html-local-patch-cancel"
        @click="cancelTask"
      >
        <template #icon><StopOutlined /></template>
        取消
      </a-button>
      <a-button
        v-else
        type="primary"
        :disabled="!canCreate"
        :loading="creating"
        data-testid="ai-html-local-patch-create"
        @click="createTask"
      >
        <template #icon><RobotOutlined /></template>
        生成补丁
      </a-button>
      <a-button
        v-if="proposal"
        :disabled="!proposal.impact.applicable || previewApplied"
        data-testid="ai-html-local-patch-apply"
        @click="applyPreview"
      >
        <template #icon><EyeOutlined /></template>
        {{ previewApplied ? "已预览" : "本地预览" }}
      </a-button>
      <a-tooltip v-if="previewApplied" title="恢复正式版本预览">
        <a-button
          class="local-patch__icon-button"
          aria-label="恢复正式版本预览"
          data-testid="ai-html-local-patch-reset"
          @click="resetPreview"
        >
          <template #icon><UndoOutlined /></template>
        </a-button>
      </a-tooltip>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from "vue";
import {
  EyeOutlined,
  RobotOutlined,
  StopOutlined,
  UndoOutlined,
} from "@ant-design/icons-vue";
import type {
  AiHtmlEditSessionDescriptor,
  AiHtmlLocalPatchProtectedChange,
  AiHtmlLocalPatchTaskDescriptor,
} from "@sanqingqi/schemas";
import {
  applyAiHtmlScopedBlockPatch,
  type AiHtmlEditableAssetSource,
} from "@shared/aiHtmlBlockPatch";
import {
  cancelAiHtmlLocalPatchTask,
  createAiHtmlLocalPatchTask,
  getAiHtmlLocalPatchTask,
} from "../../services/aiHtmlAsset";
import { listAiProviders } from "../../services/aiProvider";
import { ApiError } from "../../services/api";
import type { AiProviderRecord } from "../../types/ai-provider";

const props = defineProps<{
  session: AiHtmlEditSessionDescriptor;
  blockId: string;
  nodeId: string | null;
}>();

const emit = defineEmits<{
  previewApplied: [asset: AiHtmlEditableAssetSource];
  previewReset: [];
}>();

const providers = ref<AiProviderRecord[]>([]);
const providerId = ref<string>();
const providersLoading = ref(false);
const prompt = ref("");
const task = ref<AiHtmlLocalPatchTaskDescriptor | null>(null);
const creating = ref(false);
const cancelling = ref(false);
const errorText = ref("");
const previewApplied = ref(false);
let pollTimer: number | null = null;
let pollGeneration = 0;

const proposal = computed(() =>
  task.value?.status === "succeeded" ? task.value.proposal : null,
);
const busy = computed(
  () =>
    creating.value ||
    task.value?.status === "queued" ||
    task.value?.status === "running",
);
const canCreate = computed(
  () =>
    props.session.asset.isCurrentVersion &&
    Boolean(props.blockId && providerId.value && prompt.value.trim()) &&
    !busy.value,
);
const taskStatus = computed(() => {
  const values: Record<
    AiHtmlLocalPatchTaskDescriptor["status"],
    { label: string; color: string }
  > = {
    queued: { label: "排队中", color: "default" },
    running: { label: "生成中", color: "processing" },
    succeeded: { label: "已生成", color: "success" },
    failed: { label: "失败", color: "error" },
    cancelled: { label: "已取消", color: "default" },
  };
  return values[task.value?.status ?? "queued"];
});

async function loadProviders() {
  providersLoading.value = true;
  try {
    const result = (await listAiProviders())
      .filter((provider) => provider.status === "active" && provider.hasSecret)
      .sort((left, right) => Number(right.isDefault) - Number(left.isDefault));
    providers.value = result;
    if (!result.some((provider) => provider.id === providerId.value)) {
      providerId.value = result[0]?.id;
    }
    if (!result.length) errorText.value = "没有可用的 AI Provider";
  } catch (error) {
    errorText.value = errorMessage(error, "AI Provider 加载失败");
  } finally {
    providersLoading.value = false;
  }
}

async function createTask() {
  if (!canCreate.value || !providerId.value) return;
  stopPolling();
  creating.value = true;
  errorText.value = "";
  resetPreview();
  try {
    const created = await createAiHtmlLocalPatchTask(
      props.session.asset.assetId,
      {
        assetVersionId: props.session.asset.assetVersionId,
        bundleFingerprint: props.session.asset.bundleFingerprint,
        editIndexFingerprint: props.session.indexFingerprint,
        blockId: props.blockId,
        nodeId: props.nodeId,
        providerId: providerId.value,
        prompt: prompt.value.trim(),
      },
    );
    task.value = created;
    if (created.status === "queued" || created.status === "running") {
      startPolling(created.source.assetId, created.id);
    }
  } catch (error) {
    errorText.value = errorMessage(error, "局部补丁任务创建失败");
  } finally {
    creating.value = false;
  }
}

function startPolling(assetId: string, taskId: string) {
  const generation = ++pollGeneration;
  schedulePoll(generation, assetId, taskId);
}

function schedulePoll(generation: number, assetId: string, taskId: string) {
  clearPollTimer();
  pollTimer = window.setTimeout(() => {
    void pollTask(generation, assetId, taskId);
  }, 600);
}

async function pollTask(generation: number, assetId: string, taskId: string) {
  try {
    const result = await getAiHtmlLocalPatchTask(assetId, taskId);
    if (generation !== pollGeneration) return;
    task.value = result;
    if (result.status === "queued" || result.status === "running") {
      schedulePoll(generation, assetId, taskId);
    }
  } catch (error) {
    if (generation !== pollGeneration) return;
    errorText.value = errorMessage(error, "局部补丁任务查询失败");
    stopPolling();
  }
}

async function cancelTask() {
  const current = task.value;
  if (!current || (current.status !== "queued" && current.status !== "running"))
    return;
  cancelling.value = true;
  errorText.value = "";
  try {
    task.value = await cancelAiHtmlLocalPatchTask(
      current.source.assetId,
      current.id,
    );
    stopPolling();
  } catch (error) {
    errorText.value = errorMessage(error, "局部补丁任务取消失败");
  } finally {
    cancelling.value = false;
  }
}

function applyPreview() {
  const current = proposal.value;
  if (!current?.impact.applicable) return;
  if (!proposalMatchesSession(current.source)) {
    errorText.value = "正式版本或区块索引已变化，请重新生成补丁";
    return;
  }
  try {
    const styleDeclarations = Object.fromEntries(
      current.patch.styleDeclarations.map((item) => [
        item.property,
        item.value,
      ]),
    );
    const result = applyAiHtmlScopedBlockPatch(
      {
        html: props.session.document.html,
        styles: props.session.document.styles,
        script: props.session.document.trustedScript,
      },
      props.session.blocks.map((block) => ({
        blockId: block.blockId,
        label: block.label,
        kind: block.kind,
        selector: block.selector,
        queryIds: block.dependencies.queryIds,
      })),
      {
        blockId: current.source.blockId,
        textChanges: current.patch.textChanges,
        styleDeclarations,
      },
    );
    previewApplied.value = true;
    errorText.value = "";
    emit("previewApplied", result.asset);
  } catch (error) {
    errorText.value = errorMessage(error, "无法构建局部预览");
  }
}

function proposalMatchesSession(
  source: NonNullable<typeof proposal.value>["source"],
) {
  return (
    props.session.asset.isCurrentVersion &&
    source.assetId === props.session.asset.assetId &&
    source.assetVersionId === props.session.asset.assetVersionId &&
    source.bundleFingerprint === props.session.asset.bundleFingerprint &&
    source.editIndexFingerprint === props.session.indexFingerprint &&
    source.blockId === task.value?.source.blockId
  );
}

function resetPreview() {
  if (!previewApplied.value) return;
  previewApplied.value = false;
  emit("previewReset");
}

function stopPolling() {
  pollGeneration += 1;
  clearPollTimer();
}

function clearPollTimer() {
  if (pollTimer === null) return;
  window.clearTimeout(pollTimer);
  pollTimer = null;
}

function protectedChangeLabel(change: AiHtmlLocalPatchProtectedChange) {
  if (change.operation === "remove") return `删除查询绑定 ${change.queryId}`;
  return `将 ${change.queryId} 改绑为 ${change.targetQueryId}`;
}

function taskErrorLabel(code: string) {
  const labels: Record<string, string> = {
    AI_HTML_LOCAL_PATCH_SOURCE_CHANGED: "正式版本已变化，请重新生成",
    AI_HTML_LOCAL_PATCH_OUTPUT_CONTRACT_INVALID:
      "模型返回内容不符合局部补丁合同",
    AI_HTML_LOCAL_PATCH_TOTAL_TIMEOUT: "生成超时，请重试",
    AI_HTML_LOCAL_PATCH_EXECUTION_INTERRUPTED: "任务执行被中断，请重试",
  };
  return labels[code] || code;
}

function errorMessage(error: unknown, fallback: string) {
  if (error instanceof ApiError) {
    return `${error.code || fallback}${error.requestId ? ` · ${error.requestId}` : ""}`;
  }
  if (error instanceof Error && error.message)
    return error.message.slice(0, 240);
  return fallback;
}

watch(
  () =>
    `${props.session.asset.assetVersionId}:${props.session.indexFingerprint}`,
  () => {
    stopPolling();
    task.value = null;
    errorText.value = "";
    previewApplied.value = false;
  },
);

onMounted(() => void loadProviders());
onUnmounted(stopPolling);
</script>

<style scoped>
.local-patch {
  padding: 14px 0 16px;
  border-bottom: 1px solid #e4e8ea;
}

.local-patch__header,
.local-patch__task-line,
.local-patch__summary,
.local-patch__actions {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.local-patch__header {
  margin-bottom: 11px;
}

.local-patch__header span {
  color: #7c878d;
  font-size: 8px;
  font-weight: 700;
}

.local-patch__header h3 {
  margin: 1px 0 0;
  color: #34454e;
  font-size: 12px;
}

.local-patch__field {
  display: grid;
  gap: 5px;
  margin-top: 9px;
}

.local-patch__field label {
  color: #66747c;
  font-size: 9px;
  font-weight: 600;
}

.local-patch__field :deep(.ant-select),
.local-patch__field :deep(.ant-input-textarea) {
  width: 100%;
}

.local-patch__alert,
.local-patch__task {
  margin-top: 9px;
}

.local-patch__alert :deep(.ant-alert-message),
.local-patch__alert :deep(.ant-alert-description) {
  overflow-wrap: anywhere;
  font-size: 9px;
}

.local-patch__task {
  padding: 9px;
  border: 1px solid var(--product-glass-border);
  border-radius: 4px;
  background: var(--product-glass-control-background);
}

.local-patch__task-line,
.local-patch__summary {
  color: #7b878d;
  font-size: 9px;
}

.local-patch__failure {
  margin-top: 7px;
  overflow-wrap: anywhere;
  color: #a53a32;
  font-size: 9px;
}

.local-patch__proposal,
.local-patch__changes,
.local-patch__styles {
  display: grid;
  gap: 6px;
}

.local-patch__proposal {
  margin-top: 8px;
}

.local-patch__changes,
.local-patch__styles {
  margin: 0;
  padding: 0;
  list-style: none;
}

.local-patch__changes li,
.local-patch__styles li {
  display: grid;
  grid-template-columns: minmax(74px, auto) minmax(0, 1fr);
  gap: 6px;
  padding: 5px 6px;
  background: var(--product-glass-table-row-background);
  font-size: 8px;
}

.local-patch__changes code,
.local-patch__styles code {
  color: #216f58;
  overflow-wrap: anywhere;
}

.local-patch__changes span,
.local-patch__styles span {
  min-width: 0;
  overflow-wrap: anywhere;
  color: #56656d;
}

.local-patch__actions {
  justify-content: flex-start;
  flex-wrap: wrap;
  margin-top: 10px;
}

.local-patch__icon-button {
  width: 32px;
  padding: 0;
}

@media (max-width: 390px) {
  .local-patch__actions :deep(.ant-btn) {
    max-width: 100%;
  }
}
</style>
