<template>
  <div class="ai-html-sandbox-host">
    <div v-if="hostError" class="ai-html-sandbox-host__error" role="alert">
      {{ hostError }}
    </div>
    <iframe
      v-else
      ref="frameElement"
      class="ai-html-sandbox-host__frame"
      data-testid="ai-html-sandbox-frame"
      sandbox="allow-scripts"
      referrerpolicy="no-referrer"
      :title="title"
      :srcdoc="srcdoc"
      @load="emit('loaded')"
      @error="handleFrameError"
    />
  </div>
</template>

<script setup lang="ts">
import { onMounted, onUnmounted, ref, watch } from "vue";
import {
  AI_HTML_RUNTIME_PROTOCOL_VERSION,
  AI_HTML_RUNTIME_SOURCE,
  parseAiHtmlRuntimeMessage,
  type AiHtmlRuntimeMessage,
  type AiHtmlRuntimeMessageType,
} from "@sanqingqi/schemas";
import {
  AI_HTML_SANDBOX_EXPECTED_ORIGIN,
  buildAiHtmlSandboxSrcdoc,
  sanitizeAiHtmlMarkup,
} from "@shared/aiHtmlSandbox";
import {
  AiHtmlQueryBridge,
  type AiHtmlQueryResolver,
} from "@shared/aiHtmlQueryBridge";

type RejectedMessage = {
  reason: "origin" | "contract" | "context" | "direction";
  details: string;
};

const props = withDefaults(
  defineProps<{
    dashboardId: string;
    artifactVersion: string;
    html: string;
    styles: string;
    trustedScript: string;
    platformScript?: string;
    title?: string;
    queryIds?: string[];
    queryResolver?: AiHtmlQueryResolver;
    queryTimeoutMs?: number;
  }>(),
  {
    title: "AI HTML 仪表盘预览",
    queryIds: () => [],
    queryTimeoutMs: 8_000,
    platformScript: "",
  },
);

const emit = defineEmits<{
  loaded: [];
  ready: [message: AiHtmlRuntimeMessage];
  runtimeError: [message: AiHtmlRuntimeMessage];
  runtimeMessage: [message: AiHtmlRuntimeMessage];
  messageRejected: [rejection: RejectedMessage];
  hostError: [message: string];
}>();

const frameElement = ref<HTMLIFrameElement | null>(null);
const srcdoc = ref("");
const hostError = ref("");
let queryBridge: AiHtmlQueryBridge | null = null;

const CHILD_TO_HOST_TYPES = new Set<AiHtmlRuntimeMessageType>([
  "BI_RUNTIME_READY",
  "BI_RUNTIME_ERROR",
  "BI_QUERY_REQUEST",
  "BI_QUERY_CANCEL",
  "BI_FILTER_CHANGED",
  "BI_REFRESH_REQUEST",
  "BI_BLOCK_SELECTED",
]);

function rebuildDocument() {
  try {
    resetQueryBridge();
    hostError.value = "";
    srcdoc.value = buildAiHtmlSandboxSrcdoc({
      dashboardId: props.dashboardId,
      artifactVersion: props.artifactVersion,
      parentOrigin: window.location.origin,
      html: sanitizeAiHtmlMarkup(props.html),
      styles: props.styles,
      trustedScript: props.trustedScript,
      platformScript: props.platformScript,
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "无法构建 AI HTML 沙箱文档";
    hostError.value = message;
    srcdoc.value = "";
    emit("hostError", message);
  }
}

function resetQueryBridge() {
  queryBridge?.dispose();
  queryBridge = null;
  queryBridge = new AiHtmlQueryBridge({
    dashboardId: props.dashboardId,
    artifactVersion: props.artifactVersion,
    allowedQueryIds: props.queryIds,
    timeoutMs: props.queryTimeoutMs,
    resolveQuery:
      props.queryResolver ||
      (() => {
        throw new Error("当前宿主未配置 query resolver");
      }),
    send: postRuntimeMessage,
  });
}

function postRuntimeMessage(message: AiHtmlRuntimeMessage) {
  const contentWindow = frameElement.value?.contentWindow;
  if (!contentWindow) return;
  // 不透明源无法使用精确 targetOrigin；窗口引用和消息上下文已由宿主固定。
  contentWindow.postMessage(message, "*");
}

function focusBlock(blockId: string) {
  if (!/^[A-Za-z][A-Za-z0-9_-]{0,127}$/.test(blockId)) return false;
  postRuntimeMessage({
    source: AI_HTML_RUNTIME_SOURCE,
    protocolVersion: AI_HTML_RUNTIME_PROTOCOL_VERSION,
    type: "BI_BLOCK_FOCUS",
    dashboardId: props.dashboardId,
    artifactVersion: props.artifactVersion,
    requestId: `focus_${Date.now()}`,
    blockId,
    payload: {},
  });
  return true;
}

function rejectMessage(reason: RejectedMessage["reason"], details: string) {
  emit("messageRejected", { reason, details });
}

function handleRuntimeMessage(event: MessageEvent<unknown>) {
  const contentWindow = frameElement.value?.contentWindow;
  if (!contentWindow || event.source !== contentWindow) return;

  if (event.origin !== AI_HTML_SANDBOX_EXPECTED_ORIGIN) {
    rejectMessage("origin", `不接受来源 ${event.origin || "(empty)"}`);
    return;
  }

  const parsed = parseAiHtmlRuntimeMessage(event.data);
  if (!parsed.ok) {
    rejectMessage(
      "contract",
      parsed.issues.map((issue) => `${issue.path}:${issue.code}`).join(", "),
    );
    return;
  }

  const message = parsed.value;
  if (
    message.dashboardId !== props.dashboardId ||
    message.artifactVersion !== props.artifactVersion
  ) {
    rejectMessage("context", "dashboardId 或 artifactVersion 与当前资产不一致");
    return;
  }
  if (!CHILD_TO_HOST_TYPES.has(message.type)) {
    rejectMessage("direction", `消息 ${message.type} 不允许由 iframe 发往宿主`);
    return;
  }

  emit("runtimeMessage", message);
  queryBridge?.handleMessage(message);
  if (message.type === "BI_RUNTIME_READY") emit("ready", message);
  if (message.type === "BI_RUNTIME_ERROR") emit("runtimeError", message);
}

function handleFrameError() {
  const message = "AI HTML iframe 加载失败";
  hostError.value = message;
  emit("hostError", message);
}

watch(
  () => [
    props.dashboardId,
    props.artifactVersion,
    props.html,
    props.styles,
    props.trustedScript,
    props.platformScript,
    props.queryIds.join("\u0000"),
    props.queryResolver,
    props.queryTimeoutMs,
  ],
  rebuildDocument,
  { immediate: true },
);

onMounted(() => window.addEventListener("message", handleRuntimeMessage));
onUnmounted(() => {
  queryBridge?.dispose();
  queryBridge = null;
  window.removeEventListener("message", handleRuntimeMessage);
});

defineExpose({ focusBlock });
</script>

<style scoped>
.ai-html-sandbox-host {
  width: 100%;
  min-width: 0;
  height: 100%;
  min-height: 360px;
  overflow: hidden;
  background: #fff;
  border: 1px solid #dfe3e8;
  border-radius: 6px;
}

.ai-html-sandbox-host__frame {
  display: block;
  width: 100%;
  height: 100%;
  min-height: 360px;
  border: 0;
  background: #fff;
}

.ai-html-sandbox-host__error {
  display: grid;
  min-height: 360px;
  padding: 24px;
  color: #b42318;
  background: #fff7f6;
  place-items: center;
  text-align: center;
}
</style>
