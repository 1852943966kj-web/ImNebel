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
                <a-select v-model:value="formState.catalogId" placeholder="请选择">
                  <a-select-option value="catalog-1">销售分析</a-select-option>
                  <a-select-option value="catalog-2">财务分析</a-select-option>
                  <a-select-option value="catalog-3">运营分析</a-select-option>
                </a-select>
              </a-form-item>
            </a-col>
            <a-col :span="12">
              <a-form-item label="分类">
                <a-select v-model:value="formState.categoryId" placeholder="请选择">
                  <a-select-option value="cat-1">月度报表</a-select-option>
                  <a-select-option value="cat-2">季度报表</a-select-option>
                  <a-select-option value="cat-3">年度报表</a-select-option>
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
              <a-select-option value="role-1">超级管理员</a-select-option>
              <a-select-option value="role-2">管理员</a-select-option>
              <a-select-option value="role-3">部门经理</a-select-option>
              <a-select-option value="role-4">普通用户</a-select-option>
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
              <a-select-option value="user-1">张三</a-select-option>
              <a-select-option value="user-2">李四</a-select-option>
              <a-select-option value="user-3">王五</a-select-option>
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
  getDashboardPublishConfig,
  saveDashboardPublishConfig,
  publishDashboard,
  offlineDashboard,
} from '@/services/dashboardCenter';
import type { PublishOption, PublishSubjectOption, PublishConfigPayload } from '@/types/dashboard-center';

const router = useRouter();
const route = useRoute();
const dashboardId = route.params.id as string;

const loadingConfig = ref(false);
const catalogs = ref<PublishOption[]>([]);
const categories = ref<PublishSubjectOption[]>([]);
const roles = ref<PublishOption[]>([]);
const departments = ref<PublishOption[]>([]);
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

async function fetchOptions() {
  const safeFetch = async <T>(fn: () => Promise<T>, fallback: T): Promise<T> => {
    try { return await fn(); } catch { return fallback; }
  };
  const [c, cat, r, d] = await Promise.all([
    safeFetch(() => getPublishCatalogs(), [] as PublishOption[]),
    safeFetch(() => getPublishCategories(), [] as PublishSubjectOption[]),
    safeFetch(() => getPublishRoles(), [] as PublishOption[]),
    safeFetch(() => getPublishDepartments(), [] as PublishOption[]),
  ]);
  catalogs.value = c;
  categories.value = cat;
  roles.value = r;
  departments.value = d;
  deptTreeData.value = d.map((item) => ({
    title: item.name,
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
    console.error('加载发布配置失败', error);
  } finally {
    loadingConfig.value = false;
  }
}

async function handleSave() {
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
      status: 'DRAFT',
    };
    await saveDashboardPublishConfig(dashboardId, payload);
    message.success('操作成功');
  } catch (error) {
    message.error('保存发布配置失败');
  } finally {
    loadingConfig.value = false;
  }
}

async function handlePublish() {
  try {
    await publishDashboard(dashboardId);
    message.success('操作成功');
  } catch (error) {
    message.error('发布失败');
  }
}

async function handleUnpublish() {
  try {
    await offlineDashboard(dashboardId);
    message.success('操作成功');
  } catch (error) {
    message.error('下线失败');
  }
}

onMounted(() => {
  fetchOptions();
  loadConfig();
});
</script>
