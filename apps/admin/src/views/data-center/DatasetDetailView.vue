<template>
  <div class="dataset-detail">
    <PageHeader
      :title="dataset?.datasetName || '数据集详情'"
      description="查看数据概览、样例数据、字段目录和质量检查结果"
    >
      <template #actions>
        <a-button @click="goBack"><ArrowLeftOutlined /> 返回数据中心</a-button>
        <a-tag v-if="dataset" :color="dataset.status === 'active' ? 'green' : 'default'">
          {{ dataset.status === 'active' ? '正常' : '草稿' }}
        </a-tag>
      </template>
    </PageHeader>

    <PageStatePanel :state="pageState" @retry="loadDatasetDetail" @login="handleLogin">
      <a-card :bordered="false" class="detail-card">
      <a-tabs v-model:activeKey="activeTab" size="large">
        <!-- Tab 1: 数据概览 -->
        <a-tab-pane key="overview" tab="数据概览">
          <a-spin :spinning="statsLoading">
            <div class="overview-grid">
              <!-- 基础统计 -->
              <a-row :gutter="16">
                <a-col :span="6">
                  <a-statistic title="数据表数" :value="stats.tableCount">
                    <template #prefix><TableOutlined /></template>
                  </a-statistic>
                </a-col>
                <a-col :span="6">
                  <a-statistic title="总行数" :value="stats.totalRows">
                    <template #prefix><FileTextOutlined /></template>
                  </a-statistic>
                </a-col>
                <a-col :span="6">
                  <a-statistic title="字段数" :value="stats.fieldCount">
                    <template #prefix><ApartmentOutlined /></template>
                  </a-statistic>
                </a-col>
                <a-col :span="6">
                  <a-statistic title="数据覆盖" :value="stats.rowCount" suffix="行">
                    <template #prefix><DatabaseOutlined /></template>
                  </a-statistic>
                </a-col>
              </a-row>

              <!-- 时间范围 -->
              <a-card v-if="stats.dateRange" title="数据时间范围" size="small" style="margin-top:16px">
                <a-tag v-for="(range, idx) in stats.dateRange" :key="idx" color="blue" style="margin:4px">
                  {{ range.field }}: {{ range.min }} ~ {{ range.max }}
                </a-tag>
              </a-card>

              <!-- 表清单 -->
              <a-card title="数据表清单" size="small" style="margin-top:16px">
                <a-table class="product-table" :data-source="stats.tables" :columns="tableColumns" :pagination="false" row-key="name" size="small">
                  <template #bodyCell="{ column, record }">
                    <template v-if="column.key === 'name'">
                      <TableOutlined class="table-name-icon" />
                      <a @click="activeTab='browse';selectedTableName=record.name">{{ record.name }}</a>
                    </template>
                  </template>
                </a-table>
              </a-card>
            </div>
          </a-spin>
        </a-tab-pane>

        <!-- Tab 2: 数据浏览 -->
        <a-tab-pane key="browse" tab="数据浏览">
          <div class="browse-toolbar product-filter-bar">
            <a-select v-model:value="selectedTableName" style="width:280px" placeholder="选择数据表" @change="loadBrowseData">
              <a-select-option v-for="t in browseTables" :key="t" :value="t">{{ t }}</a-select-option>
            </a-select>
            <a-input-search v-model:value="browseFilter" placeholder="搜索表格内容" style="width:240px;margin-left:12px" allow-clear @search="loadBrowseData" />
            <span class="browse-count">共 {{ browseTotal }} 行</span>
            <a-button size="small" @click="loadBrowseData" :loading="browseLoading" style="margin-left:8px">刷新</a-button>
          </div>
          <a-table
            class="product-table"
            :data-source="browseRows"
            :columns="browseColumns"
            :loading="browseLoading"
            :pagination="{ current: browsePage, pageSize: browsePageSize, total: browseTotal, showSizeChanger: true, showTotal: (t:number) => '共 ' + t + ' 行' }"
            :scroll="{ x: 'max-content', y: 500 }"
            row-key="__row_idx"
            size="small"
            @change="handleBrowsePageChange"
          >
            <template #bodyCell="{ column, record }">
              {{ formatBrowseCell(record[column.dataIndex as string], column.dataIndex as string) }}
            </template>
          </a-table>
        </a-tab-pane>

        <!-- Tab 3: 字段目录 -->
        <a-tab-pane key="fields" tab="字段目录">
          <a-spin :spinning="fieldsLoading">
            <a-table class="product-table" :data-source="fieldList" :columns="fieldColumns" :pagination="false" row-key="physicalFieldName" size="small">
              <template #bodyCell="{ column, record }">
                <template v-if="column.key === 'type'">
                  <a-tag :color="getFieldTypeColor(record.fieldType)">{{ record.fieldType }}</a-tag>
                </template>
                <template v-if="column.key === 'sample'">
                  <span class="sample-text">{{ record.sampleValue ?? '-' }}</span>
                </template>
                <template v-if="column.key === 'stats'">
                  <span v-if="record.nullCount !== undefined" class="stat-text">空:{{ record.nullCount }}</span>
                  <span v-if="record.uniqueCount !== undefined" class="stat-text">唯一:{{ record.uniqueCount }}</span>
                </template>
              </template>
            </a-table>
          </a-spin>
        </a-tab-pane>

        <!-- Tab 4: 数据质量 -->
        <a-tab-pane key="quality" tab="数据质量">
          <a-spin :spinning="qualityLoading">
            <a-empty v-if="qualityChecks.length === 0" description="暂无数据质量报告" />
            <div v-else>
              <a-card v-for="check in qualityChecks" :key="check.table" size="small" style="margin-bottom:12px" :title="check.table">
                <a-row :gutter="12">
                  <a-col :span="8" v-for="item in check.checks" :key="item.label">
                    <a-statistic :title="item.label" :value="item.value" :suffix="item.suffix" :value-style="{ color: item.status === 'warn' ? 'var(--product-color-warning)' : item.status === 'error' ? 'var(--product-color-danger)' : 'var(--product-color-positive)' }" />
                  </a-col>
                </a-row>
              </a-card>
            </div>
          </a-spin>
        </a-tab-pane>
      </a-tabs>
      </a-card>
    </PageStatePanel>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { message } from 'ant-design-vue'
import {
  ArrowLeftOutlined, DatabaseOutlined, TableOutlined, FileTextOutlined, ApartmentOutlined
} from '@ant-design/icons-vue'
import { getDataset, getDatasetPreview, getDatasetFields, queryDataset } from '@/services/dataCenter'
import type { Dataset, DatasetField, DatasetPreview } from '@/types/data-center'
import dayjs from 'dayjs'
import { formatFieldValue } from '@/utils/fieldFormat'
import PageHeader from '../components/PageHeader.vue'
import PageStatePanel from '@shared/components/PageStatePanel.vue'
import { resolvePageState } from '@shared/pageState'

const route = useRoute()
const router = useRouter()
const datasetId = computed(() => route.params.id as string)
const activeTab = ref('overview')
const dataset = ref<Dataset | null>(null)
const detailLoading = ref(true)
const detailError = ref<unknown>()
const pageState = computed(() => resolvePageState({
  pending: detailLoading.value,
  authorized: Boolean(localStorage.getItem('accessToken')),
  error: detailError.value,
  itemCount: dataset.value ? 1 : 0,
  emptyTitle: '未找到数据集',
  emptyDescription: '该数据集可能已删除，请返回数据中心重新选择',
}))

type DatasetDetailCache = {
  dataset?: Dataset | null
  fields?: DatasetField[]
  preview?: DatasetPreview
  browseRowsByTable: Record<string, Record<string, unknown>[]>
}

const datasetDetailCache = new Map<string, DatasetDetailCache>()

function getDetailCache(): DatasetDetailCache {
  const key = datasetId.value
  let cache = datasetDetailCache.get(key)
  if (!cache) {
    cache = { browseRowsByTable: {} }
    datasetDetailCache.set(key, cache)
  }
  return cache
}

// ---- Overview stats ----
const statsLoading = ref(false)
const stats = ref<{
  tableCount: number; totalRows: number; fieldCount: number; rowCount: number
  dateRange: { field: string; min: string; max: string }[]
  tables: { name: string; rowCount: number; fieldCount: number }[]
}>({ tableCount: 0, totalRows: 0, fieldCount: 0, rowCount: 0, dateRange: [], tables: [] })

const tableColumns = [
  { title: '表名', key: 'name', dataIndex: 'name' },
  { title: '行数', key: 'rowCount', dataIndex: 'rowCount', width: 120 },
  { title: '字段数', key: 'fieldCount', dataIndex: 'fieldCount', width: 100 },
]

// ---- Browse ----
const selectedTableName = ref('')
const browseTables = ref<string[]>([])
const browseRows = ref<Record<string,unknown>[]>([])
const browseColumns = ref<{ title: string; dataIndex: string; key: string; width?: number; ellipsis?: boolean }[]>([])
const browseTotal = ref(0)
const browsePage = ref(1)
const browsePageSize = ref(50)
const browseLoading = ref(false)
const browseFilter = ref('')
const allBrowseRows = ref<Record<string,unknown>[]>([])

// ---- Fields ----
const fieldsLoading = ref(false)
const fieldList = ref<(DatasetField & { sampleValue?: string; nullCount?: number; uniqueCount?: number })[]>([])

async function refreshDatasetFields() {
  const fields = await getDatasetFields(datasetId.value)
  getDetailCache().fields = fields
  return fields
}

async function getDatasetFieldsForDetail() {
  const cache = getDetailCache()
  if (cache.fields) return cache.fields
  return refreshDatasetFields()
}

function matchesBrowseField(field: DatasetField, key: string) {
  return field.physicalFieldName === key || field.businessFieldCode === key || field.businessFieldName === key
}

function resolveBrowseField(key: string): DatasetField | undefined {
  const candidates = fieldList.value.filter((field) => matchesBrowseField(field, key))
  return candidates.find((field) => field.sourceTableName === selectedTableName.value)
    ?? candidates.find((field) => !field.sourceTableName)
    ?? candidates[0]
}

const fieldColumns = [
  { title: '业务字段名', key: 'businessFieldName', dataIndex: 'businessFieldName', width: 150 },
  { title: '业务字段码', key: 'businessFieldCode', dataIndex: 'businessFieldCode', width: 150 },
  { title: '物理字段名', key: 'physicalFieldName', dataIndex: 'physicalFieldName', width: 150 },
  { title: '类型', key: 'type', dataIndex: 'fieldType', width: 90 },
  { title: '所属表', key: 'sourceTableName', dataIndex: 'sourceTableName', width: 180, ellipsis: true },
  { title: '样例值', key: 'sample', width: 150, ellipsis: true },
  { title: '统计', key: 'stats', width: 150 },
]

// ---- Quality ----
const qualityLoading = ref(false)
const qualityChecks = ref<{ table: string; checks: { label: string; value: number; suffix?: string; status: string }[] }[]>([])

function goBack() { router.push('/data-center') }

function handleLogin() { router.push({ name: 'login' }) }

function getFieldTypeColor(type: string) {
  const t = (type || '').toLowerCase()
  if (['number','int','float','double','decimal','bigint','integer','numeric'].includes(t)) return 'blue'
  if (['date','datetime','timestamp'].includes(t)) return 'purple'
  if (t === 'boolean') return 'orange'
  return 'default'
}

async function loadStats() {
  statsLoading.value = true
  try {
    const cache = getDetailCache()
    const preview = cache.preview ?? await getDatasetPreview(datasetId.value)
    cache.preview = preview
    const fields = await getDatasetFieldsForDetail()
    const tables = preview.tables || []
    
    // Per-table row counts
    const tableStats = []
    let totalRows = 0
    const dateFields: DatasetField[] = fields.filter(f => {
      const t = (f.fieldType || '').toLowerCase()
      return ['date','datetime','timestamp'].includes(t)
    })
    const dateRange: { field: string; min: string; max: string }[] = []
    
    for (const tableName of tables) {
      const tableFields = fields.filter(f => f.sourceTableName === tableName)
      // Get row count from preview
      let rowCount = 0
      try {
        rowCount = preview.tableRowCounts?.[tableName] ?? 0
      } catch { /* use 0 */ }
      totalRows += rowCount
      tableStats.push({ name: tableName, rowCount, fieldCount: tableFields.length })
    }
    
    // Check date ranges for date fields
    for (const df of dateFields.slice(0, 3)) {
      try {
        const qr = await queryDataset(datasetId.value, {
          tableName: df.sourceTableName || undefined,
          dimensions: [df.businessFieldCode || df.physicalFieldName],
          measures: [],
          limit: 10000,
        })
        const vals = (qr.rows || []).map((r: any) => r[df.businessFieldCode || df.physicalFieldName]).filter(Boolean).sort()
        if (vals.length > 0) {
          dateRange.push({
            field: df.businessFieldName || df.businessFieldCode || df.physicalFieldName,
            min: formatFieldValue(vals[0], { fieldType: 'DATE', displayFormat: 'YYYY-MM-DD' }),
            max: formatFieldValue(vals[vals.length - 1], { fieldType: 'DATE', displayFormat: 'YYYY-MM-DD' }),
          })
        }
      } catch { /* skip */ }
    }
    
    stats.value = {
      tableCount: tables.length,
      totalRows,
      fieldCount: fields.length,
      rowCount: totalRows,
      dateRange,
      tables: tableStats,
    }
  } catch (e: any) {
    message.error(e?.message || '加载统计失败')
  } finally {
    statsLoading.value = false
  }
}

async function loadBrowseData() {
  if (!selectedTableName.value) {
    browseRows.value = []
    browseTotal.value = 0
    browseColumns.value = []
    return
  }
  browseLoading.value = true
  try {
    const cache = getDetailCache()
    const cachedRows = cache.browseRowsByTable[selectedTableName.value]
    if (cachedRows) {
      allBrowseRows.value = cachedRows
      browseTotal.value = cachedRows.length
      updateBrowseColumns(cachedRows)
      applyBrowseFilter()
      return
    }
    const qr = await queryDataset(datasetId.value, {
      tableName: selectedTableName.value,
      dimensions: [],
      measures: [],
      limit: 10000,
    })
    allBrowseRows.value = qr.rows || []
    cache.browseRowsByTable[selectedTableName.value] = allBrowseRows.value
    browseTotal.value = qr.total || allBrowseRows.value.length
    updateBrowseColumns(allBrowseRows.value)
    applyBrowseFilter()
  } catch (e: any) {
    message.error(e?.message || '加载数据失败')
  } finally {
    browseLoading.value = false
  }
}

function updateBrowseColumns(rows: Record<string, unknown>[]) {
  if (rows.length === 0) {
    browseColumns.value = []
    return
  }
  const firstRow = rows[0]
  browseColumns.value = Object.keys(firstRow).map(k => ({
    title: k, dataIndex: k, key: k, width: 140, ellipsis: true
  }))
}

function applyBrowseFilter() {
  let rows = allBrowseRows.value
  if (browseFilter.value) {
    const kw = browseFilter.value.toLowerCase()
    rows = rows.filter(r => Object.values(r).some(v => String(v || '').toLowerCase().includes(kw)))
    browseTotal.value = rows.length
  } else {
    browseTotal.value = allBrowseRows.value.length
  }
  // Paginate
  const start = (browsePage.value - 1) * browsePageSize.value
  browseRows.value = rows.slice(start, start + browsePageSize.value)
}

function handleBrowsePageChange(pag: { current: number; pageSize: number }) {
  browsePage.value = pag.current
  browsePageSize.value = pag.pageSize
  applyBrowseFilter()
}

function formatBrowseCell(value: unknown, key: string): string {
  return formatFieldValue(value, resolveBrowseField(key))
}

async function loadFields() {
  fieldsLoading.value = true
  try {
    const fields = await refreshDatasetFields()
    fieldList.value = fields.map(f => ({ ...f, sampleValue: undefined, nullCount: undefined, uniqueCount: undefined }))
  } catch { /* ignore */ }
  finally { fieldsLoading.value = false }
}

async function loadQuality() {
  qualityLoading.value = true
  try {
    const preview = await getDatasetPreview(datasetId.value)
    const tables = preview.tables || []
    const checks: typeof qualityChecks.value = []
    
    for (const tableName of tables.slice(0, 5)) {
      const qr = await queryDataset(datasetId.value, {
        tableName,
        dimensions: [],
        measures: [],
        limit: 10000,
      })
      const rows = qr.rows || []
      const cols = rows.length > 0 ? Object.keys(rows[0]) : []
      
      // Null check per column
      let totalNulls = 0
      let totalCells = rows.length * cols.length
      for (const row of rows) {
        for (const col of cols) {
          if (row[col] === null || row[col] === undefined || row[col] === '') totalNulls++
        }
      }
      const nullPct = totalCells > 0 ? Math.round(totalNulls / totalCells * 100) : 0
      
      // Duplicate check
      const seen = new Set<string>()
      let dupCount = 0
      for (const row of rows) {
        const key = JSON.stringify(row)
        if (seen.has(key)) dupCount++
        else seen.add(key)
      }
      
      checks.push({
        table: tableName,
        checks: [
          { label: '总行数', value: rows.length, suffix: '行', status: 'ok' },
          { label: '空值率', value: nullPct, suffix: '%', status: nullPct > 10 ? 'warn' : 'ok' },
          { label: '重复行', value: dupCount, suffix: '行', status: dupCount > 0 ? 'warn' : 'ok' },
        ]
      })
    }
    qualityChecks.value = checks
  } catch { /* ignore */ }
  finally { qualityLoading.value = false }
}

async function loadDatasetDetail() {
  detailLoading.value = true
  detailError.value = undefined
  try {
    const cache = getDetailCache()
    dataset.value = cache.dataset ?? await getDataset(datasetId.value)
    cache.dataset = dataset.value
  } catch (error) {
    detailError.value = error
    detailLoading.value = false
    return
  }
  
  await loadFields()
  await loadStats()
  
  // Also set up browse tables
  try {
    const cache = getDetailCache()
    const preview = cache.preview ?? await getDatasetPreview(datasetId.value)
    cache.preview = preview
    browseTables.value = preview.tables || []
    if (browseTables.value.length > 0 && !selectedTableName.value) {
      selectedTableName.value = browseTables.value[0]
      await loadBrowseData()
    }
  } catch { /* overview remains available */ }
  finally { detailLoading.value = false }
}

onMounted(() => {
  void loadDatasetDetail()
})

// Watch filter changes
watch(browseFilter, () => {
  browsePage.value = 1
  applyBrowseFilter()
})
</script>

<style scoped>
.dataset-detail { max-width: 1400px; margin: 0 auto; padding: 0 16px; color: var(--product-text-primary); }
.detail-card { border-radius: var(--product-radius-panel); }
.overview-grid { padding: 4px 0; }
.browse-toolbar { display: flex; align-items: center; margin-bottom: 12px; flex-wrap: wrap; gap: 8px; }
.browse-count { color: var(--product-text-secondary); font-size: 13px; margin-left: auto; }
.sample-text { color: var(--product-text-secondary); font-size: 12px; max-width: 140px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; display: inline-block; }
.stat-text { display: inline-block; margin-right: 12px; font-size: 12px; color: var(--product-text-secondary); }
.table-name-icon { margin-right: 6px; color: var(--product-color-primary); }
</style>
