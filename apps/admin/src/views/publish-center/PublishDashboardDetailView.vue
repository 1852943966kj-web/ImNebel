<template>
  <div class="publish-config-view">
    <PageHeader
      title="发布配置"
      description="配置门户目录、访问受众、数据权限和展示方式"
    >
      <template #actions>
        <a-button @click="router.push('/publish-center/dashboards')">
          <template #icon><ArrowLeftOutlined /></template>
          返回发布列表
        </a-button>
      </template>
    </PageHeader>

    <PageStatePanel :state="pageState" @retry="retryPage" @login="handleLogin">
      <div class="publish-config-content">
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
          <a-alert
            v-if="!hasConfiguredAudience"
            type="warning"
            show-icon
            message="至少配置一个访问受众，否则门户不可见"
            style="margin-bottom: 16px;"
          />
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

      <div class="publish-config-actions">
        <a-space>
          <a-button type="primary" @click="handleSave">保存</a-button>
          <a-popconfirm
            :title="buildDetailPublishConfirmTitle()"
            :description="buildDetailPublishConfirmDescription()"
            :disabled="detailPublishBlocked"
            @confirm="handlePublish"
          >
            <a-button type="primary" ghost :disabled="detailPublishBlocked">发布</a-button>
          </a-popconfirm>
          <a-button danger @click="handleUnpublish">下线</a-button>
        </a-space>
      </div>
      </div>
    </PageStatePanel>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, reactive, onMounted } from 'vue';
import { useRouter, useRoute } from 'vue-router';
import { ArrowLeftOutlined } from '@ant-design/icons-vue';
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
import PageHeader from '../components/PageHeader.vue';
import PageStatePanel from '@shared/components/PageStatePanel.vue';
import { resolvePageState } from '@shared/pageState';

const router = useRouter();
const route = useRoute();
const dashboardId = route.params.id as string;

const loadingConfig = ref(false);
const optionsLoading = ref(false);
const configLoadFailed = ref(false);
const optionLoadFailed = ref(false);
const configLoadError = ref<unknown>();
const optionLoadError = ref<unknown>();
const pageState = computed(() => resolvePageState({
  pending: loadingConfig.value || optionsLoading.value,
  authorized: Boolean(localStorage.getItem('accessToken')),
  error: configLoadError.value || optionLoadError.value,
  itemCount: 1,
  emptyTitle: '暂无发布配置',
  emptyDescription: '返回发布列表选择需要配置的看板',
}));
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
  status: string;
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
  status: 'draft',
  allowExport: true,
  inheritDataRule: true,
  allowCrossDept: false,
  roleIds: [],
  deptIds: [],
  userIds: [],
  isHomeRecommend: false,
  sortWeight: 0,
});

const hasConfiguredAudience = computed(() =>
  [...formState.roleIds, ...formState.deptIds, ...formState.userIds]
    .some((id) => Boolean(String(id || '').trim())),
);

const detailPublishBlocked = computed(() =>
  optionLoadFailed.value ||
  configLoadFailed.value ||
  loadingConfig.value ||
  !formState.catalogId ||
  !formState.categoryId ||
  !hasConfiguredAudience.value,
);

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

function getSelectedOptionName(options: OptionRecord[], id: string, type: string): string {
  const item = options.find((option) => option.id === String(id ?? ''));
  return item ? getOptionName(item, type) : '未配置';
}

async function fetchOptions() {
  optionsLoading.value = true;
  optionLoadFailed.value = false;
  optionLoadError.value = undefined;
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
    optionLoadError.value = error;
    message.error(errorMessage(error, '加载发布选项失败，请检查目录、分类、组织与账号接口'));
  } finally {
    optionsLoading.value = false;
  }
  deptTreeData.value = departments.value.map((item) => ({
    title: getOptionName(item, 'dept'),
    value: item.id,
    key: item.id,
  }));
}

async function loadConfig() {
  loadingConfig.value = true;
  configLoadFailed.value = false;
  configLoadError.value = undefined;
  try {
    const config = await getDashboardPublishConfig(dashboardId);
    if (config) {
      formState.catalogId = config.catalogId;
      formState.categoryId = config.categoryId;
      formState.allowExport = config.allowExport;
      formState.inheritDataRule = config.inheritDataRule;
      formState.allowCrossDept = config.allowCrossDept;
      formState.status = config.status || 'draft';
      formState.roleIds = config.roleIds ?? [];
      formState.deptIds = config.deptIds ?? [];
      formState.userIds = config.userIds ?? [];
      formState.isHomeRecommend = config.isHomeRecommend;
      formState.sortWeight = config.sortWeight;
    }
  } catch (error) {
    configLoadFailed.value = true;
    configLoadError.value = error;
    message.error(errorMessage(error, '加载发布配置失败'));
  } finally {
    loadingConfig.value = false;
  }
}

function retryPage() {
  void Promise.all([fetchOptions(), loadConfig()]);
}

function handleLogin() {
  void router.push({ name: 'login' });
}

async function handleSave() {
  if (optionLoadFailed.value) {
    message.error('发布选项加载失败，已阻止保存，避免把授权范围误保存为空');
    return;
  }
  if (formState.status === 'published' && !hasConfiguredAudience.value) {
    message.error('至少配置一个访问受众，否则门户不可见');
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
  if (detailPublishBlocked.value) {
    message.warning(hasConfiguredAudience.value
      ? '发布配置尚未加载完整，请先补齐目录、分类和授权选项'
      : '至少配置一个访问受众，否则门户不可见');
    return;
  }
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

function buildDetailPublishConfirmTitle() {
  return '发布看板';
}

function buildDetailPublishConfirmDescription() {
  const catalogName = getSelectedOptionName(catalogs.value, formState.catalogId, 'catalog');
  const categoryName = getSelectedOptionName(categories.value, formState.categoryId, 'category');
  const exportText = formState.allowExport ? '允许导出' : '禁止导出';
  const dataRuleText = formState.inheritDataRule ? '继承数据权限' : '不继承数据权限';
  return [
    `目录：${catalogName}`,
    `分类：${categoryName}`,
    `受众：角色 ${formState.roleIds.length} / 部门 ${formState.deptIds.length} / 用户 ${formState.userIds.length}`,
    `导出：${exportText}`,
    `数据权限：${dataRuleText}`,
    '发布动作：生成新的发布版本，并更新门户可见内容',
  ].join('\n');
}

function errorMessage(error: unknown, fallback: string) {
  if (error instanceof Error && error.message) return error.message;
  return fallback;
}

onMounted(() => {
  retryPage();
});
</script>

<style scoped>
.publish-config-view {
  color: var(--product-text-primary);
}

.publish-config-content {
  padding: 4px 0 24px;
}

.publish-config-actions {
  display: flex;
  justify-content: center;
  margin-top: 24px;
}
</style>
