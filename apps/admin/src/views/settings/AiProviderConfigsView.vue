<template>
  <div class="provider-page">
    <div class="page-heading">
      <PageHeader
        title="AI API 配置"
        description="管理服务端 AI Provider。密钥仅可写入或轮换，平台不会回显。"
      />
      <a-button type="primary" @click="openCreate">
        <template #icon><PlusOutlined /></template>
        新增配置
      </a-button>
    </div>

    <section class="summary-grid" aria-label="AI Provider 状态概览">
      <article class="summary-card">
        <span>全部配置</span>
        <strong>{{ providers.length }}</strong>
        <small>OpenAI Compatible</small>
      </article>
      <article class="summary-card">
        <span>可调用</span>
        <strong>{{ callableCount }}</strong>
        <small>已启用且健康</small>
      </article>
      <article class="summary-card">
        <span>待处理</span>
        <strong>{{ attentionCount }}</strong>
        <small>未测试或测试失败</small>
      </article>
      <article class="summary-card summary-card--default">
        <span>默认 Provider</span>
        <strong class="summary-default-name">{{
          defaultProvider?.providerName || "未设置"
        }}</strong>
        <small>{{
          defaultProvider?.defaultModel || "生成任务需显式选择"
        }}</small>
      </article>
    </section>

    <a-card :bordered="false" class="provider-list-card">
      <div class="list-toolbar">
        <a-input-search
          v-model:value="keyword"
          allow-clear
          class="provider-search"
          placeholder="搜索配置名称、编码或模型"
          @search="applySearch"
          @change="handleKeywordChange"
        />
        <div class="toolbar-note">
          <SafetyCertificateOutlined />
          只有“启用 + 健康 + 活动密钥”的配置可用于生成
        </div>
      </div>

      <PageStatePanel
        :state="pageState"
        @action="handleEmptyAction"
        @retry="loadProviders"
        @login="goLogin"
      >
        <a-table
          :columns="columns"
          :data-source="filteredProviders"
          :pagination="{
            pageSize: 10,
            showSizeChanger: false,
            showTotal: (total: number) => `共 ${total} 条`,
          }"
          :scroll="{ x: 1120 }"
          row-key="id"
          size="middle"
        >
          <template #bodyCell="{ column, record }">
            <template v-if="column.key === 'provider'">
              <button
                class="provider-identity"
                type="button"
                :aria-label="`${record.providerName} 健康与审计`"
                @click="openDetails(record)"
              >
                <span class="provider-name-line">
                  <strong>{{ record.providerName }}</strong>
                  <a-tag v-if="record.isDefault" color="blue">默认</a-tag>
                </span>
                <small>{{ record.providerCode }}</small>
              </button>
            </template>
            <template v-else-if="column.key === 'endpoint'">
              <div class="endpoint-cell">
                <span>{{ displayHost(record.baseUrl) }}</span>
                <small>{{ record.apiPath }}</small>
              </div>
            </template>
            <template v-else-if="column.key === 'model'">
              <div class="model-cell">
                <span>{{ record.defaultModel }}</span>
                <small>{{
                  authTypeLabel(record.authType, record.authHeaderName)
                }}</small>
              </div>
            </template>
            <template v-else-if="column.key === 'secret'">
              <div class="secret-state">
                <KeyOutlined />
                <span>{{
                  record.hasSecret
                    ? `已配置 · v${record.secretVersionNo}`
                    : "未配置"
                }}</span>
              </div>
            </template>
            <template v-else-if="column.key === 'health'">
              <div class="status-stack">
                <a-tag :color="healthPresentation(record.healthStatus).color">
                  {{ healthPresentation(record.healthStatus).label }}
                </a-tag>
                <small v-if="record.lastHealthCheckedAt">
                  {{ formatLocalDateTime(record.lastHealthCheckedAt) }}
                  <template v-if="record.lastHealthLatencyMs !== null">
                    · {{ record.lastHealthLatencyMs }}ms
                  </template>
                </small>
                <small v-else>尚未测试</small>
              </div>
            </template>
            <template v-else-if="column.key === 'status'">
              <a-tag :color="record.status === 'active' ? 'green' : 'default'">
                {{ record.status === "active" ? "已启用" : "已停用" }}
              </a-tag>
            </template>
            <template v-else-if="column.key === 'action'">
              <a-space :size="4">
                <a-button
                  type="link"
                  size="small"
                  :loading="busyAction === `test:${record.id}`"
                  @click="runConnectionTest(record)"
                >
                  测试
                </a-button>
                <a-button type="link" size="small" @click="openEdit(record)"
                  >编辑</a-button
                >
                <a-dropdown trigger="click">
                  <a-button
                    type="text"
                    size="small"
                    :aria-label="`${record.providerName} 更多操作`"
                  >
                    <MoreOutlined />
                  </a-button>
                  <template #overlay>
                    <a-menu @click="handleRowAction($event.key, record)">
                      <a-menu-item
                        key="enable"
                        :disabled="
                          record.status === 'active' ||
                          record.healthStatus !== 'healthy'
                        "
                      >
                        启用
                      </a-menu-item>
                      <a-menu-item
                        key="disable"
                        :disabled="record.status !== 'active'"
                      >
                        停用
                      </a-menu-item>
                      <a-menu-item
                        key="default"
                        :disabled="record.isDefault || !isCallable(record)"
                      >
                        设为默认
                      </a-menu-item>
                      <a-menu-divider />
                      <a-menu-item key="rotate">轮换密钥</a-menu-item>
                      <a-menu-item key="copy">复制配置</a-menu-item>
                      <a-menu-item key="details">健康与审计</a-menu-item>
                      <a-menu-divider />
                      <a-menu-item
                        key="delete"
                        danger
                        :disabled="
                          record.status === 'active' || record.isDefault
                        "
                      >
                        删除
                      </a-menu-item>
                    </a-menu>
                  </template>
                </a-dropdown>
              </a-space>
            </template>
          </template>
        </a-table>
      </PageStatePanel>
    </a-card>

    <a-modal
      v-model:open="editorVisible"
      :title="editingProvider ? '编辑 AI API 配置' : '新增 AI API 配置'"
      :width="760"
      :confirm-loading="saving"
      ok-text="保存配置"
      cancel-text="取消"
      @ok="saveProvider"
      @cancel="closeEditor"
    >
      <a-alert
        v-if="editingProvider"
        type="info"
        show-icon
        class="modal-alert"
        :message="`API Key 已安全保存（当前版本 v${editingProvider.secretVersionNo ?? '-'}）`"
        description="编辑不会回显或覆盖密钥；如需更新，请使用“轮换密钥”。调用配置发生变化后需重新测试并启用。"
      />
      <a-form
        ref="editorFormRef"
        :model="editorForm"
        :rules="editorRules"
        layout="vertical"
      >
        <div class="form-section">
          <div class="form-section-title">基本信息</div>
          <div class="form-grid">
            <a-form-item label="配置编码" name="providerCode">
              <a-input
                v-model:value="editorForm.providerCode"
                :disabled="Boolean(editingProvider)"
                placeholder="例如 company_model"
              />
            </a-form-item>
            <a-form-item label="显示名称" name="providerName">
              <a-input
                v-model:value="editorForm.providerName"
                placeholder="例如 公司私有大模型"
              />
            </a-form-item>
          </div>
          <a-form-item label="说明" name="description">
            <a-textarea
              v-model:value="editorForm.description"
              :rows="2"
              :maxlength="512"
              show-count
              placeholder="用途、负责人或适用场景"
            />
          </a-form-item>
        </div>

        <div class="form-section">
          <div class="form-section-title">接口与认证</div>
          <a-form-item label="Base URL（仅 HTTPS）" name="baseUrl">
            <a-input
              v-model:value="editorForm.baseUrl"
              placeholder="https://api.example.com/v1"
            />
          </a-form-item>
          <div class="form-grid">
            <a-form-item label="API Path" name="apiPath">
              <a-input
                v-model:value="editorForm.apiPath"
                placeholder="/chat/completions"
              />
            </a-form-item>
            <a-form-item label="默认模型" name="defaultModel">
              <a-input
                v-model:value="editorForm.defaultModel"
                placeholder="模型标识"
              />
            </a-form-item>
          </div>
          <div class="form-grid">
            <a-form-item label="认证方式" name="authType">
              <a-select v-model:value="editorForm.authType">
                <a-select-option value="bearer"
                  >Authorization: Bearer</a-select-option
                >
                <a-select-option value="api_key_header"
                  >API Key Header</a-select-option
                >
              </a-select>
            </a-form-item>
            <a-form-item
              v-if="editorForm.authType === 'api_key_header'"
              label="密钥请求头"
              name="authHeaderName"
            >
              <a-select v-model:value="editorForm.authHeaderName">
                <a-select-option value="x-api-key">x-api-key</a-select-option>
                <a-select-option value="api-key">api-key</a-select-option>
              </a-select>
            </a-form-item>
            <a-form-item
              v-else-if="!editingProvider"
              label="API Key"
              name="apiKey"
            >
              <a-input-password
                v-model:value="editorForm.apiKey"
                autocomplete="new-password"
                placeholder="仅本次写入，不会回显"
              />
            </a-form-item>
          </div>
          <a-form-item
            v-if="!editingProvider && editorForm.authType === 'api_key_header'"
            label="API Key"
            name="apiKey"
          >
            <a-input-password
              v-model:value="editorForm.apiKey"
              autocomplete="new-password"
              placeholder="仅本次写入，不会回显"
            />
          </a-form-item>
          <div class="header-editor">
            <div class="header-editor-head">
              <div>
                <strong>受控自定义请求头</strong>
                <span
                  >不能配置 Authorization、Cookie、Token、API Key
                  等敏感请求头</span
                >
              </div>
              <a-button size="small" @click="addHeader">添加请求头</a-button>
            </div>
            <div v-if="editorForm.headers.length" class="header-rows">
              <div
                v-for="(header, index) in editorForm.headers"
                :key="header.id"
                class="header-row"
              >
                <a-input v-model:value="header.name" placeholder="请求头名称" />
                <a-input v-model:value="header.value" placeholder="请求头值" />
                <a-button
                  type="text"
                  danger
                  aria-label="删除请求头"
                  @click="removeHeader(index)"
                >
                  <DeleteOutlined />
                </a-button>
              </div>
            </div>
            <a-empty
              v-else
              :image="simpleImage"
              description="未配置自定义请求头"
            />
          </div>
        </div>

        <div class="form-section">
          <div class="form-section-title">生成参数与保护上限</div>
          <div class="limit-grid">
            <a-form-item label="Temperature" name="temperature">
              <a-input-number
                v-model:value="editorForm.temperature"
                :min="0"
                :max="2"
                :step="0.1"
              />
            </a-form-item>
            <a-form-item label="最大输出 Token" name="maxOutputTokens">
              <a-input-number
                v-model:value="editorForm.maxOutputTokens"
                :min="1"
                :max="65536"
              />
            </a-form-item>
            <a-form-item label="总超时（秒）" name="requestTimeoutSeconds">
              <a-input-number
                v-model:value="editorForm.requestTimeoutSeconds"
                :min="1"
                :max="120"
              />
            </a-form-item>
            <a-form-item label="最大响应（MiB）" name="maxResponseMiB">
              <a-input-number
                v-model:value="editorForm.maxResponseMiB"
                :min="1"
                :max="16"
              />
            </a-form-item>
            <a-form-item label="每分钟请求" name="requestsPerMinute">
              <a-input-number
                v-model:value="editorForm.requestsPerMinute"
                :min="1"
                :max="10000"
              />
            </a-form-item>
            <a-form-item label="最大并发" name="maxConcurrency">
              <a-input-number
                v-model:value="editorForm.maxConcurrency"
                :min="1"
                :max="100"
              />
            </a-form-item>
          </div>
        </div>
      </a-form>
    </a-modal>

    <a-modal
      v-model:open="copyVisible"
      title="复制 AI API 配置"
      :confirm-loading="secondarySaving"
      ok-text="创建副本"
      @ok="submitCopy"
    >
      <a-alert
        type="warning"
        show-icon
        class="modal-alert"
        message="为副本输入新的 API Key"
        description="平台不会复制或读取源配置的密钥。副本创建后保持停用和未测试。"
      />
      <a-form
        ref="copyFormRef"
        :model="copyForm"
        :rules="copyRules"
        layout="vertical"
      >
        <a-form-item label="配置编码" name="providerCode">
          <a-input
            v-model:value="copyForm.providerCode"
            placeholder="例如 company_model_copy"
          />
        </a-form-item>
        <a-form-item label="显示名称" name="providerName">
          <a-input v-model:value="copyForm.providerName" />
        </a-form-item>
        <a-form-item label="新 API Key" name="apiKey">
          <a-input-password
            v-model:value="copyForm.apiKey"
            autocomplete="new-password"
            placeholder="仅本次写入"
          />
        </a-form-item>
      </a-form>
    </a-modal>

    <a-modal
      v-model:open="rotateVisible"
      title="轮换 API Key"
      :confirm-loading="secondarySaving"
      ok-text="确认轮换"
      @ok="submitRotate"
    >
      <a-alert
        type="warning"
        show-icon
        class="modal-alert"
        message="轮换会立即退役旧密钥"
        description="配置将自动停用并重置为未测试。请在轮换后重新测试，再手动启用。"
      />
      <a-form
        ref="rotateFormRef"
        :model="rotateForm"
        :rules="rotateRules"
        layout="vertical"
      >
        <a-form-item label="新 API Key" name="apiKey">
          <a-input-password
            v-model:value="rotateForm.apiKey"
            autocomplete="new-password"
            placeholder="输入新密钥"
          />
        </a-form-item>
        <a-form-item label="再次确认" name="confirmation">
          <a-input-password
            v-model:value="rotateForm.confirmation"
            autocomplete="new-password"
            placeholder="再次输入新密钥"
          />
        </a-form-item>
      </a-form>
    </a-modal>

    <a-drawer
      v-model:open="detailsVisible"
      :title="
        detailsProvider
          ? `${detailsProvider.providerName} · 健康与审计`
          : '健康与审计'
      "
      :width="drawerWidth"
    >
      <a-descriptions v-if="detailsProvider" :column="1" size="small" bordered>
        <a-descriptions-item label="配置编码">{{
          detailsProvider.providerCode
        }}</a-descriptions-item>
        <a-descriptions-item label="模型">{{
          detailsProvider.defaultModel
        }}</a-descriptions-item>
        <a-descriptions-item label="状态">
          {{ detailsProvider.status === "active" ? "已启用" : "已停用" }} ·
          {{ healthPresentation(detailsProvider.healthStatus).label }}
        </a-descriptions-item>
        <a-descriptions-item label="密钥版本">
          {{
            detailsProvider.secretVersionNo
              ? `v${detailsProvider.secretVersionNo}`
              : "未配置"
          }}
        </a-descriptions-item>
        <a-descriptions-item label="配置版本">{{
          detailsProvider.configRevision
        }}</a-descriptions-item>
      </a-descriptions>
      <a-tabs v-model:activeKey="detailsTab" class="details-tabs">
        <a-tab-pane key="health" tab="健康记录">
          <a-spin :spinning="detailsLoading">
            <a-timeline v-if="healthLogs.length">
              <a-timeline-item
                v-for="log in healthLogs"
                :key="log.id"
                :color="log.healthStatus === 'healthy' ? 'green' : 'red'"
              >
                <div class="timeline-entry">
                  <strong>{{
                    log.healthStatus === "healthy" ? "连接成功" : "连接失败"
                  }}</strong>
                  <span
                    >{{ formatLocalDateTime(log.createdAt) }} ·
                    {{ log.latencyMs }}ms</span
                  >
                  <span v-if="log.errorCode">{{
                    errorCodeLabel(log.errorCode)
                  }}</span>
                  <span v-if="log.httpStatus">HTTP {{ log.httpStatus }}</span>
                </div>
              </a-timeline-item>
            </a-timeline>
            <a-empty v-else description="暂无健康检查记录" />
          </a-spin>
        </a-tab-pane>
        <a-tab-pane key="audit" tab="配置审计">
          <a-spin :spinning="detailsLoading">
            <a-timeline v-if="auditLogs.length">
              <a-timeline-item v-for="log in auditLogs" :key="log.id">
                <div class="timeline-entry">
                  <strong>{{ actionLabel(log.actionCode) }}</strong>
                  <span
                    >{{ formatLocalDateTime(log.createdAt) }} · 操作人
                    {{ log.operatorUserId }}</span
                  >
                  <span>{{
                    log.resultStatus === "success" ? "成功" : "失败"
                  }}</span>
                </div>
              </a-timeline-item>
            </a-timeline>
            <a-empty v-else description="暂无配置审计记录" />
          </a-spin>
        </a-tab-pane>
      </a-tabs>
    </a-drawer>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref } from "vue";
import { Empty, Modal, message } from "ant-design-vue";
import {
  DeleteOutlined,
  KeyOutlined,
  MoreOutlined,
  PlusOutlined,
  SafetyCertificateOutlined,
} from "@ant-design/icons-vue";
import { useRouter } from "vue-router";
import PageHeader from "../components/PageHeader.vue";
import PageStatePanel from "@shared/components/PageStatePanel.vue";
import { resolvePageState } from "@shared/pageState";
import { formatLocalDateTime } from "@/utils/fieldFormat";
import {
  copyAiProvider,
  createAiProvider,
  deleteAiProvider,
  listAiProviderAuditLogs,
  listAiProviderHealthLogs,
  listAiProviders,
  rotateAiProviderSecret,
  setAiProviderStatus,
  setDefaultAiProvider,
  testAiProvider,
  updateAiProvider,
} from "@/services/aiProvider";
import type {
  AiProviderAuditLog,
  AiProviderHealthLog,
  AiProviderHealthStatus,
  AiProviderRecord,
  SaveAiProviderPayload,
} from "@/types/ai-provider";

type HeaderRow = { id: number; name: string; value: string };
type ProviderEditorForm = {
  providerCode: string;
  providerName: string;
  description: string;
  baseUrl: string;
  apiPath: string;
  defaultModel: string;
  authType: "bearer" | "api_key_header";
  authHeaderName: "x-api-key" | "api-key";
  apiKey: string;
  headers: HeaderRow[];
  temperature: number;
  maxOutputTokens: number;
  requestTimeoutSeconds: number;
  maxResponseMiB: number;
  requestsPerMinute: number;
  maxConcurrency: number;
};

const router = useRouter();
const simpleImage = Empty.PRESENTED_IMAGE_SIMPLE;
const loading = ref(true);
const loadError = ref<unknown>();
const providers = ref<AiProviderRecord[]>([]);
const keyword = ref("");
const appliedKeyword = ref("");
const busyAction = ref("");
const editorVisible = ref(false);
const editingProvider = ref<AiProviderRecord | null>(null);
const saving = ref(false);
const editorFormRef = ref();
const copyVisible = ref(false);
const copySource = ref<AiProviderRecord | null>(null);
const copyFormRef = ref();
const rotateVisible = ref(false);
const rotateProvider = ref<AiProviderRecord | null>(null);
const rotateFormRef = ref();
const secondarySaving = ref(false);
const detailsVisible = ref(false);
const detailsProvider = ref<AiProviderRecord | null>(null);
const detailsTab = ref("health");
const detailsLoading = ref(false);
const healthLogs = ref<AiProviderHealthLog[]>([]);
const auditLogs = ref<AiProviderAuditLog[]>([]);
let headerSequence = 1;

const editorForm = reactive<ProviderEditorForm>(emptyEditor());
const copyForm = reactive({ providerCode: "", providerName: "", apiKey: "" });
const rotateForm = reactive({ apiKey: "", confirmation: "" });

const columns = [
  { title: "配置", key: "provider", width: 220, fixed: "left" as const },
  { title: "接口", key: "endpoint", width: 210 },
  { title: "模型 / 认证", key: "model", width: 190 },
  { title: "密钥", key: "secret", width: 130 },
  { title: "健康状态", key: "health", width: 210 },
  { title: "运行状态", key: "status", width: 100 },
  { title: "操作", key: "action", width: 150, fixed: "right" as const },
];

const editorRules = {
  providerCode: [
    { required: true, message: "请输入配置编码", trigger: "blur" },
    {
      pattern: /^[A-Za-z][A-Za-z0-9_-]{0,63}$/,
      message: "以字母开头，只能包含字母、数字、下划线和连字符",
      trigger: "blur",
    },
  ],
  providerName: [
    { required: true, message: "请输入显示名称", trigger: "blur" },
  ],
  baseUrl: [
    { required: true, message: "请输入 Base URL", trigger: "blur" },
    {
      pattern: /^https:\/\//i,
      message: "Base URL 必须使用 HTTPS",
      trigger: "blur",
    },
  ],
  apiPath: [
    { required: true, message: "请输入 API Path", trigger: "blur" },
    {
      pattern: /^\/(?!\/)/,
      message: "API Path 必须以单个 / 开头",
      trigger: "blur",
    },
  ],
  defaultModel: [
    { required: true, message: "请输入默认模型", trigger: "blur" },
  ],
  authType: [{ required: true, message: "请选择认证方式", trigger: "change" }],
  authHeaderName: [
    { required: true, message: "请选择密钥请求头", trigger: "change" },
  ],
  apiKey: [
    {
      validator: (_rule: unknown, value: string) =>
        editingProvider.value || value?.trim()
          ? Promise.resolve()
          : Promise.reject(new Error("请输入 API Key")),
      trigger: "blur",
    },
  ],
};

const copyRules = {
  providerCode: editorRules.providerCode,
  providerName: editorRules.providerName,
  apiKey: [
    { required: true, message: "请输入副本使用的新 API Key", trigger: "blur" },
  ],
};

const rotateRules = {
  apiKey: [{ required: true, message: "请输入新 API Key", trigger: "blur" }],
  confirmation: [
    { required: true, message: "请再次输入新 API Key", trigger: "blur" },
    {
      validator: (_rule: unknown, value: string) =>
        value === rotateForm.apiKey
          ? Promise.resolve()
          : Promise.reject(new Error("两次输入的 API Key 不一致")),
      trigger: "blur",
    },
  ],
};

const filteredProviders = computed(() => {
  const search = appliedKeyword.value.trim().toLowerCase();
  if (!search) return providers.value;
  return providers.value.filter((provider) =>
    `${provider.providerName}\u0000${provider.providerCode}\u0000${provider.defaultModel}`
      .toLowerCase()
      .includes(search),
  );
});

const callableCount = computed(() => providers.value.filter(isCallable).length);
const attentionCount = computed(
  () =>
    providers.value.filter((provider) => provider.healthStatus !== "healthy")
      .length,
);
const defaultProvider = computed(() =>
  providers.value.find((provider) => provider.isDefault),
);
const pageState = computed(() =>
  resolvePageState({
    pending: loading.value,
    authorized: Boolean(localStorage.getItem("accessToken")),
    error: loadError.value,
    itemCount: filteredProviders.value.length,
    hasActiveQuery: Boolean(appliedKeyword.value),
    emptyTitle: appliedKeyword.value ? "未找到匹配配置" : "暂无 AI API 配置",
    emptyDescription: appliedKeyword.value
      ? "请调整搜索条件"
      : "新增 Provider 后，先测试连接再启用",
    emptyActionLabel: appliedKeyword.value ? "清除搜索" : "新增配置",
  }),
);
const drawerWidth = computed(() =>
  typeof window !== "undefined" && window.innerWidth < 720 ? "100%" : 620,
);

async function loadProviders() {
  loading.value = true;
  loadError.value = undefined;
  try {
    providers.value = await listAiProviders();
  } catch (error) {
    loadError.value = error;
    message.error(errorMessage(error, "加载 AI API 配置失败"));
  } finally {
    loading.value = false;
  }
}

function emptyEditor(): ProviderEditorForm {
  return {
    providerCode: "",
    providerName: "",
    description: "",
    baseUrl: "",
    apiPath: "/chat/completions",
    defaultModel: "",
    authType: "bearer",
    authHeaderName: "x-api-key",
    apiKey: "",
    headers: [],
    temperature: 0.2,
    maxOutputTokens: 8192,
    requestTimeoutSeconds: 30,
    maxResponseMiB: 8,
    requestsPerMinute: 60,
    maxConcurrency: 4,
  };
}

function replaceEditorForm(value: ProviderEditorForm) {
  Object.assign(editorForm, value);
}

function openCreate() {
  editingProvider.value = null;
  replaceEditorForm(emptyEditor());
  editorVisible.value = true;
  queueMicrotask(() => editorFormRef.value?.clearValidate?.());
}

function openEdit(provider: AiProviderRecord) {
  editingProvider.value = provider;
  replaceEditorForm({
    providerCode: provider.providerCode,
    providerName: provider.providerName,
    description: provider.description || "",
    baseUrl: provider.baseUrl,
    apiPath: provider.apiPath,
    defaultModel: provider.defaultModel,
    authType: provider.authType,
    authHeaderName:
      provider.authHeaderName === "api-key" ? "api-key" : "x-api-key",
    apiKey: "",
    headers: Object.entries(provider.customHeaders).map(([name, value]) => ({
      id: headerSequence++,
      name,
      value,
    })),
    temperature: provider.temperature,
    maxOutputTokens: provider.maxOutputTokens,
    requestTimeoutSeconds: provider.requestTimeoutMs / 1000,
    maxResponseMiB: provider.maxResponseBytes / (1024 * 1024),
    requestsPerMinute: provider.requestsPerMinute,
    maxConcurrency: provider.maxConcurrency,
  });
  editorVisible.value = true;
  queueMicrotask(() => editorFormRef.value?.clearValidate?.());
}

function closeEditor() {
  editorVisible.value = false;
  editingProvider.value = null;
  editorForm.apiKey = "";
}

async function saveProvider() {
  try {
    await editorFormRef.value?.validate();
    const customHeaders = toCustomHeaders(editorForm.headers);
    saving.value = true;
    const payload: SaveAiProviderPayload = {
      providerCode: editorForm.providerCode.trim(),
      providerName: editorForm.providerName.trim(),
      description: editorForm.description.trim() || null,
      providerType: "openai_compatible",
      baseUrl: editorForm.baseUrl.trim(),
      apiPath: editorForm.apiPath.trim(),
      defaultModel: editorForm.defaultModel.trim(),
      authType: editorForm.authType,
      authHeaderName:
        editorForm.authType === "api_key_header"
          ? editorForm.authHeaderName
          : null,
      customHeaders,
      temperature: editorForm.temperature,
      maxOutputTokens: editorForm.maxOutputTokens,
      requestTimeoutMs: Math.round(editorForm.requestTimeoutSeconds * 1000),
      maxResponseBytes: Math.round(editorForm.maxResponseMiB * 1024 * 1024),
      requestsPerMinute: editorForm.requestsPerMinute,
      maxConcurrency: editorForm.maxConcurrency,
    };
    if (editingProvider.value) {
      const { providerCode: _providerCode, ...updatePayload } = payload;
      await updateAiProvider(editingProvider.value.id, updatePayload);
      message.success("配置已更新");
    } else {
      await createAiProvider({ ...payload, apiKey: editorForm.apiKey.trim() });
      message.success("配置已创建，请先测试连接");
    }
    closeEditor();
    await loadProviders();
  } catch (error) {
    if (isFormValidationError(error)) return;
    message.error(errorMessage(error, "保存配置失败"));
  } finally {
    saving.value = false;
  }
}

function addHeader() {
  editorForm.headers.push({ id: headerSequence++, name: "", value: "" });
}

function removeHeader(index: number) {
  editorForm.headers.splice(index, 1);
}

function toCustomHeaders(rows: HeaderRow[]): Record<string, string> {
  const headers: Record<string, string> = {};
  for (const row of rows) {
    const name = row.name.trim().toLowerCase();
    const value = row.value.trim();
    if (!name && !value) continue;
    if (!name || !value) throw new Error("自定义请求头名称和值必须同时填写");
    if (headers[name] !== undefined) throw new Error(`请求头 ${name} 重复`);
    headers[name] = value;
  }
  return headers;
}

function openCopy(provider: AiProviderRecord) {
  copySource.value = provider;
  copyForm.providerCode = `${provider.providerCode}_copy`;
  copyForm.providerName = `${provider.providerName} 副本`;
  copyForm.apiKey = "";
  copyVisible.value = true;
  queueMicrotask(() => copyFormRef.value?.clearValidate?.());
}

async function submitCopy() {
  if (!copySource.value) return;
  try {
    await copyFormRef.value?.validate();
    secondarySaving.value = true;
    await copyAiProvider(copySource.value.id, {
      providerCode: copyForm.providerCode.trim(),
      providerName: copyForm.providerName.trim(),
      apiKey: copyForm.apiKey.trim(),
    });
    copyForm.apiKey = "";
    copyVisible.value = false;
    message.success("配置副本已创建，请先测试连接");
    await loadProviders();
  } catch (error) {
    if (isFormValidationError(error)) return;
    message.error(errorMessage(error, "复制配置失败"));
  } finally {
    secondarySaving.value = false;
  }
}

function openRotate(provider: AiProviderRecord) {
  rotateProvider.value = provider;
  rotateForm.apiKey = "";
  rotateForm.confirmation = "";
  rotateVisible.value = true;
  queueMicrotask(() => rotateFormRef.value?.clearValidate?.());
}

async function submitRotate() {
  if (!rotateProvider.value) return;
  try {
    await rotateFormRef.value?.validate();
    secondarySaving.value = true;
    await rotateAiProviderSecret(
      rotateProvider.value.id,
      rotateForm.apiKey.trim(),
    );
    rotateForm.apiKey = "";
    rotateForm.confirmation = "";
    rotateVisible.value = false;
    message.success("密钥已轮换，请重新测试连接");
    await loadProviders();
  } catch (error) {
    if (isFormValidationError(error)) return;
    message.error(errorMessage(error, "轮换密钥失败"));
  } finally {
    secondarySaving.value = false;
  }
}

async function runConnectionTest(provider: AiProviderRecord) {
  busyAction.value = `test:${provider.id}`;
  message.loading({
    content: "正在从服务端测试连接…",
    key: "provider-test",
    duration: 0,
  });
  try {
    const result = await testAiProvider(provider.id);
    if (result.healthy) {
      message.success({
        content: `连接成功，耗时 ${result.latencyMs}ms。请确认后手动启用。`,
        key: "provider-test",
      });
    } else {
      message.error({
        content: `${errorCodeLabel(result.errorCode)}${result.httpStatus ? `（HTTP ${result.httpStatus}）` : ""}`,
        key: "provider-test",
      });
    }
    await loadProviders();
  } catch (error) {
    message.error({
      content: errorMessage(error, "连接测试失败"),
      key: "provider-test",
    });
  } finally {
    busyAction.value = "";
  }
}

async function handleRowAction(
  key: string | number,
  provider: AiProviderRecord,
) {
  const action = String(key);
  if (action === "copy") return openCopy(provider);
  if (action === "rotate") return openRotate(provider);
  if (action === "details") return openDetails(provider);
  if (action === "enable") return changeStatus(provider, "active");
  if (action === "disable") return confirmDisable(provider);
  if (action === "default") return makeDefault(provider);
  if (action === "delete") return confirmDelete(provider);
}

async function changeStatus(
  provider: AiProviderRecord,
  status: "active" | "inactive",
) {
  busyAction.value = `${status}:${provider.id}`;
  try {
    await setAiProviderStatus(provider.id, status);
    message.success(
      status === "active" ? "Provider 已启用" : "Provider 已停用",
    );
    await loadProviders();
  } catch (error) {
    message.error(
      errorMessage(error, status === "active" ? "启用失败" : "停用失败"),
    );
  } finally {
    busyAction.value = "";
  }
}

function confirmDisable(provider: AiProviderRecord) {
  Modal.confirm({
    title: `停用 ${provider.providerName}？`,
    content: provider.isDefault
      ? "该配置是当前默认 Provider。停用后将清除默认设置，新生成任务不能再使用它。"
      : "停用后，新生成任务不能再使用该配置。",
    okText: "确认停用",
    cancelText: "取消",
    onOk: () => changeStatus(provider, "inactive"),
  });
}

async function makeDefault(provider: AiProviderRecord) {
  try {
    await setDefaultAiProvider(provider.id);
    message.success(`${provider.providerName} 已设为默认 Provider`);
    await loadProviders();
  } catch (error) {
    message.error(errorMessage(error, "设置默认 Provider 失败"));
  }
}

function confirmDelete(provider: AiProviderRecord) {
  Modal.confirm({
    title: `删除 ${provider.providerName}？`,
    content: "配置、密钥版本、健康记录和用量记录将被删除。此操作不可恢复。",
    okText: "确认删除",
    okType: "danger",
    cancelText: "取消",
    onOk: async () => {
      try {
        await deleteAiProvider(provider.id);
        message.success("配置已删除");
        await loadProviders();
      } catch (error) {
        message.error(errorMessage(error, "删除配置失败"));
      }
    },
  });
}

async function openDetails(provider: AiProviderRecord) {
  detailsProvider.value = provider;
  detailsVisible.value = true;
  detailsLoading.value = true;
  try {
    [healthLogs.value, auditLogs.value] = await Promise.all([
      listAiProviderHealthLogs(provider.id),
      listAiProviderAuditLogs(provider.id),
    ]);
  } catch (error) {
    message.error(errorMessage(error, "加载健康与审计记录失败"));
  } finally {
    detailsLoading.value = false;
  }
}

function healthPresentation(status: AiProviderHealthStatus) {
  if (status === "healthy") return { label: "健康", color: "green" };
  if (status === "unhealthy") return { label: "测试失败", color: "red" };
  return { label: "未测试", color: "gold" };
}

function isCallable(provider: AiProviderRecord) {
  return (
    provider.status === "active" &&
    provider.healthStatus === "healthy" &&
    provider.hasSecret
  );
}

function displayHost(baseUrl: string) {
  try {
    const parsed = new URL(baseUrl);
    return `${parsed.hostname}${parsed.port ? `:${parsed.port}` : ""}${parsed.pathname === "/" ? "" : parsed.pathname}`;
  } catch {
    return baseUrl;
  }
}

function authTypeLabel(authType: string, headerName: string | null) {
  return authType === "bearer"
    ? "Bearer Token"
    : `Header · ${headerName || "-"}`;
}

function errorCodeLabel(code: string | null) {
  const labels: Record<string, string> = {
    AI_PROVIDER_DNS_TIMEOUT: "DNS 解析超时",
    AI_PROVIDER_DNS_RESOLUTION_FAILED: "DNS 解析失败",
    AI_PROVIDER_SSRF_TARGET_BLOCKED: "目标地址被安全策略阻止",
    AI_PROVIDER_TIMEOUT: "接口请求超时",
    AI_PROVIDER_REDIRECT_FORBIDDEN: "接口返回了不允许的重定向",
    AI_PROVIDER_AUTHENTICATION_FAILED: "认证失败，请检查 API Key",
    AI_PROVIDER_UPSTREAM_RATE_LIMITED: "接口触发限流",
    AI_PROVIDER_UPSTREAM_UNAVAILABLE: "接口服务暂时不可用",
    AI_PROVIDER_RESPONSE_TOO_LARGE: "接口响应超过上限",
    AI_PROVIDER_RESPONSE_INVALID: "接口返回格式不兼容",
    AI_PROVIDER_NETWORK_ERROR: "无法连接接口",
  };
  return code ? labels[code] || code : "连接测试失败";
}

function actionLabel(action: string) {
  const labels: Record<string, string> = {
    create: "创建配置",
    update: "更新配置",
    copy: "复制配置",
    delete: "删除配置",
    test_connection: "测试连接",
    rotate_secret: "轮换密钥",
    enable: "启用配置",
    disable: "停用配置",
    set_default: "设为默认",
  };
  return labels[action] || action;
}

function applySearch() {
  appliedKeyword.value = keyword.value.trim();
}

function handleKeywordChange() {
  if (!keyword.value) appliedKeyword.value = "";
}

function handleEmptyAction() {
  if (appliedKeyword.value) {
    keyword.value = "";
    appliedKeyword.value = "";
    return;
  }
  openCreate();
}

function goLogin() {
  void router.push("/login");
}

function isFormValidationError(error: unknown) {
  return Boolean(error && typeof error === "object" && "errorFields" in error);
}

function errorMessage(error: unknown, fallback: string) {
  return error instanceof Error && error.message ? error.message : fallback;
}

onMounted(loadProviders);
</script>

<style scoped>
.provider-page {
  max-width: 1440px;
  margin: 0 auto;
}

.page-heading,
.list-toolbar,
.header-editor-head,
.provider-name-line {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
}

.page-heading :deep(.page-header) {
  margin-bottom: 0;
}

.page-heading {
  margin-bottom: 18px;
}

.summary-grid {
  display: grid;
  margin-bottom: 16px;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 12px;
}

.summary-card {
  display: grid;
  min-height: 110px;
  padding: 16px 18px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius);
  background: var(--color-bg-card);
  gap: 4px;
}

.summary-card span,
.summary-card small,
.toolbar-note,
.endpoint-cell small,
.model-cell small,
.status-stack small,
.provider-identity small,
.header-editor-head span,
.timeline-entry span {
  color: var(--color-text-secondary);
  font-size: 12px;
}

.summary-card strong {
  color: var(--color-text);
  font-size: 26px;
  line-height: 1.2;
}

.summary-card--default {
  border-color: #dfe2ff;
  background: linear-gradient(135deg, #fff 0%, #f5f6ff 100%);
}

.summary-card .summary-default-name {
  overflow: hidden;
  font-size: 17px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.provider-list-card {
  margin-bottom: 0;
}

.list-toolbar {
  margin-bottom: 16px;
}

.provider-search {
  width: min(380px, 100%);
}

.toolbar-note {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.provider-identity {
  display: grid;
  width: 100%;
  padding: 0;
  border: 0;
  background: transparent;
  text-align: left;
  cursor: pointer;
  gap: 4px;
}

.provider-identity strong,
.endpoint-cell span,
.model-cell span {
  overflow: hidden;
  color: var(--color-text);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.provider-name-line {
  justify-content: flex-start;
  gap: 6px;
}

.endpoint-cell,
.model-cell,
.status-stack,
.timeline-entry {
  display: grid;
  min-width: 0;
  gap: 3px;
}

.secret-state {
  display: inline-flex;
  align-items: center;
  color: var(--color-text-secondary);
  font-size: 12px;
  gap: 6px;
}

.status-stack {
  justify-items: start;
}

.modal-alert {
  margin-bottom: 18px;
}

.form-section + .form-section {
  margin-top: 20px;
  padding-top: 20px;
  border-top: 1px solid var(--color-border);
}

.form-section-title {
  margin-bottom: 14px;
  color: var(--color-text);
  font-size: 14px;
  font-weight: 600;
}

.form-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 14px;
}

.limit-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12px;
}

.limit-grid :deep(.ant-input-number) {
  width: 100%;
}

.header-editor {
  padding: 12px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius);
  background: #fafbfc;
}

.header-editor-head > div {
  display: grid;
  gap: 2px;
}

.header-rows {
  display: grid;
  margin-top: 12px;
  gap: 8px;
}

.header-row {
  display: grid;
  grid-template-columns: minmax(140px, 0.8fr) minmax(200px, 1.2fr) 32px;
  gap: 8px;
}

.header-editor :deep(.ant-empty) {
  margin: 14px 0 2px;
}

.details-tabs {
  margin-top: 20px;
}

.timeline-entry strong {
  color: var(--color-text);
  font-weight: 600;
}

@media (max-width: 1100px) {
  .summary-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@media (max-width: 720px) {
  .provider-page {
    min-width: 0;
  }

  .page-heading,
  .list-toolbar {
    align-items: stretch;
    flex-direction: column;
  }

  .page-heading > .ant-btn,
  .provider-search {
    width: 100%;
  }

  .summary-grid {
    grid-template-columns: 1fr;
  }

  .summary-card {
    min-height: 92px;
  }

  .toolbar-note {
    align-items: flex-start;
  }

  .form-grid,
  .limit-grid {
    grid-template-columns: 1fr;
    gap: 0;
  }

  .header-row {
    grid-template-columns: 1fr 32px;
  }

  .header-row > :nth-child(2) {
    grid-column: 1 / -1;
    grid-row: 2;
  }

  .header-row > :nth-child(3) {
    grid-column: 2;
    grid-row: 1;
  }
}
</style>
