<template>
  <div class="semantic-models-page">
    <div class="page-title-row">
      <PageHeader title="语义模型" />
      <a-button type="primary" @click="openCreateModal">
        <template #icon><PlusOutlined /></template>
        新建模型
      </a-button>
    </div>

    <a-card :bordered="false" class="model-list-surface">
      <div class="list-toolbar">
        <a-input-search
          v-model:value="keyword"
          allow-clear
          placeholder="搜索模型名称或编码"
          class="model-search"
        />
        <div class="model-count">{{ filteredModels.length }} 个模型</div>
      </div>

      <PageStatePanel
        :state="pageState"
        @retry="loadModels"
        @login="goLogin"
        @action="openCreateModal"
      >
        <a-table
          row-key="id"
          :columns="columns"
          :data-source="filteredModels"
          :pagination="{ pageSize: 20, showSizeChanger: true }"
          :loading="loading"
        >
          <template #bodyCell="{ column, record }">
            <template v-if="column.key === 'model'">
              <button class="model-link" type="button" @click="openWorkbench(record)">
                <strong>{{ record.modelName }}</strong>
                <span>{{ record.modelCode }}</span>
              </button>
            </template>
            <template v-else-if="column.key === 'published'">
              <a-tag :color="record.currentPublishedVersionId ? 'green' : 'default'">
                {{ record.currentPublishedVersionId ? '已发布' : '未发布' }}
              </a-tag>
            </template>
            <template v-else-if="column.key === 'status'">
              <a-badge
                :status="record.status === 'active' ? 'success' : 'default'"
                :text="record.status === 'active' ? '正常' : record.status"
              />
            </template>
            <template v-else-if="column.key === 'updatedAt'">
              {{ formatLocalDateTime(record.updatedAt) }}
            </template>
            <template v-else-if="column.key === 'action'">
              <a-button type="link" size="small" @click="openWorkbench(record)">
                进入工作台
              </a-button>
            </template>
          </template>
        </a-table>
      </PageStatePanel>
    </a-card>

    <a-modal
      v-model:open="createVisible"
      title="新建语义模型"
      :confirm-loading="creating"
      ok-text="创建并进入工作台"
      @ok="createModel"
      @cancel="resetCreateForm"
    >
      <a-form ref="createFormRef" :model="createForm" :rules="createRules" layout="vertical">
        <a-form-item label="模型编码" name="modelCode">
          <a-input
            v-model:value="createForm.modelCode"
            :maxlength="64"
            placeholder="sales_model"
          />
        </a-form-item>
        <a-form-item label="模型名称" name="modelName">
          <a-input
            v-model:value="createForm.modelName"
            :maxlength="128"
            placeholder="销售经营模型"
          />
        </a-form-item>
        <a-form-item label="业务说明" name="description">
          <a-textarea
            v-model:value="createForm.description"
            :maxlength="512"
            :rows="3"
          />
        </a-form-item>
      </a-form>
    </a-modal>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue';
import { useRouter } from 'vue-router';
import { message } from 'ant-design-vue';
import { PlusOutlined } from '@ant-design/icons-vue';
import PageStatePanel from '@shared/components/PageStatePanel.vue';
import { resolvePageState } from '@shared/pageState';
import PageHeader from '../components/PageHeader.vue';
import { formatLocalDateTime } from '@/utils/fieldFormat';
import {
  createSemanticModel,
  listSemanticModels,
} from '@/services/semanticModel';
import type { SemanticModelRecord } from '@/types/semantic-model';

const router = useRouter();
const loading = ref(true);
const loadError = ref<unknown>();
const models = ref<SemanticModelRecord[]>([]);
const keyword = ref('');
const createVisible = ref(false);
const creating = ref(false);
const createFormRef = ref();
const createForm = reactive({
  modelCode: '',
  modelName: '',
  description: '',
});

const createRules = {
  modelCode: [
    { required: true, message: '请输入模型编码', trigger: 'blur' },
    {
      pattern: /^[A-Za-z][A-Za-z0-9_]*$/,
      message: '编码须以字母开头，只能包含字母、数字和下划线',
      trigger: 'blur',
    },
  ],
  modelName: [{ required: true, message: '请输入模型名称', trigger: 'blur' }],
};

const columns = [
  { title: '模型', key: 'model', width: 280 },
  { title: '发布状态', key: 'published', width: 120 },
  { title: '运行状态', key: 'status', width: 120 },
  { title: '业务说明', dataIndex: 'description', key: 'description', ellipsis: true },
  { title: '更新时间', key: 'updatedAt', width: 180 },
  { title: '操作', key: 'action', width: 130, fixed: 'right' as const },
];

const filteredModels = computed(() => {
  const search = keyword.value.trim().toLowerCase();
  if (!search) return models.value;
  return models.value.filter((model) =>
    `${model.modelName}\u0000${model.modelCode}`.toLowerCase().includes(search),
  );
});

const pageState = computed(() =>
  resolvePageState({
    pending: loading.value,
    authorized: Boolean(localStorage.getItem('accessToken')),
    error: loadError.value,
    itemCount: filteredModels.value.length,
    hasActiveQuery: keyword.value.trim().length > 0,
    emptyTitle: keyword.value.trim() ? '未找到匹配模型' : '暂无语义模型',
    emptyDescription: keyword.value.trim() ? '请调整搜索条件' : '',
    emptyActionLabel: keyword.value.trim() ? undefined : '新建模型',
  }),
);

async function loadModels() {
  loading.value = true;
  loadError.value = undefined;
  try {
    models.value = await listSemanticModels();
  } catch (error) {
    loadError.value = error;
    message.error(error instanceof Error ? error.message : '加载语义模型失败');
  } finally {
    loading.value = false;
  }
}

function openCreateModal() {
  createVisible.value = true;
}

function resetCreateForm() {
  createForm.modelCode = '';
  createForm.modelName = '';
  createForm.description = '';
  createFormRef.value?.clearValidate?.();
}

async function createModel() {
  try {
    await createFormRef.value?.validate();
    creating.value = true;
    const snapshot = await createSemanticModel({
      modelCode: createForm.modelCode.trim(),
      modelName: createForm.modelName.trim(),
      description: createForm.description.trim() || null,
    });
    createVisible.value = false;
    resetCreateForm();
    message.success('语义模型已创建');
    await router.push({
      name: 'SemanticModelWorkbench',
      params: { modelId: snapshot.model.id },
      query: { versionId: snapshot.version.id },
    });
  } catch (error) {
    if (error && typeof error === 'object' && 'errorFields' in error) return;
    message.error(error instanceof Error ? error.message : '创建语义模型失败');
  } finally {
    creating.value = false;
  }
}

function openWorkbench(model: SemanticModelRecord) {
  void router.push({
    name: 'SemanticModelWorkbench',
    params: { modelId: model.id },
  });
}

function goLogin() {
  void router.push('/login');
}

onMounted(loadModels);
</script>

<style scoped>
.semantic-models-page {
  max-width: 1320px;
  margin: 0 auto;
}

.page-title-row,
.list-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
}

.page-title-row :deep(.page-header) {
  margin-bottom: 0;
}

.page-title-row {
  margin-bottom: 18px;
}

.model-list-surface {
  border-radius: 6px;
}

.list-toolbar {
  margin-bottom: 16px;
}

.model-search {
  width: min(360px, 100%);
}

.model-count {
  color: var(--color-text-secondary);
  font-size: 13px;
}

.model-link {
  display: grid;
  gap: 2px;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--color-text);
  text-align: left;
  cursor: pointer;
}

.model-link strong {
  font-size: 14px;
  font-weight: 600;
}

.model-link span {
  color: var(--color-text-secondary);
  font-size: 12px;
}

@media (max-width: 720px) {
  .page-title-row,
  .list-toolbar {
    align-items: stretch;
    flex-direction: column;
  }

  .model-search {
    width: 100%;
  }
}
</style>
