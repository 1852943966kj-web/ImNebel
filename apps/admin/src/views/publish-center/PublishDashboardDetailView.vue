<template>
  <div class="publish-config-view">
    <a-page-header
      title="发布配置"
      @back="() => router.push('/publish-center/dashboards')"
    />

    <div style="padding: 24px;">
      <a-card title="基本信息">
        <a-form :model="formState" layout="vertical">
          <a-row :gutter="24">
            <a-col :span="12">
              <a-form-item label="所属目录">
                <a-select v-model:value="formState.catalogId" placeholder="请选择" allow-clear>
                  <a-select-option v-for="item in catalogs" :key="item.id" :value="item.id">
                    {{ getOptionName(item, 'catalog') }}
                  </a-select-option>
                </a-select>
              </a-form-item>
            </a-col>
            <a-col :span="12">
              <a-form-item label="分类">
                <a-select v-model:value="formState.categoryId" placeholder="请选择" allow-clear>
                  <a-select-option v-for="item in categories" :key="item.id" :value="item.id">
                    {{ getOptionName(item, 'category') }}
                  </a-select-option>
                </a-select>
              </a-form-item>
            </a-col>
          </a-row>
        </a-form>
      </a-card>

      <a-card title="功能设置" style="margin-top: 16px;">
        <a-form :model="formState" layout="vertical">
          <a-form-item label="允许导出">
            <a-switch v-model:checked="formState.allowExport" />
          </a-form-item>
          <a-form-item label="继承数据权限">
            <a-switch v-model:checked="formState.inheritDataRule" />
          </a-form-item>
          <a-form-item label="允许跨部门">
            <a-switch v-model:checked="formState.allowCrossDept" />
          </a-form-item>
        </a-form>
      </a-card>

      <a-card title="访问权限" style="margin-top: 16px;">
        <a-form :model="formState" layout="vertical">
          <a-form-item label="授权角色">
            <a-select
              v-model:value="formState.roleIds"
              mode="multiple"
              placeholder="请选择"
            >
              <a-select-option v-for="item in roles" :key="item.id" :value="item.id">
                {{ getOptionName(item, 'role') }}
              </a-select-option>
            </a-select>
          </a-form-item>
          <a-form-item label="授权部门">
            <a-tree-select
              v-model:value="formState.deptIds"
              :tree-data="deptTreeData"
              multiple
              placeholder="请选择"
              style="width: 100%"
            />
          </a-form-item>
          <a-form-item label="授权用户">
            <a-select
              v-model:value="formState.userIds"
              mode="multiple"
              placeholder="请选择"
            >
              <a-select-option v-for="item in users" :key="item.id" :value="item.id">
                {{ getOptionName(item, 'user') }}
              </a-select-option>
            </a-select>
          </a-form-item>
        </a-form>
      </a-card>

      <a-card title="展示设置" style="margin-top: 16px;">
        <a-form :model="formState" layout="vertical">
          <a-form-item label="首页推荐">
            <a-switch v-model:checked="formState.isHomeRecommend" />
          </a-form-item>
          <a-form-item label="排序权重">
            <a-input-number v-model:value="formState.sortWeight" :min="0" :max="100" />
          </a-form-item>
        </a-form>
      </a-card>

      <div style="margin-top: 24px; text-align: center;">
        <a-space>
          <a-button type="primary" @click="handleSave">保存</a-button>
          <a-button type="primary" ghost @click="handlePublish">发布</a-button>
          <a-button danger @click="handleUnpublish">下线</a-button>
        </a-space>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, reactive, onMounted } from 'vue';
import { useRouter, useRoute } from 'vue-router';
import { message } from 'ant-design-vue';
import {
  getPublishCatalogs,
  getPublishCategories,
  getPublishRoles,
  getPublishDepartments,
  getPublishUsers,
  getDashboardPublishConfig,
  saveDashboardPublishConfig,
  publishDashboard,
  offlineDashboard,
} from '@/services/dashboardCenter';
import type { PublishConfigPayload } from '@/types/dashboard-center';

const router = useRouter();
const route = useRoute();
const dashboardId = route.params.id as string;

const loadingConfig = ref(false);
const optionLoadFailed = ref(false);
type OptionRecord = Record<string, any> & { id: string };

const catalogs = ref<OptionRecord[]>([]);
const categories = ref<OptionRecord[]>([]);
const roles = ref<OptionRecord[]>([]);
const departments = ref<OptionRecord[]>([]);
const users = ref<OptionRecord[]>([]);
const deptTreeData = ref<{ title: string; value: string; key: string }[]>([]);

interface FormState {
  catalogId: string;
  categoryId: string;
  allowExport: boolean;
  inheritDataRule: boolean;
  allowCrossDept: boolean;
  roleIds: string[];
  deptIds: string[];
  userIds: string[];
  isHomeRecommend: boolean;
  sortWeight: number;
}

const formState = reactive<FormState>({
  catalogId: undefined as unknown as string,
  categoryId: undefined as unknown as string,
  allowExport: true,
  inheritDataRule: true,
  allowCrossDept: false,
  roleIds: [],
  deptIds: [],
  userIds: [],
  isHomeRecommend: false,
  sortWeight: 0,
});

function normalizeList(result: any): OptionRecord[] {
  const raw = Array.isArray(result) ? result : (Array.isArray(result?.list) ? result.list : []);
  return raw.filter((item: any) => item && item.id).map((item: any) => ({ ...item, id: String(item.id) }));
}

function getOptionName(item: OptionRecord, type: string): string {
  if (type === 'catalog') return item.catalogName || item.name || item.catalogCode || item.id;
  if (type === 'category') return item.categoryName || item.name || item.categoryCode || item.id;
  if (type === 'role') return item.roleName || item.name || item.roleCode || item.id;
  if (type === 'dept') return item.deptName || item.name || item.deptCode || item.id;
  if (type === 'user') return item.username || item.name || item.userCode || item.id;
  return item.name || item.id;
}

async function fetchOptions() {
  optionLoadFailed.value = false;
  try {
    const [c, cat, r, d, u] = await Promise.all([
      getPublishCatalogs(),
      getPublishCategories(),
      getPublishRoles(),
      getPublishDepartments(),
      getPublishUsers(),
    ]);
    catalogs.value = normalizeList(c);
    categories.value = normalizeList(cat);
    roles.value = normalizeList(r);
    departments.value = normalizeList(d);
    users.value = normalizeList(u);
  } catch (error) {
    optionLoadFailed.value = true;
    message.error(errorMessage(error, '加载发布选项失败，请检查目录、分类、组织与账号接口'));
  }
  deptTreeData.value = departments.value.map((item) => ({
    title: getOptionName(item, 'dept'),
    value: item.id,
    key: item.id,
  }));
}

async function loadConfig() {
  loadingConfig.value = true;
  try {
    const config = await getDashboardPublishConfig(dashboardId);
    if (config) {
      formState.catalogId = config.catalogId;
      formState.categoryId = config.categoryId;
      formState.allowExport = config.allowExport;
      formState.inheritDataRule = config.inheritDataRule;
      formState.allowCrossDept = config.allowCrossDept;
      formState.roleIds = config.roleIds ?? [];
      formState.deptIds = config.deptIds ?? [];
      formState.userIds = config.userIds ?? [];
      formState.isHomeRecommend = config.isHomeRecommend;
      formState.sortWeight = config.sortWeight;
    }
  } catch (error) {
    message.error(errorMessage(error, '加载发布配置失败'));
  } finally {
    loadingConfig.value = false;
  }
}

async function handleSave() {
  if (optionLoadFailed.value) {
    message.error('发布选项加载失败，已阻止保存，避免把授权范围误保存为空');
    return;
  }
  loadingConfig.value = true;
  try {
    const payload: PublishConfigPayload = {
      catalogId: formState.catalogId,
      categoryId: formState.categoryId,
      allowExport: formState.allowExport,
      inheritDataRule: formState.inheritDataRule,
      allowCrossDept: formState.allowCrossDept,
      roleIds: formState.roleIds,
      deptIds: formState.deptIds,
      userIds: formState.userIds,
      isHomeRecommend: formState.isHomeRecommend,
      sortWeight: formState.sortWeight,
    };
    await saveDashboardPublishConfig(dashboardId, payload);
    message.success('操作成功');
  } catch (error) {
    message.error(errorMessage(error, '保存发布配置失败'));
  } finally {
    loadingConfig.value = false;
  }
}

async function handlePublish() {
  try {
    await publishDashboard(dashboardId);
    message.success('操作成功');
  } catch (error) {
    message.error(errorMessage(error, '发布失败'));
  }
}

async function handleUnpublish() {
  try {
    await offlineDashboard(dashboardId);
    message.success('操作成功');
  } catch (error) {
    message.error(errorMessage(error, '下线失败'));
  }
}

function errorMessage(error: unknown, fallback: string) {
  if (error instanceof Error && error.message) return error.message;
  return fallback;
}

onMounted(() => {
  fetchOptions();
  loadConfig();
});
</script>
