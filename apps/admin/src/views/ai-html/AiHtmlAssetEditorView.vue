<template>
  <main class="edit-workspace">
    <header class="edit-workspace__header">
      <div class="edit-workspace__heading">
        <a-tooltip title="返回上一页">
          <a-button
            type="text"
            class="icon-button"
            aria-label="返回上一页"
            @click="router.back()"
          >
            <template #icon><ArrowLeftOutlined /></template>
          </a-button>
        </a-tooltip>
        <div>
          <div class="edit-workspace__eyebrow">AI HTML / 区块索引</div>
          <h1>{{ session?.asset.assetName || "自由 HTML 编辑工作区" }}</h1>
          <p v-if="session">
            v{{ session.asset.assetVersionNo }} ·
            {{ session.diagnostics.blockCount }} 个区块 ·
            {{ session.diagnostics.editableNodeCount }} 个节点
          </p>
        </div>
      </div>

      <div class="edit-workspace__actions">
        <a-input-search
          v-model:value="versionInput"
          class="version-input"
          allow-clear
          placeholder="版本 ID（空为当前）"
          enter-button="加载"
          aria-label="正式资产版本 ID"
          @search="loadRequestedVersion"
        />
        <a-tooltip title="重新建立区块索引">
          <a-button
            class="reload-button"
            :loading="loading"
            aria-label="重新建立区块索引"
            @click="loadSession"
          >
            <template #icon><ReloadOutlined /></template>
          </a-button>
        </a-tooltip>
      </div>
    </header>

    <a-alert
      v-if="pageError"
      type="error"
      show-icon
      :message="pageError"
      class="edit-workspace__error"
    />

    <section v-if="loading && !session" class="edit-workspace__loading">
      <a-spin size="large" />
      <span>正在校验正式版本并建立区块索引</span>
    </section>

    <div v-else-if="session" class="edit-layout">
      <aside class="index-panel" aria-label="区块树">
        <header class="panel-header">
          <div>
            <span class="panel-kicker">STRUCTURE</span>
            <h2>区块树</h2>
          </div>
          <span class="panel-count">{{ session.blocks.length }}</span>
        </header>

        <nav
          class="block-tree"
          role="tree"
          aria-label="正式资产区块树"
          data-testid="ai-html-block-tree"
        >
          <button
            v-for="block in session.blocks"
            :key="block.blockId"
            type="button"
            role="treeitem"
            class="block-tree__item"
            :class="{
              'block-tree__item--selected': block.blockId === selectedBlockId,
            }"
            :aria-level="block.depth + 1"
            :aria-selected="block.blockId === selectedBlockId"
            :style="{ paddingLeft: `${12 + block.depth * 18}px` }"
            :data-block-id="block.blockId"
            @click="selectBlock(block.blockId, true)"
          >
            <AppstoreOutlined class="block-tree__icon" />
            <span class="block-tree__label">
              <strong>{{ block.label }}</strong>
              <small>{{ block.blockId }}</small>
            </span>
            <span class="block-kind">{{ blockKindLabel(block.kind) }}</span>
          </button>
        </nav>

        <footer class="index-panel__footer">
          <span>索引指纹</span>
          <code :title="session.indexFingerprint">{{ shortFingerprint }}</code>
        </footer>
      </aside>

      <section class="canvas-panel" aria-label="正式资产结构预览">
        <header class="canvas-toolbar">
          <div class="canvas-toolbar__selection">
            <span
              :class="['runtime-dot', { 'runtime-dot--ready': runtimeReady }]"
            />
            <strong>{{ selectedBlock?.label || "未选择区块" }}</strong>
            <code v-if="selectedBlock">{{ selectedBlock.blockId }}</code>
          </div>
          <div class="canvas-toolbar__version">
            <span v-if="localPreviewActive" class="local-preview-state">
              本地预览
            </span>
            <span>{{ session.asset.artifactVersion }}</span>
            <span
              :class="[
                'version-state',
                {
                  'version-state--history': !session.asset.isCurrentVersion,
                },
              ]"
            >
              {{ session.asset.isCurrentVersion ? "当前版本" : "历史版本" }}
            </span>
          </div>
        </header>

        <div class="sandbox-shell">
          <AiHtmlSandboxHost
            ref="sandboxHost"
            :key="session.asset.assetVersionId"
            :dashboard-id="session.dashboard.dashboardId"
            :artifact-version="session.asset.artifactVersion"
            :html="previewAsset?.html || session.document.html"
            :styles="previewAsset?.styles || session.document.styles"
            :trusted-script="
              previewAsset?.script || session.document.trustedScript
            "
            title="AI HTML 正式资产区块预览"
            @ready="handleReady"
            @runtime-message="handleRuntimeMessage"
            @runtime-error="handleRuntimeError"
            @message-rejected="handleMessageRejected"
            @host-error="handleHostError"
          />
        </div>
      </section>

      <aside class="dependency-panel" aria-label="区块依赖检查器">
        <header class="panel-header">
          <div>
            <span class="panel-kicker">INSPECTOR</span>
            <h2>映射与依赖</h2>
          </div>
          <LinkOutlined />
        </header>

        <a-empty
          v-if="!selectedBlock"
          :image="simpleImage"
          description="未选择区块"
          class="dependency-panel__empty"
        />

        <div v-else class="inspector-content">
          <AiHtmlLocalPatchPanel
            :session="session"
            :block-id="selectedBlock.blockId"
            :node-id="selectedNodeId"
            @preview-applied="handleLocalPreview"
            @preview-reset="resetLocalPreview"
          />

          <section class="inspector-section">
            <header>
              <h3>DOM 节点</h3>
              <span>{{ selectedBlock.editableNodes.length }}</span>
            </header>
            <div class="node-list" data-testid="ai-html-editable-nodes">
              <button
                v-for="node in selectedBlock.editableNodes"
                :key="node.nodeId"
                type="button"
                :class="[
                  'node-list__item',
                  {
                    'node-list__item--selected': node.nodeId === selectedNodeId,
                  },
                ]"
                :data-node-id="node.nodeId"
                @click="selectNode(node.nodeId)"
              >
                <FileTextOutlined />
                <span>
                  <strong>{{ nodeLabel(node) }}</strong>
                  <code>{{ node.selector }}</code>
                </span>
              </button>
            </div>
          </section>

          <section class="inspector-section">
            <header>
              <h3>查询绑定</h3>
              <span>{{ selectedQueries.length }}</span>
            </header>
            <div v-if="selectedQueries.length" class="dependency-list">
              <article v-for="query in selectedQueries" :key="query.queryId">
                <strong>{{ query.queryId }}</strong>
                <span>{{ query.source }}</span>
                <div class="token-list">
                  <code v-for="field in query.fieldCodes" :key="field">
                    {{ field }}
                  </code>
                </div>
              </article>
            </div>
            <span v-else class="empty-state">无查询依赖</span>
          </section>

          <section class="inspector-section">
            <header>
              <h3>交互关系</h3>
              <span>{{ selectedInteractions.length }}</span>
            </header>
            <div v-if="selectedInteractions.length" class="interaction-list">
              <article
                v-for="interaction in selectedInteractions"
                :key="interaction.actionId"
              >
                <div>
                  <strong>{{ interaction.actionId }}</strong>
                  <span>{{ operationLabel(interaction.operation) }}</span>
                </div>
                <code>
                  {{ interaction.sourceBlockId }} →
                  {{ interaction.targetBlockIds.join(", ") }}
                </code>
              </article>
            </div>
            <span v-else class="empty-state">无交互依赖</span>
          </section>

          <section v-if="runtimeMessages.length" class="inspector-section">
            <header>
              <h3>运行诊断</h3>
              <span>{{ runtimeMessages.length }}</span>
            </header>
            <ol class="runtime-messages">
              <li v-for="message in runtimeMessages" :key="message">
                {{ message }}
              </li>
            </ol>
          </section>
        </div>
      </aside>
    </div>
  </main>
</template>

<script setup lang="ts">
import { computed, nextTick, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import {
  AppstoreOutlined,
  ArrowLeftOutlined,
  FileTextOutlined,
  LinkOutlined,
  ReloadOutlined,
} from "@ant-design/icons-vue";
import { Empty } from "ant-design-vue";
import type {
  AiHtmlEditBlockIndex,
  AiHtmlEditableNodeIndex,
  AiHtmlEditSessionDescriptor,
  AiHtmlInteractionDependencyIndex,
  AiHtmlRuntimeMessage,
} from "@sanqingqi/schemas";
import AiHtmlSandboxHost from "../../components/ai-html/AiHtmlSandboxHost.vue";
import type { AiHtmlEditableAssetSource } from "@shared/aiHtmlBlockPatch";
import { getAiHtmlEditSession } from "../../services/aiHtmlAsset";
import { ApiError } from "../../services/api";
import { reconcileAiHtmlEditSelection } from "./aiHtmlEditSelection";
import AiHtmlLocalPatchPanel from "./AiHtmlLocalPatchPanel.vue";

type SandboxHost = InstanceType<typeof AiHtmlSandboxHost>;

const route = useRoute();
const router = useRouter();
const simpleImage = Empty.PRESENTED_IMAGE_SIMPLE;
const session = ref<AiHtmlEditSessionDescriptor | null>(null);
const selectedBlockId = ref<string | null>(null);
const selectedNodeId = ref<string | null>(null);
const versionInput = ref("");
const loading = ref(false);
const pageError = ref("");
const runtimeReady = ref(false);
const runtimeMessages = ref<string[]>([]);
const sandboxHost = ref<SandboxHost | null>(null);
const previewAsset = ref<AiHtmlEditableAssetSource | null>(null);
const localPreviewActive = ref(false);
let requestSequence = 0;

const assetId = computed(() => String(route.params.id || ""));
const requestedVersionId = computed(() => {
  const value = route.query.versionId;
  return typeof value === "string" ? value.trim() : "";
});
const selectedBlock = computed(
  () =>
    session.value?.blocks.find(
      (block) => block.blockId === selectedBlockId.value,
    ) ?? null,
);
const selectedQueries = computed(() => {
  const queryIds = new Set(selectedBlock.value?.dependencies.queryIds ?? []);
  return (
    session.value?.queryDependencies.filter((query) =>
      queryIds.has(query.queryId),
    ) ?? []
  );
});
const selectedInteractions = computed<AiHtmlInteractionDependencyIndex[]>(
  () => {
    const actionIds = new Set([
      ...(selectedBlock.value?.dependencies.sourceActionIds ?? []),
      ...(selectedBlock.value?.dependencies.targetActionIds ?? []),
    ]);
    return (
      session.value?.interactionDependencies.filter((interaction) =>
        actionIds.has(interaction.actionId),
      ) ?? []
    );
  },
);
const shortFingerprint = computed(() => {
  const value = session.value?.indexFingerprint ?? "";
  return value ? `${value.slice(0, 14)}…${value.slice(-8)}` : "";
});

async function loadSession() {
  if (!/^[1-9][0-9]*$/.test(assetId.value)) {
    pageError.value = "资产 ID 无效，无法建立编辑索引";
    session.value = null;
    return;
  }
  if (
    requestedVersionId.value &&
    !/^[1-9][0-9]*$/.test(requestedVersionId.value)
  ) {
    pageError.value = "正式资产版本 ID 必须为正整数";
    session.value = null;
    return;
  }

  const sequence = ++requestSequence;
  loading.value = true;
  pageError.value = "";
  runtimeReady.value = false;
  runtimeMessages.value = [];
  try {
    const result = await getAiHtmlEditSession(
      assetId.value,
      requestedVersionId.value || undefined,
    );
    if (sequence !== requestSequence) return;
    const previous =
      session.value?.asset.assetId === result.asset.assetId
        ? {
            blockId: selectedBlockId.value,
            nodeId: selectedNodeId.value,
          }
        : null;
    const selection = reconcileAiHtmlEditSelection(result, previous);
    session.value = result;
    previewAsset.value = {
      html: result.document.html,
      styles: result.document.styles,
      script: result.document.trustedScript,
    };
    localPreviewActive.value = false;
    selectedBlockId.value = selection.blockId;
    selectedNodeId.value = selection.nodeId;
  } catch (error) {
    if (sequence !== requestSequence) return;
    session.value = null;
    selectedBlockId.value = null;
    selectedNodeId.value = null;
    previewAsset.value = null;
    localPreviewActive.value = false;
    pageError.value = errorMessage(error, "暂时无法建立编辑索引");
  } finally {
    if (sequence === requestSequence) loading.value = false;
  }
}

async function loadRequestedVersion() {
  const value = versionInput.value.trim();
  if (value && !/^[1-9][0-9]*$/.test(value)) {
    pageError.value = "正式资产版本 ID 必须为正整数";
    return;
  }
  const nextQuery = { ...route.query };
  if (value) nextQuery.versionId = value;
  else delete nextQuery.versionId;
  if (value === requestedVersionId.value) {
    await loadSession();
    return;
  }
  await router.replace({ query: nextQuery });
}

function selectBlock(blockId: string, focus: boolean) {
  const block = session.value?.blocks.find(
    (candidate) => candidate.blockId === blockId,
  );
  if (!block) return;
  selectedBlockId.value = block.blockId;
  if (
    selectedNodeId.value &&
    !block.editableNodes.some((node) => node.nodeId === selectedNodeId.value)
  ) {
    selectedNodeId.value = null;
  }
  if (focus) sandboxHost.value?.focusBlock(block.blockId);
}

function selectNode(nodeId: string) {
  const node = selectedBlock.value?.editableNodes.find(
    (candidate) => candidate.nodeId === nodeId,
  );
  if (!node) return;
  selectedNodeId.value = node.nodeId;
  sandboxHost.value?.focusBlock(node.blockId);
}

function handleRuntimeMessage(message: AiHtmlRuntimeMessage) {
  if (message.type === "BI_BLOCK_SELECTED" && message.blockId) {
    selectBlock(message.blockId, false);
  }
}

function handleReady() {
  runtimeReady.value = true;
  if (selectedBlockId.value) {
    void nextTick(() => sandboxHost.value?.focusBlock(selectedBlockId.value!));
  }
}

function handleLocalPreview(asset: AiHtmlEditableAssetSource) {
  previewAsset.value = asset;
  localPreviewActive.value = true;
  runtimeReady.value = false;
}

function resetLocalPreview() {
  if (!session.value) return;
  previewAsset.value = {
    html: session.value.document.html,
    styles: session.value.document.styles,
    script: session.value.document.trustedScript,
  };
  localPreviewActive.value = false;
  runtimeReady.value = false;
}

function handleRuntimeError(message: AiHtmlRuntimeMessage) {
  addRuntimeMessage(
    `iframe: ${String(message.payload?.message || "运行时错误")}`,
  );
}

function handleMessageRejected() {
  addRuntimeMessage("宿主拒绝了一条不符合安全合同的消息");
}

function handleHostError(message: string) {
  addRuntimeMessage(`宿主: ${message}`);
}

function addRuntimeMessage(message: string) {
  const normalized = String(message || "")
    .trim()
    .slice(0, 240);
  if (!normalized || runtimeMessages.value.includes(normalized)) return;
  runtimeMessages.value = [...runtimeMessages.value, normalized].slice(-10);
}

function blockKindLabel(kind: AiHtmlEditBlockIndex["kind"]) {
  const labels: Record<AiHtmlEditBlockIndex["kind"], string> = {
    section: "分组",
    metric: "指标",
    visualization: "可视化",
    table: "表格",
    filter: "筛选",
    text: "文本",
    decoration: "装饰",
    custom: "自定义",
  };
  return labels[kind];
}

function nodeLabel(node: AiHtmlEditableNodeIndex) {
  if (node.role === "block_root") return `区块根节点 · ${node.tagName}`;
  return `${node.editKey} · ${node.tagName}`;
}

function operationLabel(
  operation: AiHtmlInteractionDependencyIndex["operation"],
) {
  return {
    set_filter: "设置筛选",
    clear_filter: "清除筛选",
    refresh_query: "刷新查询",
    focus_block: "聚焦区块",
  }[operation];
}

function errorMessage(error: unknown, fallback: string) {
  if (error instanceof ApiError) {
    return `${error.code || fallback}${error.requestId ? ` · ${error.requestId}` : ""}`;
  }
  if (error instanceof Error && error.message) {
    return error.message.slice(0, 240);
  }
  return fallback;
}

watch(
  [assetId, requestedVersionId],
  () => {
    versionInput.value = requestedVersionId.value;
    void loadSession();
  },
  { immediate: true },
);
</script>

<style scoped>
.edit-workspace {
  min-width: 0;
  color: #1e2a31;
}

.edit-workspace__header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 18px;
  min-height: 68px;
  margin-bottom: 12px;
}

.edit-workspace__heading,
.edit-workspace__actions {
  display: flex;
  align-items: center;
  min-width: 0;
  gap: 10px;
}

.icon-button {
  color: #5d6970;
}

.edit-workspace__eyebrow,
.panel-kicker {
  color: #758087;
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0;
}

.edit-workspace h1 {
  margin: 2px 0 0;
  color: #18252c;
  font-size: 20px;
  line-height: 1.25;
}

.edit-workspace__heading p {
  margin: 3px 0 0;
  color: #879197;
  font-size: 11px;
}

.version-input {
  width: 226px;
}

.reload-button {
  width: 34px;
  padding: 0;
}

.edit-workspace__error {
  margin: 12px 0;
}

.edit-workspace__loading {
  display: grid;
  min-height: 540px;
  align-content: center;
  justify-items: center;
  gap: 14px;
  color: #768188;
  font-size: 12px;
}

.edit-layout {
  display: grid;
  grid-template-columns: 250px minmax(420px, 1fr) 300px;
  min-height: 680px;
  height: calc(100dvh - 142px);
  overflow: hidden;
  border: 1px solid var(--product-glass-border);
  border-radius: 6px;
  background: var(--product-glass-panel-background);
  box-shadow: var(--product-glass-shadow-panel);
  backdrop-filter: blur(18px) saturate(140%);
  -webkit-backdrop-filter: blur(18px) saturate(140%);
}

.index-panel,
.dependency-panel,
.canvas-panel {
  min-width: 0;
  min-height: 0;
}

.index-panel,
.dependency-panel {
  display: flex;
  flex-direction: column;
  background: var(--product-glass-control-background);
}

.index-panel {
  border-right: 1px solid var(--product-glass-border);
}

.dependency-panel {
  border-left: 1px solid var(--product-glass-border);
}

.panel-header,
.canvas-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex: 0 0 58px;
  min-width: 0;
  padding: 0 14px;
  border-bottom: 1px solid var(--product-glass-border);
}

.panel-header h2 {
  margin: 1px 0 0;
  color: #2a3941;
  font-size: 13px;
}

.panel-count {
  display: grid;
  min-width: 23px;
  height: 23px;
  padding: 0 5px;
  border-radius: 4px;
  color: #56636b;
  background: var(--product-glass-list-item-background);
  font-size: 10px;
  font-weight: 700;
  place-items: center;
}

.block-tree {
  flex: 1;
  min-height: 0;
  padding: 8px;
  overflow: auto;
}

.block-tree__item {
  display: grid;
  grid-template-columns: 16px minmax(0, 1fr) auto;
  align-items: center;
  width: 100%;
  min-height: 48px;
  margin: 1px 0;
  padding-top: 5px;
  padding-right: 8px;
  padding-bottom: 5px;
  border: 0;
  border-radius: 4px;
  color: #42515a;
  background: transparent;
  text-align: left;
  cursor: pointer;
}

.block-tree__item:hover {
  background: var(--product-glass-table-row-hover-background);
}

.block-tree__item--selected {
  color: #176c54;
  background: var(--product-glass-accent);
  box-shadow: inset 3px 0 #218162;
}

.block-tree__icon {
  font-size: 12px;
}

.block-tree__label {
  min-width: 0;
  padding: 0 7px;
}

.block-tree__label strong,
.block-tree__label small {
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.block-tree__label strong {
  font-size: 11px;
  font-weight: 600;
}

.block-tree__label small {
  margin-top: 2px;
  color: #90999e;
  font-family: Consolas, monospace;
  font-size: 9px;
}

.block-kind {
  color: #7c878d;
  font-size: 9px;
}

.index-panel__footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex: 0 0 44px;
  gap: 8px;
  padding: 0 12px;
  border-top: 1px solid var(--product-glass-border);
  color: #899399;
  font-size: 9px;
}

.index-panel__footer code {
  overflow: hidden;
  color: #4d5a61;
  font-size: 9px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.canvas-panel {
  display: flex;
  flex-direction: column;
  background: var(--product-glass-control-background);
}

.canvas-toolbar {
  background: var(--product-glass-panel-background);
}

.canvas-toolbar__selection,
.canvas-toolbar__version {
  display: flex;
  align-items: center;
  min-width: 0;
  gap: 8px;
}

.canvas-toolbar__selection strong {
  overflow: hidden;
  color: #33434b;
  font-size: 11px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.canvas-toolbar code,
.canvas-toolbar__version > span:first-child {
  color: #8a949a;
  font-family: Consolas, monospace;
  font-size: 9px;
}

.runtime-dot {
  width: 7px;
  height: 7px;
  flex: 0 0 auto;
  border-radius: 50%;
  background: #b2b9bd;
}

.runtime-dot--ready {
  background: #218162;
}

.version-state {
  padding: 3px 6px;
  border: 1px solid #b8d9cd;
  border-radius: 3px;
  color: #176b52;
  background: #eef8f4;
  font-size: 9px;
  font-weight: 600;
}

.version-state--history {
  border-color: #e1c681;
  color: #806019;
  background: #fff9e9;
}

.local-preview-state {
  padding: 3px 6px;
  border: 1px solid #e1c681;
  border-radius: 3px;
  color: #806019;
  background: #fff9e9;
  font-size: 9px;
  font-weight: 600;
}

.sandbox-shell {
  flex: 1;
  min-height: 0;
  padding: 14px;
}

.sandbox-shell :deep(.ai-html-sandbox-host),
.sandbox-shell :deep(.ai-html-sandbox-host__frame) {
  min-height: 100%;
  height: 100%;
}

.inspector-content {
  flex: 1;
  min-height: 0;
  padding: 0 13px 20px;
  overflow: auto;
}

.dependency-panel__empty {
  margin-top: 80px;
}

.inspector-section {
  padding: 15px 0;
  border-bottom: 1px solid #e4e8ea;
}

.inspector-section > header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 8px;
}

.inspector-section h3 {
  margin: 0;
  color: #41515a;
  font-size: 11px;
}

.inspector-section > header > span {
  color: #8c969b;
  font-size: 9px;
}

.node-list,
.dependency-list,
.interaction-list {
  display: grid;
  gap: 5px;
}

.node-list__item {
  display: grid;
  grid-template-columns: 15px minmax(0, 1fr);
  align-items: start;
  gap: 7px;
  width: 100%;
  min-height: 46px;
  padding: 7px 8px;
  border: 1px solid var(--product-glass-border);
  border-radius: 4px;
  color: #627078;
  background: var(--product-glass-table-row-background);
  text-align: left;
  cursor: pointer;
}

.node-list__item:hover,
.node-list__item--selected {
  border-color: #79ae9c;
  background: var(--product-glass-table-row-hover-background);
}

.node-list__item strong,
.node-list__item code {
  display: block;
}

.node-list__item strong {
  color: #45545c;
  font-size: 10px;
}

.node-list__item code {
  margin-top: 3px;
  overflow-wrap: anywhere;
  color: #899399;
  font-size: 8px;
  line-height: 1.4;
}

.dependency-list article,
.interaction-list article {
  padding: 8px;
  border-left: 2px solid #699b89;
  background: var(--product-glass-table-row-background);
}

.dependency-list strong,
.dependency-list > article > span,
.interaction-list strong,
.interaction-list span,
.interaction-list code {
  display: block;
}

.dependency-list strong,
.interaction-list strong {
  color: #40515a;
  font-family: Consolas, monospace;
  font-size: 9px;
}

.dependency-list > article > span,
.interaction-list span {
  margin-top: 2px;
  color: #8c969b;
  font-size: 8px;
}

.token-list {
  display: flex;
  flex-wrap: wrap;
  gap: 3px;
  margin-top: 6px;
}

.token-list code {
  padding: 2px 4px;
  border-radius: 2px;
  color: #655521;
  background: #f7f1df;
  font-size: 8px;
}

.interaction-list code {
  margin-top: 6px;
  overflow-wrap: anywhere;
  color: #738087;
  font-size: 8px;
}

.empty-state {
  display: block;
  padding: 8px 0;
  color: #a0a8ad;
  font-size: 9px;
}

.runtime-messages {
  display: grid;
  gap: 4px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.runtime-messages li {
  padding: 6px 7px;
  border-left: 2px solid #cb9935;
  color: #755b25;
  background: #fff9eb;
  font-size: 9px;
  line-height: 1.45;
}

@media (max-width: 1180px) {
  .edit-layout {
    grid-template-columns: 220px minmax(360px, 1fr) 270px;
  }
}

@media (max-width: 940px) {
  .edit-layout {
    grid-template-columns: 220px minmax(0, 1fr);
    height: auto;
    min-height: 0;
    overflow: visible;
  }

  .canvas-panel {
    min-height: 650px;
  }

  .dependency-panel {
    grid-column: 1 / -1;
    min-height: 320px;
    border-top: 1px solid var(--product-glass-border);
    border-left: 0;
  }
}

@media (max-width: 680px) {
  .edit-workspace__header {
    align-items: flex-start;
    flex-wrap: wrap;
  }

  .edit-workspace__actions {
    width: 100%;
  }

  .version-input {
    width: min(100%, 270px);
  }

  .edit-layout {
    grid-template-columns: minmax(0, 1fr);
  }

  .index-panel,
  .dependency-panel {
    border-right: 0;
    border-left: 0;
  }

  .index-panel {
    max-height: 340px;
    border-bottom: 1px solid var(--product-glass-border);
  }

  .canvas-panel {
    min-height: 560px;
  }

  .canvas-toolbar__version > span:first-child,
  .canvas-toolbar code {
    display: none;
  }

  .sandbox-shell {
    padding: 8px;
  }

  .dependency-panel {
    grid-column: auto;
  }
}
</style>
