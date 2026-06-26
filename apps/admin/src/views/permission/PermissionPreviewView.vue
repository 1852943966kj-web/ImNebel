<template>
  <div class="permission-preview-view">
    <PageHeader title="权限预览" description="查看指定用户在指定看板上的权限效果" />

    <a-card :bordered="false">
      <div class="preview-form">
        <a-form layout="inline">
          <a-form-item label="选择用户">
            <a-select
              v-model:value="selectedUserId"
              placeholder="请选择用户"
              style="width: 200px"
            >
              <a-select-option v-for="u in userOptions" :key="u.id" :value="u.id">
                {{ u.username }}
              </a-select-option>
            </a-select>
          </a-form-item>
          <a-form-item label="选择看板">
            <a-select
              v-model:value="selectedDashboardId"
              placeholder="请选择看板（可选）"
              style="width: 200px"
              allow-clear
            >
              <a-select-option v-for="db in dashboardOptions" :key="db.id" :value="db.id">
                {{ db.dashboardName }}
              </a-select-option>
            </a-select>
          </a-form-item>
          <a-form-item>
            <a-button type="primary" :loading="previewLoading" @click="handlePreview">预览</a-button>
          </a-form-item>
        </a-form>
      </div>

      <a-empty v-if="!hasResult" description="请选择用户并点击预览" />

      <template v-if="hasResult">
        <a-row :gutter="16" style="margin-top: 16px;">
          <a-col :span="8">
            <a-card title="可查看板">
              <a-empty v-if="previewResult.dashboards.length === 0" description="无可查看板" />
              <a-list v-else size="small" :data-source="previewResult.dashboards">
                <template #renderItem="{ item }">
                  <a-list-item>{{ item }}</a-list-item>
                </template>
              </a-list>
            </a-card>
          </a-col>
          <a-col :span="8">
            <a-card title="权限预览结果">
              <a-empty v-if="previewResult.dataScopes.length === 0" description="无数据范围限制" />
              <a-list v-else size="small" :data-source="previewResult.dataScopes">
                <template #renderItem="{ item }">
                  <a-list-item>
                    <a-tag>{{ item.datasetName }}</a-tag>
                    {{ item.ruleDescription }}
                  </a-list-item>
                </template>
              </a-list>
            </a-card>
          </a-col>
          <a-col :span="8">
            <a-card title="可见字段">
              <a-empty v-if="previewResult.visibleFields.length === 0" description="无可查看字段" />
              <a-list v-else size="small" :data-source="previewResult.visibleFields">
                <template #renderItem="{ item }">
                  <a-list-item>
                    <a-tag>{{ item.datasetName }}</a-tag>
                    {{ item.fields.join(', ') }}
                  </a-list-item>
                </template>
              </a-list>
            </a-card>
          </a-col>
        </a-row>
      </template>
    </a-card>
  </div>
</template>

<script setup lang="ts">
import { ref, onMounted } from 'vue';
import { message } from 'ant-design-vue';
import { get } from '@/utils/request';
import { listDashboards } from '@/services/dashboardCenter';
import PageHeader from '../components/PageHeader.vue';

interface PreviewResult {
  dashboards: string[];
  dataScopes: { datasetName: string; ruleDescription: string }[];
  visibleFields: { datasetName: string; fields: string[] }[];
}

const selectedUserId = ref<string>(undefined as unknown as string);
const selectedDashboardId = ref<string | undefined>(undefined);
const previewLoading = ref(false);
const hasResult = ref(false);

const userOptions = ref<{ id: string; username: string }[]>([]);
const dashboardOptions = ref<{ id: string; dashboardName: string }[]>([]);

const previewResult = ref<PreviewResult>({
  dashboards: [],
  dataScopes: [],
  visibleFields: [],
});

async function fetchOptions() {
  try {
    const [usersResult, dashResult] = await Promise.all([
      get<{ id: string; username: string }[]>('/api/admin/users'),
      listDashboards(),
    ]);
    userOptions.value = usersResult;
    dashboardOptions.value = dashResult.list.map((d) => ({
      id: d.dashboardId,
      dashboardName: d.dashboardName,
    }));
  } catch (error) {
    message.error('操作失败');
  }
}

async function handlePreview() {
  if (!selectedUserId.value) {
    message.warning('请注意');
    return;
  }

  previewLoading.value = true;
  try {
    const params = new URLSearchParams({ userId: selectedUserId.value });
    if (selectedDashboardId.value) {
      params.set('dashboardId', selectedDashboardId.value);
    }
    previewResult.value = await get<PreviewResult>(`/api/admin/permission-preview?${params.toString()}`);
    hasResult.value = true;
  } catch (error) {
    message.error('操作失败');
  } finally {
    previewLoading.value = false;
  }
}

onMounted(() => {
  fetchOptions();
});
</script>

<style scoped>
.preview-form {
  margin-bottom: 16px;
}
</style>
