<template>
  <div class="fields-view">
    <PageHeader title="字段治理" description="管理数据集字段，设置字段类型和可见性" />

    <a-card :bordered="false">
      <div class="toolbar product-filter-bar">
        <a-select
          v-model:value="selectedDatasetId"
          placeholder="选择数据集"
          style="width: 300px"
          @change="handleDatasetChange"
        >
          <a-select-option v-for="ds in datasetOptions" :key="ds.id" :value="ds.id">
            {{ ds.datasetName }}
          </a-select-option>
        </a-select>
        <a-select
          v-model:value="selectedTableName"
          placeholder="选择数据表/工作表"
          style="width: 240px"
          allow-clear
          :disabled="!selectedDatasetId || fieldTableOptions.length === 0"
        >
          <a-select-option v-for="table in fieldTableOptions" :key="table.value" :value="table.value">
            {{ table.label }}
          </a-select-option>
        </a-select>
      </div>

      <PageStatePanel :state="pageState" @retry="retryPage" @login="handleLogin">
        <a-tabs v-model:activeKey="activeTab">
          <a-tab-pane key="fields" tab="字段列表">
            <a-table
              class="product-table"
              :data-source="displayFieldList"
              :columns="fieldColumns"
              :loading="fieldsLoading"
              :pagination="false"
              row-key="id"
            >
              <template #bodyCell="{ column, record }">
                <template v-if="column.key === 'fieldType'">
                  <a-tag>{{ record.fieldType }}</a-tag>
                </template>
                <template v-if="column.key === 'isFilterable'">
                  {{ record.isFilterable ? '是' : '否' }}
                </template>
                <template v-if="column.key === 'isGroupable'">
                  {{ record.isGroupable ? '是' : '否' }}
                </template>
                <template v-if="column.key === 'isAggregatable'">
                  {{ record.isAggregatable ? '是' : '否' }}
                </template>
                <template v-if="column.key === 'isHidden'">
                  {{ record.isHidden ? '是' : '否' }}
                </template>
                <template v-if="column.key === 'action'">
                  <a-button type="link" size="small" @click="handleEditField(record)">编辑</a-button>
                </template>
              </template>
              <template #emptyText>
                <a-empty description="管理数据集字段，设置字段类型和可见性" />
              </template>
            </a-table>
          </a-tab-pane>
          <a-tab-pane key="mapping" tab="字段映射">
            <a-alert
              class="mapping-tip"
              type="info"
              show-icon
              message="字段映射用于把数据集字段对齐到公司标准字段字典；当前按数据集维护，字段名跨表重复时建议先在字段列表中统一业务字段编码。"
            />
            <a-table
              class="product-table"
              :data-source="mappingList"
              :columns="mappingColumns"
              :loading="mappingLoading"
              :pagination="false"
              row-key="id"
            >
              <template #bodyCell="{ column, record }">
                <template v-if="column.key === 'action'">
                  <a-popconfirm title="字段治理" @confirm="handleDeleteMapping(record)">
                    <a-button type="link" size="small" danger>删除</a-button>
                  </a-popconfirm>
                </template>
              </template>
              <template #emptyText>
                <a-empty description="管理数据集字段，设置字段类型和可见性" />
              </template>
            </a-table>
          </a-tab-pane>
        </a-tabs>
      </PageStatePanel>
    </a-card>

    <a-modal
      v-model:open="fieldEditVisible"
      :title="`编辑字段：${editFieldForm.businessFieldName || editFieldForm.physicalFieldName}`"
      :confirm-loading="fieldEditLoading"
      @ok="handleFieldEditOk"
      @cancel="fieldEditVisible = false"
    >
      <a-form :model="editFieldForm" layout="vertical">
        <a-form-item label="来源数据表/工作表">
          <a-input :value="editFieldForm.sourceTableName || '未指定表'" disabled />
        </a-form-item>
        <a-form-item label="物理字段名">
          <a-input :value="editFieldForm.physicalFieldName" disabled />
        </a-form-item>
        <a-form-item label="业务字段编码">
          <a-input v-model:value="editFieldForm.businessFieldCode" />
        </a-form-item>
        <a-form-item label="业务字段名称">
          <a-input v-model:value="editFieldForm.businessFieldName" />
        </a-form-item>
        <a-form-item label="字段类型">
          <a-select v-model:value="editFieldForm.fieldType">
            <a-select-option value="STRING">字符串</a-select-option>
            <a-select-option value="INTEGER">整数</a-select-option>
            <a-select-option value="DECIMAL">小数</a-select-option>
            <a-select-option value="DATE">日期</a-select-option>
            <a-select-option value="DATETIME">日期时间</a-select-option>
            <a-select-option value="BOOLEAN">布尔</a-select-option>
          </a-select>
        </a-form-item>
        <a-form-item label="允许作为筛选条件">
          <a-switch v-model:checked="editFieldForm.isFilterable" />
        </a-form-item>
        <a-form-item label="允许分组维度">
          <a-switch v-model:checked="editFieldForm.isGroupable" />
        </a-form-item>
        <a-form-item label="允许聚合计算">
          <a-switch v-model:checked="editFieldForm.isAggregatable" />
        </a-form-item>
        <a-form-item label="默认聚合方式" v-if="editFieldForm.isAggregatable">
          <a-select v-model:value="editFieldForm.defaultAggType" allow-clear>
            <a-select-option value="SUM">求和</a-select-option>
            <a-select-option value="AVG">平均值</a-select-option>
            <a-select-option value="COUNT">计数</a-select-option>
            <a-select-option value="MAX">最大值</a-select-option>
            <a-select-option value="MIN">最小值</a-select-option>
          </a-select>
        </a-form-item>
        <a-form-item v-if="isDateField(editFieldForm.fieldType)" label="日期显示格式">
          <a-select v-model:value="editFieldForm.displayFormat" allow-clear>
            <a-select-option value="YYYY-MM-DD">2026-01-31</a-select-option>
            <a-select-option value="YYYY/MM/DD">2026/01/31</a-select-option>
            <a-select-option value="YYYY年MM月DD日">2026年01月31日</a-select-option>
            <a-select-option value="YYYY-MM-DD HH:mm">2026-01-31 18:30</a-select-option>
          </a-select>
        </a-form-item>
        <a-form-item v-if="isNumberField(editFieldForm.fieldType)" label="数值显示格式">
          <a-select v-model:value="editFieldForm.numberFormat" allow-clear>
            <a-select-option value="0,0.00">1,234.56</a-select-option>
            <a-select-option value="0.00">1234.56</a-select-option>
            <a-select-option value="0,0">1,235</a-select-option>
            <a-select-option value="0.00%">12.34%</a-select-option>
          </a-select>
        </a-form-item>
        <a-form-item label="默认隐藏字段">
          <a-switch v-model:checked="editFieldForm.isHidden" />
        </a-form-item>
      </a-form>
    </a-modal>
  </div>
</template>

<script setup lang="ts">
import { ref, reactive, computed, onMounted } from 'vue';
import { useRouter } from 'vue-router';
import { message } from 'ant-design-vue';
import type { Dataset, DatasetField, FieldMapping, DatasetFieldUpdatePayload } from '@/types/data-center';
import {
  listDatasets,
  getDatasetFields,
  updateDatasetFields,
  getFieldMappings,
  updateFieldMappings,
} from '@/services/dataCenter';
import { defaultFieldFormat, defaultNumberFormat } from '@/utils/fieldFormat';
import PageHeader from '../components/PageHeader.vue';
import PageStatePanel from '@shared/components/PageStatePanel.vue';
import { resolvePageState } from '@shared/pageState';

const router = useRouter();
const selectedDatasetId = ref<string>(undefined as unknown as string);
const selectedTableName = ref<string | undefined>();
const datasetOptions = ref<Dataset[]>([]);
const activeTab = ref('fields');

const fieldList = ref<DatasetField[]>([]);
const fieldsLoading = ref(false);

const mappingList = ref<FieldMapping[]>([]);
const mappingLoading = ref(false);
const optionsLoading = ref(true);
const pageError = ref<unknown>();

/** 递增计数器，用于忽略过期请求的响应 */
let fieldFetchSeq = 0;

const fieldTableOptions = computed(() => {
  const tableNames = new Set<string>();
  let hasEmptyTable = false;
  fieldList.value.forEach((field) => {
    if (field.sourceTableName) tableNames.add(field.sourceTableName);
    else hasEmptyTable = true;
  });
  const options = Array.from(tableNames).sort().map((tableName) => ({ label: tableName, value: tableName }));
  if (hasEmptyTable) options.push({ label: '未指定表', value: '__NO_TABLE__' });
  return options;
});

const displayFieldList = computed(() => {
  if (!selectedTableName.value) return fieldList.value;
  if (selectedTableName.value === '__NO_TABLE__') {
    return fieldList.value.filter((field) => !field.sourceTableName);
  }
  return fieldList.value.filter((field) => field.sourceTableName === selectedTableName.value);
});

const pageState = computed(() => {
  const selected = Boolean(selectedDatasetId.value);
  const itemCount = activeTab.value === 'mapping' ? mappingList.value.length : displayFieldList.value.length;
  return resolvePageState({
    pending: optionsLoading.value || (selected && (fieldsLoading.value || mappingLoading.value)),
    authorized: Boolean(localStorage.getItem('accessToken')),
    error: pageError.value,
    itemCount: selected ? itemCount : 0,
    emptyTitle: selected ? '暂无可治理字段' : '请先选择数据集',
    emptyDescription: selected
      ? '当前数据集还没有可治理的字段，请先同步数据表结构'
      : '选择数据集后可维护字段类型、格式、可见性和标准字段映射',
  });
});

const fieldColumns = [
  { title: '数据表/工作表', dataIndex: 'sourceTableName', key: 'sourceTableName' },
  { title: '物理字段名', dataIndex: 'physicalFieldName', key: 'physicalFieldName' },
  { title: '业务字段编码', dataIndex: 'businessFieldCode', key: 'businessFieldCode' },
  { title: '业务字段名称', dataIndex: 'businessFieldName', key: 'businessFieldName' },
  { title: '字段类型', dataIndex: 'fieldType', key: 'fieldType' },
  { title: '可筛选', dataIndex: 'isFilterable', key: 'isFilterable' },
  { title: '可分组', dataIndex: 'isGroupable', key: 'isGroupable' },
  { title: '可聚合', dataIndex: 'isAggregatable', key: 'isAggregatable' },
  { title: '默认聚合', dataIndex: 'defaultAggType', key: 'defaultAggType' },
  { title: '日期格式', dataIndex: 'displayFormat', key: 'displayFormat' },
  { title: '数值格式', dataIndex: 'numberFormat', key: 'numberFormat' },
  { title: '隐藏', dataIndex: 'isHidden', key: 'isHidden' },
  { title: '操作', key: 'action' },
];

const mappingColumns = [
  { title: '物理字段名', dataIndex: 'physicalFieldName', key: 'physicalFieldName' },
  { title: '标准字段编码', dataIndex: 'standardFieldCode', key: 'standardFieldCode' },
  { title: '标准字段名称', dataIndex: 'standardFieldName', key: 'standardFieldName' },
  { title: '映射说明', dataIndex: 'mappingNote', key: 'mappingNote' },
  { title: '操作', key: 'action' },
];

const fieldEditVisible = ref(false);
const fieldEditLoading = ref(false);

const editFieldForm = reactive({
  id: '',
  sourceTableName: '',
  physicalFieldName: '',
  businessFieldCode: '',
  businessFieldName: '',
  fieldType: 'STRING',
  isFilterable: false,
  isGroupable: false,
  isAggregatable: false,
  defaultAggType: null as string | null,
  displayFormat: null as string | null,
  numberFormat: null as string | null,
  isHidden: false,
});

function isDateField(fieldType?: string | null) {
  return ['DATE', 'DATETIME', 'TIMESTAMP', 'TIME'].includes(String(fieldType || '').toUpperCase());
}

function isNumberField(fieldType?: string | null) {
  return ['INTEGER', 'INT', 'BIGINT', 'SMALLINT', 'DECIMAL', 'NUMERIC', 'FLOAT', 'DOUBLE', 'REAL', 'NUMBER'].includes(String(fieldType || '').toUpperCase());
}

async function fetchDatasets() {
  optionsLoading.value = true;
  pageError.value = undefined;
  try {
    const result = await listDatasets(undefined, undefined, 1, 100);
    datasetOptions.value = result.list;
  } catch (error) {
    pageError.value = error;
    message.error('操作失败');
  } finally {
    optionsLoading.value = false;
  }
}

async function handleDatasetChange() {
  if (!selectedDatasetId.value) return;
  const seq = ++fieldFetchSeq;
  fieldsLoading.value = true;
  mappingLoading.value = true;
  pageError.value = undefined;
  selectedTableName.value = undefined;
  fieldList.value = [];
  mappingList.value = [];
  try {
    const [fields, mappings] = await Promise.all([
      getDatasetFields(selectedDatasetId.value),
      getFieldMappings(selectedDatasetId.value),
    ]);
    // 如果在此期间用户又切换了数据集，则忽略本次结果
    if (seq !== fieldFetchSeq) return;
    fieldList.value = fields;
    mappingList.value = mappings;
  } catch (error) {
    if (seq !== fieldFetchSeq) return;
    pageError.value = error;
    message.error('操作失败');
  } finally {
    if (seq === fieldFetchSeq) {
      fieldsLoading.value = false;
      mappingLoading.value = false;
    }
  }
}

function retryPage() {
  if (selectedDatasetId.value) {
    void handleDatasetChange();
    return;
  }
  void fetchDatasets();
}

function handleLogin() {
  void router.push({ name: 'login' });
}

function handleEditField(record: DatasetField) {
  editFieldForm.id = record.id;
  editFieldForm.sourceTableName = record.sourceTableName ?? '';
  editFieldForm.physicalFieldName = record.physicalFieldName;
  editFieldForm.businessFieldCode = record.businessFieldCode;
  editFieldForm.businessFieldName = record.businessFieldName;
  editFieldForm.fieldType = record.fieldType;
  editFieldForm.isFilterable = record.isFilterable;
  editFieldForm.isGroupable = record.isGroupable;
  editFieldForm.isAggregatable = record.isAggregatable;
  editFieldForm.defaultAggType = record.defaultAggType;
  editFieldForm.displayFormat = record.displayFormat ?? defaultFieldFormat(record.fieldType);
  editFieldForm.numberFormat = record.numberFormat ?? defaultNumberFormat(record.fieldType);
  editFieldForm.isHidden = record.isHidden;
  fieldEditVisible.value = true;
}

async function handleFieldEditOk() {
  fieldEditLoading.value = true;
  try {
    const payload: DatasetFieldUpdatePayload = {
      fieldId: editFieldForm.id,
      businessFieldCode: editFieldForm.businessFieldCode,
      businessFieldName: editFieldForm.businessFieldName,
      fieldType: editFieldForm.fieldType,
      isFilterable: editFieldForm.isFilterable,
      isGroupable: editFieldForm.isGroupable,
      isAggregatable: editFieldForm.isAggregatable,
      defaultAggType: editFieldForm.defaultAggType,
      displayFormat: isDateField(editFieldForm.fieldType) ? editFieldForm.displayFormat : null,
      numberFormat: isNumberField(editFieldForm.fieldType) ? editFieldForm.numberFormat : null,
      isHidden: editFieldForm.isHidden,
    };
    await updateDatasetFields(selectedDatasetId.value, [payload]);
    message.success('操作成功');
    fieldEditVisible.value = false;
    handleDatasetChange();
  } catch (error) {
    message.error('操作失败');
  } finally {
    fieldEditLoading.value = false;
  }
}

async function handleDeleteMapping(record: FieldMapping) {
  try {
    const remainingMappings = mappingList.value.filter((m) => m.id !== record.id);
    const payloads = remainingMappings.map((m) => ({
      id: m.id,
      physicalFieldName: m.physicalFieldName,
      standardFieldCode: m.standardFieldCode,
      standardFieldName: m.standardFieldName,
      mappingNote: m.mappingNote ?? undefined,
    }));
    await updateFieldMappings(selectedDatasetId.value, payloads);
    message.success('操作成功');
    handleDatasetChange();
  } catch {
    message.error('操作失败');
  }
}

onMounted(() => {
  fetchDatasets();
});
</script>

<style scoped>
.toolbar {
  margin-bottom: 16px;
}

.fields-view {
  color: var(--product-text-primary);
}
</style>
