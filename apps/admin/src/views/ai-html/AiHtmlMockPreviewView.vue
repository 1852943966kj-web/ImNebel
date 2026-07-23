<template>
  <main class="mock-preview" data-testid="ai-html-mock-preview">
    <header class="mock-preview__header">
      <div class="mock-preview__heading">
        <a-button
          type="text"
          aria-label="返回上一页"
          class="back-button"
          @click="router.back()"
        >
          <template #icon><ArrowLeftOutlined /></template>
        </a-button>
        <div>
          <div class="mock-preview__eyebrow">AI HTML / 模拟预览</div>
          <h1>{{ preview?.asset.assetName || "自由 HTML 仪表盘" }}</h1>
          <p v-if="preview">
            资产版本 v{{ preview.asset.assetVersionNo }} ·
            {{ preview.queries.length }} 个 queryId
          </p>
        </div>
      </div>
      <div class="mock-preview__actions">
        <span
          :class="['runtime-state', { 'runtime-state--ready': runtimeReady }]"
        >
          <span class="runtime-state__dot" />
          {{ runtimeReady ? "预览运行中" : "等待沙箱" }}
        </span>
        <a-button
          :loading="loading"
          data-testid="reload-mock-preview"
          @click="loadPreview"
        >
          <template #icon><ReloadOutlined /></template>
          重新加载
        </a-button>
      </div>
    </header>

    <section
      class="mock-gate"
      data-testid="mock-preview-gate"
      role="status"
      aria-live="polite"
    >
      <div class="mock-gate__icon"><ExperimentOutlined /></div>
      <div>
        <strong>模拟数据 · 不可发布</strong>
        <span
          >当前页面只使用语义字段类型生成稳定样例，不读取真实表或用户数据。</span
        >
      </div>
      <span class="mock-gate__badge">MOCK ONLY</span>
    </section>

    <a-alert
      v-if="pageError"
      type="error"
      show-icon
      :message="pageError"
      class="mock-preview__error"
    />

    <section v-else-if="loading" class="mock-preview__loading" aria-busy="true">
      <a-spin size="large" />
      <span>正在核验正式资产并准备模拟预览</span>
    </section>

    <div v-else-if="preview" class="mock-preview__workspace">
      <section class="mock-preview__canvas" aria-label="自由 HTML 模拟预览">
        <AiHtmlSandboxHost
          :key="sandboxRevision"
          :dashboard-id="preview.dashboard.dashboardId"
          :artifact-version="preview.asset.artifactVersion"
          :html="preview.document.html"
          :styles="preview.document.styles"
          :trusted-script="preview.document.trustedScript"
          :platform-script="platformRendererScript"
          :query-ids="queryIds"
          :query-resolver="resolveMockQuery"
          :query-timeout-ms="10_000"
          title="AI HTML 正式资产模拟数据预览"
          @ready="handleReady"
          @runtime-error="handleRuntimeError"
          @message-rejected="handleRejectedMessage"
          @host-error="handleHostError"
        />
      </section>

      <aside class="mock-preview__diagnostics" aria-label="模拟预览诊断">
        <section class="diagnostic-section">
          <h2><SafetyCertificateOutlined />数据边界</h2>
          <dl>
            <div>
              <dt>资产来源</dt>
              <dd>正式当前版本</dd>
            </div>
            <div>
              <dt>真实数据读取</dt>
              <dd class="safe">0 次</dd>
            </div>
            <div>
              <dt>稳定种子</dt>
              <dd class="safe">已启用</dd>
            </div>
            <div>
              <dt>发布状态</dt>
              <dd class="blocked">不可发布</dd>
            </div>
          </dl>
        </section>

        <section class="diagnostic-section">
          <h2><ApartmentOutlined />查询绑定</h2>
          <ol class="query-list" data-testid="mock-query-list">
            <li v-for="query in preview.queries" :key="query.queryId">
              <div>
                <strong>{{ query.queryId }}</strong>
                <span
                  >{{ query.fields.length }} 字段 · 最多
                  {{ query.generatedRowLimit }} 行样例</span
                >
              </div>
              <span
                :class="[
                  'query-state',
                  `query-state--${queryStates[query.queryId] || 'idle'}`,
                ]"
              >
                {{ queryStateLabel(queryStates[query.queryId]) }}
              </span>
            </li>
          </ol>
        </section>

        <section v-if="diagnosticMessages.length" class="diagnostic-section">
          <h2><WarningOutlined />运行诊断</h2>
          <ol class="diagnostic-messages" data-testid="mock-diagnostics">
            <li
              v-for="(message, index) in diagnosticMessages"
              :key="`${message}-${index}`"
            >
              {{ message }}
            </li>
          </ol>
        </section>
      </aside>
    </div>
  </main>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { useRoute, useRouter } from "vue-router";
import {
  ApartmentOutlined,
  ArrowLeftOutlined,
  ExperimentOutlined,
  ReloadOutlined,
  SafetyCertificateOutlined,
  WarningOutlined,
} from "@ant-design/icons-vue";
import type { AiHtmlRuntimeMessage } from "@sanqingqi/schemas";
import AiHtmlSandboxHost from "../../components/ai-html/AiHtmlSandboxHost.vue";
import {
  getAiHtmlMockPreview,
  queryAiHtmlMockPreview,
} from "../../services/aiHtmlAsset";
import type { AiHtmlMockPreviewDescriptor } from "../../types/ai-html-mock-preview";
import { buildAiHtmlMockRendererScript } from "@shared/aiHtmlMockRenderer";
import type { AiHtmlQueryResolver } from "@shared/aiHtmlQueryBridge";
import { ApiError } from "../../services/api";

type QueryState = "idle" | "loading" | "ready" | "error";

const route = useRoute();
const router = useRouter();
const preview = ref<AiHtmlMockPreviewDescriptor | null>(null);
const loading = ref(true);
const pageError = ref("");
const runtimeReady = ref(false);
const sandboxRevision = ref(1);
const queryStates = ref<Record<string, QueryState>>({});
const diagnosticMessages = ref<string[]>([]);
const assetId = computed(() => String(route.params.id || ""));
const queryIds = computed(
  () => preview.value?.queries.map((query) => query.queryId) ?? [],
);
const platformRendererScript = computed(() =>
  preview.value
    ? buildAiHtmlMockRendererScript(
        preview.value.blocks,
        preview.value.dashboard.refreshPolicy.mode === "manual"
          ? queryIds.value
          : [],
      )
    : "",
);

const resolveMockQuery: AiHtmlQueryResolver = async ({ queryId, payload }) => {
  queryStates.value = { ...queryStates.value, [queryId]: "loading" };
  try {
    const filters = Array.isArray(payload.filters)
      ? payload.filters
      : undefined;
    const result = await queryAiHtmlMockPreview(assetId.value, queryId, {
      ...(filters ? { filters } : {}),
    });
    if (
      result.queryId !== queryId ||
      result.asset.assetId !== preview.value?.asset.assetId ||
      result.asset.assetVersionId !== preview.value?.asset.assetVersionId
    ) {
      throw new TypeError("模拟查询结果与当前资产版本不一致");
    }
    queryStates.value = { ...queryStates.value, [queryId]: "ready" };
    result.diagnostics.warnings.forEach((warning) =>
      addDiagnostic(`${queryId}: ${warning}`),
    );
    return result;
  } catch (error) {
    queryStates.value = { ...queryStates.value, [queryId]: "error" };
    addDiagnostic(`${queryId}: ${errorMessage(error, "模拟查询失败")}`);
    throw error;
  }
};

async function loadPreview() {
  if (!/^[1-9][0-9]*$/.test(assetId.value)) {
    pageError.value = "资产 ID 无效，无法打开模拟预览";
    loading.value = false;
    return;
  }
  loading.value = true;
  pageError.value = "";
  runtimeReady.value = false;
  diagnosticMessages.value = [];
  try {
    const result = await getAiHtmlMockPreview(assetId.value);
    if (result.mode !== "mock" || result.publishable !== false) {
      throw new TypeError("服务端未返回受控模拟预览");
    }
    preview.value = result;
    queryStates.value = Object.fromEntries(
      result.queries.map((query) => [query.queryId, "idle" as QueryState]),
    );
    result.diagnostics.warnings.forEach(addDiagnostic);
    sandboxRevision.value += 1;
  } catch (error) {
    preview.value = null;
    pageError.value = errorMessage(error, "暂时无法加载模拟预览");
  } finally {
    loading.value = false;
  }
}

function handleReady() {
  runtimeReady.value = true;
}

function handleRuntimeError(message: AiHtmlRuntimeMessage) {
  addDiagnostic(`iframe: ${String(message.payload?.message || "运行时错误")}`);
}

function handleRejectedMessage() {
  addDiagnostic("宿主已拒绝一条不符合安全合同的 iframe 消息");
}

function handleHostError(message: string) {
  addDiagnostic(`宿主: ${message}`);
}

function addDiagnostic(message: string) {
  const safeMessage = String(message || "")
    .trim()
    .slice(0, 280);
  if (!safeMessage || diagnosticMessages.value.includes(safeMessage)) return;
  diagnosticMessages.value = [...diagnosticMessages.value, safeMessage].slice(
    -30,
  );
}

function queryStateLabel(state: QueryState | undefined) {
  if (state === "loading") return "生成中";
  if (state === "ready") return "已渲染";
  if (state === "error") return "失败";
  return "待请求";
}

function errorMessage(error: unknown, fallback: string) {
  if (error instanceof ApiError) {
    return `${error.code || fallback}${error.requestId ? ` · ${error.requestId}` : ""}`;
  }
  if (error instanceof Error && error.message)
    return error.message.slice(0, 240);
  return fallback;
}

onMounted(loadPreview);
</script>

<style scoped>
.mock-preview {
  min-width: 0;
  color: #1b2730;
}

.mock-preview__header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  min-height: 64px;
  margin-bottom: 14px;
}

.mock-preview__heading,
.mock-preview__actions {
  display: flex;
  align-items: center;
  gap: 10px;
}

.back-button {
  color: #52616c;
}

.mock-preview__eyebrow {
  margin-bottom: 3px;
  color: #75828b;
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.08em;
}

.mock-preview h1 {
  margin: 0;
  color: #1b2730;
  font-size: 20px;
  line-height: 1.25;
}

.mock-preview__heading p {
  margin: 3px 0 0;
  color: #8a949b;
  font-size: 11px;
}

.runtime-state {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  min-height: 32px;
  padding: 0 10px;
  border: 1px solid var(--product-glass-border);
  border-radius: 5px;
  color: #748089;
  background: var(--product-glass-control-background);
  font-size: 11px;
}

.runtime-state__dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #aab1b6;
}

.runtime-state--ready .runtime-state__dot {
  background: #13845d;
}

.mock-gate {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: center;
  gap: 12px;
  min-height: 58px;
  margin-bottom: 14px;
  padding: 10px 13px;
  border: 1px solid #e0c98a;
  border-left: 4px solid #c8901f;
  border-radius: 6px;
  color: #594716;
  background: var(--product-color-warning-soft);
}

.mock-gate__icon {
  display: grid;
  width: 30px;
  height: 30px;
  border-radius: 50%;
  color: #8b6513;
  background: #f6e7b9;
  place-items: center;
}

.mock-gate strong,
.mock-gate span {
  display: block;
}

.mock-gate strong {
  font-size: 13px;
}

.mock-gate span {
  margin-top: 2px;
  color: #7b682e;
  font-size: 11px;
}

.mock-gate__badge {
  margin: 0 !important;
  padding: 4px 7px;
  border: 1px solid #d9bd72;
  border-radius: 3px;
  color: #79580e !important;
  font-family: Consolas, monospace;
  font-size: 9px !important;
  font-weight: 700;
}

.mock-preview__error {
  margin-top: 16px;
}

.mock-preview__loading {
  display: grid;
  min-height: 480px;
  color: #7b878f;
  font-size: 12px;
  place-items: center;
  align-content: center;
  gap: 14px;
}

.mock-preview__workspace {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 260px;
  gap: 16px;
  min-height: 640px;
  background: var(--product-glass-panel-background);
}

.mock-preview__canvas {
  min-width: 0;
  height: min(760px, calc(100dvh - 218px));
  min-height: 560px;
}

.mock-preview__diagnostics {
  min-width: 0;
  max-height: min(760px, calc(100dvh - 218px));
  padding: 0 4px 20px 16px;
  overflow: auto;
  border-left: 1px solid var(--product-glass-border);
  background: var(--product-glass-panel-background);
}

.diagnostic-section + .diagnostic-section {
  margin-top: 24px;
}

.diagnostic-section h2 {
  display: flex;
  align-items: center;
  gap: 7px;
  height: 34px;
  margin: 0;
  color: #31414d;
  font-size: 13px;
}

.diagnostic-section dl {
  margin: 8px 0 0;
}

.diagnostic-section dl div {
  display: flex;
  align-items: center;
  justify-content: space-between;
  min-height: 36px;
  border-bottom: 1px solid #edf0f2;
}

.diagnostic-section dt,
.diagnostic-section dd {
  font-size: 11px;
}

.diagnostic-section dt {
  color: #727e87;
}

.diagnostic-section dd {
  margin: 0;
  color: #4d5b65;
  font-weight: 600;
}

.diagnostic-section dd.safe {
  color: #147c59;
}

.diagnostic-section dd.blocked {
  color: #a36f12;
}

.query-list,
.diagnostic-messages {
  display: grid;
  gap: 6px;
  margin: 8px 0 0;
  padding: 0;
  list-style: none;
}

.query-list li {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: center;
  gap: 8px;
  min-height: 48px;
  padding: 7px 8px;
  border: 1px solid var(--product-glass-border);
  border-radius: 5px;
  background: var(--product-glass-table-row-background);
}

.query-list li:hover {
  background: var(--product-glass-table-row-hover-background);
}

.query-list strong,
.query-list span {
  display: block;
}

.query-list strong {
  overflow: hidden;
  color: #3c4d58;
  font-family: Consolas, monospace;
  font-size: 10px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.query-list div > span {
  margin-top: 3px;
  color: #929ba1;
  font-size: 9px;
}

.query-state {
  padding: 3px 5px;
  border-radius: 3px;
  color: #7c878e;
  background: var(--product-glass-control-background);
  font-size: 9px !important;
  font-weight: 600;
}

.query-state--loading {
  color: #776118;
  background: #fcf5dc;
}

.query-state--ready {
  color: #146f50;
  background: #eaf5f1;
}

.query-state--error {
  color: #a3402d;
  background: #fff1ed;
}

.diagnostic-messages li {
  padding: 7px 8px;
  overflow-wrap: anywhere;
  border-left: 3px solid #d1a03f;
  color: #765b20;
  background: var(--product-color-warning-soft);
  font-size: 10px;
  line-height: 1.5;
}

@media (max-width: 1050px) {
  .mock-preview__workspace {
    grid-template-columns: 1fr;
  }

  .mock-preview__canvas {
    height: 680px;
  }

  .mock-preview__diagnostics {
    max-height: none;
    padding: 16px 0 0;
    border-top: 1px solid var(--product-glass-border);
    border-left: 0;
  }
}

@media (max-width: 700px) {
  .mock-preview__header {
    align-items: flex-start;
    gap: 12px;
  }

  .runtime-state {
    display: none;
  }

  .mock-gate {
    grid-template-columns: auto minmax(0, 1fr);
  }

  .mock-gate__badge {
    display: none !important;
  }

  .mock-preview__canvas {
    height: 720px;
    min-height: 500px;
  }
}
</style>
