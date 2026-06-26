<template>
  <div class="fields-view">
    <PageHeader title="字段治理" description="管理数据集字段，设置字段类型和可见性" />

    <a-card :bordered="false">
      <div class="toolbar">
        <a-select
          v-model:value="selectedDatasetId"
          placeholder="搜索"
          style="width: 300px"
          @change="handleDatasetChange"
        >
          <a-select-option v-for="ds in datasetOptions" :key="ds.id" :value="ds.id">
            {{ ds.datasetName }}
          </a-select-option>
        </a-select>
      </div>

      <a-empty v-if="!selectedDatasetId" description="管理数据集字段，设置字段类型和可见性" />

      <template v-else>
        <a-tabs v-model:activeKey="activeTab">
          <a-tab-pane key="fields" tab="字段列表">
            <a-table
              :data-source="fieldList"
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
            <a-table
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
      </template>
    </a-card>

    <a-modal
      v-model:visible="fieldEditVisible"
      title="字段治理"
      :confirm-loading="fieldEditLoading"
      @ok="handleFieldEditOk"
      @cancel="fieldEditVisible = false"
    >
      <a-form :model="editFieldForm" layout="vertical">
        <a-form-item label="描述">
          <a-input :value="editFieldForm.physicalFieldName" disabled />
        </a-form-item>
        <a-form-item label="描述">
          <a-input v-model:value="editFieldForm.businessFieldCode" />
        </a-form-item>
        <a-form-item label="描述">
          <a-input v-model:value="editFieldForm.businessFieldName" />
        </a-form-item>
        <a-form-item label="描述">
          <a-select v-model:value="editFieldForm.fieldType">
            <a-select-option value="STRING">字符串</a-select-option>
            <a-select-option value="INTEGER">整数</a-select-option>
            <a-select-option value="DECIMAL">小数</a-select-option>
            <a-select-option value="DATE">日期</a-select-option>
            <a-select-option value="DATETIME">日期时间</a-select-option>
            <a-select-option value="BOOLEAN">布尔</a-select-option>
          </a-select>
        </a-form-item>
        <a-form-item label="描述">
          <a-switch v-model:checked="editFieldForm.isFilterable" />
        </a-form-item>
        <a-form-item label="描述">
          <a-switch v-model:checked="editFieldForm.isGroupable" />
        </a-form-item>
        <a-form-item label="描述">
          <a-switch v-model:checked="editFieldForm.isAggregatable" />
        </a-form-item>
        <a-form-item label="描述" v-if="editFieldForm.isAggregatable">
          <a-select v-model:value="editFieldForm.defaultAggType" allow-clear>
            <a-select-option value="SUM">求和</a-select-option>
            <a-select-option value="AVG">平均值</a-select-option>
            <a-select-option value="COUNT">计数</a-select-option>
            <a-select-option value="MAX">最大值</a-select-option>
            <a-select-option value="MIN">最小值</a-select-option>
          </a-select>
        </a-form-item>
        <a-form-item label="描述">
          <a-switch v-model:checked="editFieldForm.isHidden" />
        </a-form-item>
      </a-form>
    </a-modal>
  </div>
</template>

<script setup lang="ts">
import { ref, reactive, onMounted } from 'vue';
import { message } from 'ant-design-vue';
import type { Dataset, DatasetField, FieldMapping, DatasetFieldUpdatePayload } from '@/types/data-center';
import {
  listDatasets,
  getDatasetFields,
  updateDatasetFields,
  getFieldMappings,
  updateFieldMappings,
} from '@/services/dataCenter';
import PageHeader from '../components/PageHeader.vue';

const selectedDatasetId = ref<string>(undefined as unknown as string);
const datasetOptions = ref<Dataset[]>([]);
const activeTab = ref('fields');

const fieldList = ref<DatasetField[]>([]);
const fieldsLoading = ref(false);

const mappingList = ref<FieldMapping[]>([]);
const mappingLoading = ref(false);

/** 递增计数器，用于忽略过期请求的响应 */
let fieldFetchSeq = 0;

const fieldColumns = [
  { title: '', dataIndex: 'physicalFieldName', key: 'physicalFieldName' },
  { title: '', dataIndex: 'businessFieldName', key: 'businessFieldName' },
  { title: '', dataIndex: 'fieldType', key: 'fieldType' },
  { title: '', dataIndex: 'isFilterable', key: 'isFilterable' },
  { title: '', dataIndex: 'isGroupable', key: 'isGroupable' },
  { title: '可聚合', dataIndex: 'isAggregatable', key: 'isAggregatable' },
  { title: '', dataIndex: 'defaultAggType', key: 'defaultAggType' },
  { title: '隐藏', dataIndex: 'isHidden', key: 'isHidden' },
  { title: '操作', key: 'action' },
];

const mappingColumns = [
  { title: '', dataIndex: 'physicalFieldName', key: 'physicalFieldName' },
  { title: '', dataIndex: 'standardFieldCode', key: 'standardFieldCode' },
  { title: '', dataIndex: 'standardFieldName', key: 'standardFieldName' },
  { title: '', dataIndex: 'mappingNote', key: 'mappingNote' },
  { title: '操作', key: 'action' },
];

const fieldEditVisible = ref(false);
const fieldEditLoading = ref(false);

const editFieldForm = reactive({
  id: '',
  physicalFieldName: '',
  businessFieldCode: '',
  businessFieldName: '',
  fieldType: 'STRING',
  isFilterable: false,
  isGroupable: false,
  isAggregatable: false,
  defaultAggType: null as string | null,
  isHidden: false,
});

async function fetchDatasets() {
  try {
    const result = await listDatasets(undefined, undefined, 1, 100);
    datasetOptions.value = result.list;
  } catch (error) {
    message.error('操作失败');
  }
}

async function handleDatasetChange() {
  if (!selectedDatasetId.value) return;
  const seq = ++fieldFetchSeq;
  fieldsLoading.value = true;
  mappingLoading.value = true;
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
    message.error('操作失败');
  } finally {
    if (seq === fieldFetchSeq) {
      fieldsLoading.value = false;
      mappingLoading.value = false;
    }
  }
}

function handleEditField(record: DatasetField) {
  editFieldForm.id = record.id;
  editFieldForm.physicalFieldName = record.physicalFieldName;
  editFieldForm.businessFieldCode = record.businessFieldCode;
  editFieldForm.businessFieldName = record.businessFieldName;
  editFieldForm.fieldType = record.fieldType;
  editFieldForm.isFilterable = record.isFilterable;
  editFieldForm.isGroupable = record.isGroupable;
  editFieldForm.isAggregatable = record.isAggregatable;
  editFieldForm.defaultAggType = record.defaultAggType;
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
</style>
